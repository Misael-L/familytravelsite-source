import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { transportFixture, transportSnapshot } from '../../../tests/helpers/familyTransportDocuments';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { clearAll, deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareRetainedWorkExport, retainedWorkCount } from '../../sync/retainedRecovery';
import { captureWriteSession } from '../../sync/writeSession';
import { createFamilyApplicationHandler } from './applicationHandler';
import { createPlannerBookingReader } from './plannerBookings';
import { PlannerCohortBookings } from './plannerCohortBookings';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
import type { TransportDocument } from './transportDocumentContract';
import { transportDocumentCommand, type TransportDocumentCommand } from './transportDocumentOperations';
import { parseTransportDocumentOriginal, transportDocumentArchiveSnapshot } from './transportDocumentQueue';
import { createTransportDocumentRecovery } from './transportDocumentRecovery';
import { familyTransportDocumentRepo, transportDocumentUrl } from './transportDocumentTransport';
const boundary = vi.hoisted(() => ({ rpc: vi.fn(), source: 'https://fixture.supabase.invalid' }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => boundary.source }));
const id = (n: number) => `f0250000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const trip = id(1),
  booking = transportFixture().reservation_id,
  adapter = api.defaults.adapter;
let repo: FamilyFrontendRepository,
  actor: FamilySession,
  native: number,
  sid: string,
  revision: number,
  current: TransportDocument | undefined;
let loseSave: boolean, loseCancel: boolean, denied: boolean, failRead: boolean, disposed: boolean;
const decisions = new Map<string, { command: TransportDocumentCommand; status: 'committed' | 'cancelled' }>();
const managers: PlannerCohortBookings[] = [];
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => transportDocumentArchiveSnapshot(captureWriteSession());
const calls = (name: string) => boundary.rpc.mock.calls.filter(([n]) => n === name);
const scope = () => ({
  version: 1,
  layer: 'published',
  trip_id: trip,
  family_id: actor.familyId,
  user_id: actor.userId,
  person_id: actor.personId,
  session_id: sid,
});
const readScope = () => ({
  trip_id: trip,
  family_id: actor.familyId,
  user_id: actor.userId,
  person_id: actor.personId,
});
const context = (bookingId?: string | null) => ({
  format: 'family.transport-document-context.v1',
  mode: bookingId ? 'edit' : 'create',
  reservation_id: bookingId ?? null,
  scope: scope(),
  observation: { trip_revision: revision, state_sha256: bookingId ? 'a'.repeat(64) : null },
  state: bookingId ? transportSnapshot(current, readScope(), revision).documents[0] : null,
  admission: { save: !denied },
  native_controls: false,
});
const ack = (c: TransportDocumentCommand) => ({
  format: 'family.transport-document-receipt.v1',
  state: 'published',
  mode: c.mode,
  operation_id: c.operation_id,
  trip_id: trip,
  reservation_id: c.document.reservation_id,
  changed: true,
  read_current_required: true,
});
const result = (c: TransportDocumentCommand) => {
  const d = decisions.get(c.operation_id);
  return {
    format: 'family.transport-document-outcome.v1',
    mode: c.mode,
    operation_id: c.operation_id,
    trip_id: trip,
    reservation_id: c.document.reservation_id,
    current_scope: scope(),
    status: d?.status ?? 'unknown',
    acknowledgement: d?.status === 'committed' ? ack(d.command) : null,
  };
};
const open = async (edit = false, qualified = true) => {
  const manager = new PlannerCohortBookings(
    repo,
    async () => {
      const reader = createPlannerBookingReader(
        repo,
        () => disposed,
        () => boundary.source
      );
      useTripStore.setState({ reservations: (await reader.read(trip)).reservations });
    },
    () => disposed,
    () => boundary.source,
    { transportDocument: qualified }
  );
  managers.push(manager);
  return manager.openTransportDocument({ tripId: native, ...(edit ? { reservationId: booking } : {}) });
};
function implementation() {
  const impl = boundary.rpc.getMockImplementation();
  if (!impl) throw new Error('SDK fixture missing');
  return impl;
}
function editable(form: Awaited<ReturnType<typeof open>>) {
  if (!form.context.state) throw new Error('Edit state missing');
  return form.context.state.document;
}
function lastManager() {
  const manager = managers[managers.length - 1];
  if (!manager) throw new Error('Planner fixture missing');
  return manager;
}
async function pending(committed = false) {
  const form = await open();
  loseSave = committed;
  if (!committed)
    boundary.rpc.mockImplementationOnce(async () => {
      throw new Error('Check unavailable');
    });
  await expect(form.save(transportFixture())).rejects.toThrow();
  form.close();
  return (await rows())[0];
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  localStorage.clear();
  mutationQueue._resetFlushing();
  _resetNetworkMode();
  setAuthed(true);
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  boundary.source = 'https://fixture.supabase.invalid';
  sid = id(5);
  revision = 1;
  current = undefined;
  decisions.clear();
  loseSave = loseCancel = denied = failRead = disposed = false;
  boundary.rpc.mockReset();
  actor = {
    userId: id(2),
    familyId: id(3),
    personId: id(4),
    user: { username: 'Fixture', email: 'document@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ ...actor, source: boundary.source })
  );
  native = (await repo.views()).ids.register('trip', trip);
  (await repo.views()).ids.register('reservation', booking);
  useTripStore.setState({
    trip: buildTrip({ id: native }),
    days: [],
    places: [],
    assignments: {},
    reservations: [],
    files: [],
    budgetItems: [],
  });
  api.defaults.adapter = createFamilyAxiosAdapter(createFamilyApplicationHandler(repo));
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_transport_document_context_v1')
      return { data: context(args.p_reservation_id), error: null };
    if (name === 'get_family_transport_catalog_source_v1')
      return { data: { kind: args.p_kind, id: args.p_id, observed_sha256: 'b'.repeat(64) }, error: null };
    if (name === 'get_family_trip_booking_view_v1' || name === 'get_family_trip_transport_booking_view_v1') {
      if (failRead) throw new Error('Read unavailable');
      const packet = transportSnapshot(current, readScope(), revision);
      return { data: name === 'get_family_trip_booking_view_v1' ? packet.booking_view : packet, error: null };
    }
    const c = transportDocumentCommand.parse(args.p_command),
      d = decisions.get(c.operation_id);
    if (d && JSON.stringify(d.command) !== JSON.stringify(c))
      return { data: null, error: { code: 'PT409', message: 'Original changed' } };
    if (name === 'get_family_transport_document_outcome_v1') {
      if (args.p_cancel && !d) decisions.set(c.operation_id, { command: structuredClone(c), status: 'cancelled' });
      if (args.p_cancel && loseCancel) {
        loseCancel = false;
        throw new Error('Cancel reply lost');
      }
      return { data: result(c), error: null };
    }
    if (name !== 'save_family_transport_document_v1') throw new Error('Unexpected RPC ' + name);
    if (denied || c.scope.session_id !== sid)
      return { data: null, error: { code: '42501', message: 'Original refused' } };
    if (d?.status === 'cancelled' || (!d && c.observation.trip_revision !== revision))
      return { data: null, error: { code: 'PT409', message: 'Original conflict' } };
    if (!d) {
      decisions.set(c.operation_id, { command: structuredClone(c), status: 'committed' });
      current = structuredClone(c.document);
      revision++;
    }
    if (loseSave) {
      loseSave = false;
      throw new Error('Save reply lost');
    }
    return { data: ack(c), error: null };
  });
});
afterEach(async () => {
  for (const m of managers.splice(0)) m.reset();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  await resetOfflineTestDatabase();
});
it('keeps the full form closed by default before requesting context', async () => {
  await expect(open(false, false)).rejects.toThrow('not available');
  expect(boundary.rpc).not.toHaveBeenCalled();
});
it('retains the exact complete original before SDK send and joins double submit', async () => {
  const f = await open(),
    impl = implementation();
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'save_family_transport_document_v1')
      expect(parseTransportDocumentOriginal((await rows())[0]).command).toEqual(args.p_command);
    return impl(name, args);
  });
  const [a, b] = await Promise.all([f.save(transportFixture()), f.save(transportFixture())]);
  expect(a).toEqual(b);
  expect(a.document).toEqual(transportFixture());
  expect(calls('save_family_transport_document_v1')).toHaveLength(1);
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0].state).toBe('committed');
  expect(useTripStore.getState().reservations[0]).toHaveProperty('family_transport_document', a);
});
it('opens an edit from complete canonical state and keeps the same booking identity', async () => {
  current = transportFixture();
  const f = await open(true),
    d = structuredClone(editable(f));
  d.header.title = 'Changed';
  d.route.legs[0].confirmation_code = 'NEW-LEG';
  expect((await f.save(d)).document).toEqual(d);
  expect(calls('save_family_transport_document_v1')[0][1].p_command.mode).toBe('edit');
});
it('requires a fresh full read after commit and preserves canonical clocks', async () => {
  const f = await open(),
    d = transportFixture();
  d.schedule.legs[0].departure.local_time = '10:20:30.123456';
  d.schedule.legs[0].departure.time_zone = 'UTC';
  const saved = await f.save(d);
  expect(saved.document).toEqual(d);
  expect(calls('get_family_trip_transport_booking_view_v1')).toHaveLength(1);
  expect(JSON.parse(useTripStore.getState().reservations[0].metadata ?? '').legs[0].dep_time).toBe('10:20:30.123456');
});
it('recovers a lost committed response after an offline-session epoch without sending again', async () => {
  const original = await pending(true);
  invalidateOfflineSession();
  const task = await createPlannerCommandRecovery(repo, trip, {
    source: () => boundary.source,
    current: () => true,
  }).inspect();
  expect(task?.name).toBe('Transport');
  expect(await task?.retry()).toBe('committed');
  expect(calls('save_family_transport_document_v1')).toHaveLength(1);
  expect((await journal()).entries[0].row).toEqual(original);
});
it('retries an unknown original without fetching or replacing its observation', async () => {
  const original = await pending(),
    count = calls('get_family_transport_document_context_v1').length;
  expect((await (await createTransportDocumentRecovery(repo, original)).retry()).status).toBe('committed');
  expect(calls('get_family_transport_document_context_v1')).toHaveLength(count);
  expect(calls('save_family_transport_document_v1')[0][1].p_command).toEqual(
    parseTransportDocumentOriginal(original).command
  );
});
it('refuses changed form fields after retention while keeping the original', async () => {
  const f = await open();
  boundary.rpc.mockImplementationOnce(async () => {
    throw new Error('Unavailable');
  });
  await expect(f.save(transportFixture())).rejects.toThrow();
  const before = await rows(),
    d = transportFixture();
  d.header.notes = 'Changed';
  await expect(f.save(d)).rejects.toThrow('Resolve the original');
  expect(await rows()).toEqual(before);
});
it('retains a pending cancellation when its response is lost and can finish it cold', async () => {
  const original = await pending();
  loseCancel = true;
  await expect((await createTransportDocumentRecovery(repo, original)).cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  invalidateOfflineSession();
  const task = await createPlannerCommandRecovery(repo, trip, {
    source: () => boundary.source,
    current: () => true,
  }).inspect();
  expect(await task?.retry()).toBe('cancelled');
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0].row).toEqual(original);
});
it('allows a successor login to check or cancel an original, not execute it', async () => {
  const original = await pending();
  sid = id(95);
  const recovery = await createTransportDocumentRecovery(repo, original);
  expect((await recovery.check()).status).toBe('unknown');
  await expect(recovery.retry()).rejects.toThrow('earlier sign-in');
  expect((await recovery.cancel()).status).toBe('cancelled');
  expect(calls('save_family_transport_document_v1')).toHaveLength(0);
});
it('preserves terminal evidence when later outcome lookup is unavailable', async () => {
  const f = await open();
  await f.save(transportFixture());
  const entry = (await journal()).entries[0];
  boundary.rpc.mockImplementationOnce(async () => {
    throw new Error('Check unavailable');
  });
  await expect((await createTransportDocumentRecovery(repo, entry.row)).check()).rejects.toThrow();
  expect((await journal()).entries[0]).toEqual(entry);
});
it('never sends a complete original through generic replay', async () => {
  const original = await pending();
  expect(isSupportedMutationFormat(original)).toBe(false);
  expect(original.schemaVersion).toBe(4);
  const before = await rows();
  await mutationQueue.flush();
  expect(await rows()).toEqual(before);
  expect(calls('save_family_transport_document_v1')).toHaveLength(0);
});
it('keeps a committed original while retrying a failed current read', async () => {
  const f = await open();
  failRead = true;
  await expect(f.save(transportFixture())).rejects.toThrow('saved');
  const entry = (await journal()).entries[0];
  failRead = false;
  expect((await f.save(transportFixture())).document).toEqual(transportFixture());
  expect(calls('save_family_transport_document_v1')).toHaveLength(1);
  expect((await journal()).entries[0]).toEqual(entry);
});
it.each(['source', 'path', 'header', 'query', 'base'] as const)(
  'rejects mismatched HTTP %s before SDK dispatch',
  async (kind) => {
    const original = await pending(),
      p = parseTransportDocumentOriginal(original),
      headers: Record<string, string> = { 'X-Idempotency-Key': original.id };
    let path = original.url;
    if (kind === 'source') p.source_url = 'https://other.invalid';
    if (kind === 'path') path = path.replace(booking, id(99));
    if (kind === 'header') headers['X-Idempotency-Key'] = id(99);
    if (kind === 'query') path += '?changed=1';
    if (kind === 'base') headers['X-Base-Updated-At'] = 'changed';
    const before = await rows();
    boundary.rpc.mockClear();
    await expect(api.post(path, p, { headers })).rejects.toThrow();
    expect(boundary.rpc).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  }
);
it.each(['source', 'actor', 'layer', 'offline', 'closed'] as const)(
  'ends an open form when %s changes',
  async (kind) => {
    const f = await open();
    if (kind === 'source') boundary.source = 'https://other.invalid';
    if (kind === 'actor') actor = { ...actor, personId: id(96) };
    if (kind === 'layer') repo.setLayer(trip, 'myDraft');
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'closed') f.close();
    await expect(f.save(transportFixture())).rejects.toThrow();
    expect(await rows()).toEqual([]);
    expect(calls('save_family_transport_document_v1')).toHaveLength(0);
  }
);
it('retires forms on cohort reset', async () => {
  const f = await open();
  lastManager().reset();
  await expect(f.save(transportFixture())).rejects.toThrow();
  expect(await rows()).toEqual([]);
});
it('rejects incomplete complete-reader data instead of publishing a partial transport', async () => {
  const f = await open(),
    impl = implementation();
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_trip_transport_booking_view_v1')
      return { data: { ...transportSnapshot(current, readScope(), revision), documents: [] }, error: null };
    return impl(name, args);
  });
  await expect(f.save(transportFixture())).rejects.toThrow('saved');
  expect(useTripStore.getState().reservations).toEqual([]);
  expect((await journal()).entries[0].state).toBe('committed');
});
it('preserves originals through guarded cleanup and a real account database sign-out', async () => {
  await reopenForUser(actor.userId);
  const original = await pending();
  await expect(clearAll()).rejects.toThrow();
  expect(await retainedWorkCount()).toBeGreaterThan(0);
  const exported = await prepareRetainedWorkExport();
  expect(JSON.parse(await exported.blob.text()).rows[0].body).toEqual(original.body);
  await deleteCurrentUserDb();
  await reopenForUser(actor.userId);
  expect((await rows())[0].body).toEqual(original.body);
  expect((await rows())[0].schemaVersion).toBe(4);
});
it('preserves earlier namespaces without restamping their originals', async () => {
  const before = originalCommandMetadata(undefined, 'transport_route', []);
  await offlineDb.syncMeta.put(before);
  const f = await open();
  await f.save(transportFixture());
  const meta = await offlineDb.syncMeta.get(-4);
  expect(originalCommandDomains(meta)?.transport_route).toEqual([]);
  expect(originalCommandDomains(meta)?.transport_document).toHaveLength(1);
});
it('binds catalog responses to exact selected UUID and kind', async () => {
  const ref = await familyTransportDocumentRepo.catalog(trip, 'airport', id(90));
  expect(ref).toEqual({ kind: 'airport', id: id(90), observed_sha256: 'b'.repeat(64) });
  boundary.rpc.mockResolvedValueOnce({ data: { ...ref, kind: 'place' }, error: null });
  await expect(familyTransportDocumentRepo.catalog(trip, 'airport', id(90))).rejects.toThrow();
});
it('rejects a changed persisted row without dispatch or removal', async () => {
  const original = await pending();
  await offlineDb.mutationQueue.update(original.id, {
    body: { ...parseTransportDocumentOriginal(original), extra: true },
  });
  boundary.rpc.mockClear();
  await expect(createTransportDocumentRecovery(repo, (await rows())[0])).rejects.toThrow();
  expect(boundary.rpc).not.toHaveBeenCalled();
  expect(await rows()).toHaveLength(1);
});
it('cannot retarget an edit to a different document identity', async () => {
  current = transportFixture();
  const f = await open(true),
    d = transportFixture();
  d.reservation_id = id(92);
  await expect(f.save(d)).rejects.toThrow('identity');
  expect(await rows()).toEqual([]);
});
it('uses the new explicit path without reusing legacy booking or route endpoints', () => {
  expect(transportDocumentUrl(trip, booking)).toBe(`/trips/${trip}/family/transport-document/${booking}`);
});

it('refuses a late complete booking response after the local read session ends', async () => {
  current = transportFixture();
  const impl = implementation();
  boundary.rpc.mockImplementation(async (name, args) => {
    const raw = await impl(name, args);
    if (name === 'get_family_trip_transport_booking_view_v1') invalidateOfflineSession();
    return raw;
  });
  const reader = createPlannerBookingReader(
    repo,
    () => false,
    () => boundary.source
  );
  await expect(reader.read(trip)).rejects.toThrow('read session');
  expect(useTripStore.getState().reservations).toEqual([]);
});
