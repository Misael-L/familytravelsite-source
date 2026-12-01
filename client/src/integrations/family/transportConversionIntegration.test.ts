import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { conversionProtocolFixture, conversionScope as CS } from '../../../tests/helpers/familyTransportConversion';
import { transportFixture, transportSnapshot } from '../../../tests/helpers/familyTransportDocuments';
import { transferFixture } from '../../../tests/helpers/familyTransportTransfer';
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
import { transportConversionCommand, type TransportConversionCommand } from './transportConversionOperations';
import { parseTransportConversionOriginal, transportConversionArchiveSnapshot } from './transportConversionQueue';
import { createTransportConversionRecovery } from './transportConversionRecovery';
import { familyTransportConversionRepo } from './transportConversionTransport';
import { type TransportDocument } from './transportDocumentContract';
const boundary = vi.hoisted(() => ({ rpc: vi.fn(), source: 'https://fixture.supabase.invalid' }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => boundary.source }));
const trip = CS.trip_id,
  booking = transportFixture().reservation_id,
  note = 'Explicit dates; keep the legacy original.',
  adapter = api.defaults.adapter;
let repo: FamilyFrontendRepository,
  actor: FamilySession,
  native: number,
  sid: string,
  revision: number,
  fixture: Awaited<ReturnType<typeof conversionProtocolFixture>>;
let current: TransportDocument | undefined,
  initial: TransportDocument | undefined,
  loseSave: boolean,
  loseCancel: boolean,
  denied: boolean,
  failRead: boolean,
  disposed: boolean,
  deleted: boolean;
const decisions = new Map<string, { command: TransportConversionCommand; status: 'committed' | 'cancelled' }>(),
  managers: PlannerCohortBookings[] = [];
const rows = () => offlineDb.mutationQueue.toArray(),
  journal = () => transportConversionArchiveSnapshot(captureWriteSession());
const calls = (name: string) => boundary.rpc.mock.calls.filter(([n]) => n === name);
const scope = () => ({
  ...CS,
  session_id: sid,
  user_id: actor.userId,
  family_id: actor.familyId,
  person_id: actor.personId,
});
const readScope = () => ({
  trip_id: trip,
  user_id: actor.userId,
  family_id: actor.familyId,
  person_id: actor.personId,
});
const ack = (c: TransportConversionCommand) => ({
  ...fixture.receipt,
  trip_id: trip,
  reservation_id: booking,
  operation_id: c.operation_id,
});
const outcome = (c: TransportConversionCommand) => {
  const d = decisions.get(c.operation_id);
  return {
    ...fixture.outcome,
    current_scope: scope(),
    status: d?.status ?? 'unknown',
    operation_id: c.operation_id,
    acknowledgement: d?.status === 'committed' ? ack(d.command) : null,
  };
};
const currentState = () => ({
  ...fixture.state,
  initial_document: initial ?? fixture.state.initial_document,
  resolution_note: note,
  state: current && !deleted ? transportSnapshot(current, readScope(), revision).documents[0] : null,
});
const view = () => {
  const p = transportSnapshot(deleted ? undefined : current, readScope(), revision);
  return {
    ...p,
    format: 'family.transport-booking-view.v3',
    conversions: current ? [currentState()] : [],
    copy_origins: [],
    booking_view: {
      ...p.booking_view,
      bookings: p.booking_view.bookings.map((b) => ({
        ...b,
        record: {
          ...b.record,
          conversion_original_sha256: current ? fixture.state.original_sha256 : null,
          copy_origin_retained: false,
        },
      })),
    },
  };
};
function implementation() {
  const f = boundary.rpc.getMockImplementation();
  if (!f) throw new Error('Missing SDK fixture');
  return f;
}
const reader = () =>
  createPlannerBookingReader(
    repo,
    () => disposed,
    () => boundary.source,
    true
  );
async function open(qualified = true) {
  const m = new PlannerCohortBookings(
    repo,
    async () => {
      useTripStore.setState({ reservations: (await reader().read(trip)).reservations });
    },
    () => disposed,
    () => boundary.source,
    { transportConversion: qualified }
  );
  managers.push(m);
  return m.openTransportConversion({ tripId: native, reservationId: booking });
}
async function pending(committed = false) {
  const f = await open();
  loseSave = committed;
  if (!committed)
    boundary.rpc.mockImplementationOnce(async () => {
      throw new Error('Check unavailable');
    });
  await expect(f.save(transportFixture(), note)).rejects.toThrow();
  f.close();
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
  sid = CS.session_id;
  revision = 3;
  fixture = await conversionProtocolFixture();
  current = initial = undefined;
  loseSave = loseCancel = denied = failRead = disposed = deleted = false;
  decisions.clear();
  boundary.rpc.mockReset();
  actor = {
    userId: CS.user_id,
    familyId: CS.family_id,
    personId: CS.person_id,
    user: { username: 'Fixture', email: 'conversion@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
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
    if (name === 'get_family_transport_conversion_context_v1')
      return {
        data: {
          ...fixture.context,
          scope: scope(),
          observation: { ...fixture.context.observation, trip_revision: revision },
          admission: { convert: !denied },
        },
        error: null,
      };
    if (name === 'get_family_trip_transport_booking_view_v3') {
      if (failRead) throw new Error('Read unavailable');
      return { data: view(), error: null };
    }
    if (name === 'get_family_transport_conversion_v1') return { data: current ? currentState() : null, error: null };
    const c = transportConversionCommand.parse(args.p_command),
      d = decisions.get(c.operation_id);
    if (d && JSON.stringify(d.command) !== JSON.stringify(c))
      return { data: null, error: { code: 'PT409', message: 'Original changed' } };
    if (name === 'get_family_transport_conversion_outcome_v1') {
      if (args.p_cancel && !d) decisions.set(c.operation_id, { command: structuredClone(c), status: 'cancelled' });
      if (args.p_cancel && loseCancel) {
        loseCancel = false;
        throw new Error('Cancellation reply lost');
      }
      return { data: outcome(c), error: null };
    }
    if (name !== 'convert_family_transport_document_v1') throw new Error('Unexpected RPC ' + name);
    if (denied || c.scope.session_id !== sid)
      return { data: null, error: { code: '42501', message: 'Original refused' } };
    if (d?.status === 'cancelled' || (!d && c.observation.trip_revision !== revision))
      return { data: null, error: { code: 'PT409', message: 'Conflict' } };
    if (!d) {
      decisions.set(c.operation_id, { command: structuredClone(c), status: 'committed' });
      initial = current = structuredClone(c.document);
      revision++;
    }
    if (loseSave) {
      loseSave = false;
      throw new Error('Commit reply lost');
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
  vi.restoreAllMocks();
});
it('keeps conversion controls closed by default without context or queue changes', async () => {
  await expect(open(false)).rejects.toThrow('not available');
  expect(boundary.rpc).not.toHaveBeenCalled();
  expect(await rows()).toEqual([]);
});
it('retains exact intent before send, joins submissions and hydrates complete original/current facts', async () => {
  const f = await open(),
    impl = implementation();
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'convert_family_transport_document_v1')
      expect(parseTransportConversionOriginal((await rows())[0]).command).toEqual(args.p_command);
    return impl(name, args);
  });
  const [a, b] = await Promise.all([f.save(transportFixture(), note), f.save(transportFixture(), note)]);
  expect(a).toEqual(b);
  expect(a.initial_document).toEqual(transportFixture());
  expect(a.original_json).toBe(fixture.state.original_json);
  expect(calls('convert_family_transport_document_v1')).toHaveLength(1);
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0].state).toBe('committed');
  expect(useTripStore.getState().reservations[0]).toHaveProperty('family_transport_conversion', a);
});
it('requires explicit explanation before retaining or sending conversion', async () => {
  const f = await open();
  await expect(f.save(transportFixture(), ' ')).rejects.toThrow();
  expect(await rows()).toEqual([]);
  expect(calls('convert_family_transport_document_v1')).toHaveLength(0);
});
it.each(['document', 'note'] as const)('refuses changed %s after original retention', async (kind) => {
  const f = await open();
  boundary.rpc.mockImplementationOnce(async () => {
    throw new Error('Unavailable');
  });
  await expect(f.save(transportFixture(), note)).rejects.toThrow();
  const before = await rows(),
    d = transportFixture();
  if (kind === 'document') d.header.notes = 'Changed';
  await expect(f.save(d, kind === 'note' ? 'Different interpretation' : note)).rejects.toThrow('Resolve the original');
  expect(await rows()).toEqual(before);
});
it('recovers a lost commit after local-session epoch without conversion resend', async () => {
  const original = await pending(true);
  invalidateOfflineSession();
  const task = await createPlannerCommandRecovery(repo, trip, {
    source: () => boundary.source,
    current: () => true,
  }).inspect();
  expect(task?.name).toBe('Transport conversion');
  expect(await task?.retry()).toBe('committed');
  expect(calls('convert_family_transport_document_v1')).toHaveLength(1);
  expect((await journal()).entries[0].row).toEqual(original);
});
it('retries the exact original without fetching a replacement observation', async () => {
  const original = await pending(),
    count = calls('get_family_transport_conversion_context_v1').length;
  expect((await (await createTransportConversionRecovery(repo, original)).retry()).status).toBe('committed');
  expect(calls('get_family_transport_conversion_context_v1')).toHaveLength(count);
  expect(calls('convert_family_transport_document_v1')[0][1].p_command).toEqual(
    parseTransportConversionOriginal(original).command
  );
});
it('retains lost cancellation and resumes only that durable decision after reload', async () => {
  const original = await pending();
  loseCancel = true;
  await expect((await createTransportConversionRecovery(repo, original)).cancel()).rejects.toThrow();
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
it('allows a successor session to inspect/cancel but never execute an unknown original', async () => {
  const original = await pending();
  sid = '50000000-0000-4000-8000-000000000099';
  const recovery = await createTransportConversionRecovery(repo, original);
  expect((await recovery.check()).status).toBe('unknown');
  await expect(recovery.retry()).rejects.toThrow('earlier sign-in');
  expect((await recovery.cancel()).status).toBe('cancelled');
  expect(calls('convert_family_transport_document_v1')).toHaveLength(0);
});
it('keeps schema-five originals opaque to generic replay', async () => {
  const original = await pending();
  expect(original.schemaVersion).toBe(5);
  expect(isSupportedMutationFormat(original)).toBe(false);
  await mutationQueue.flush();
  expect((await rows())[0].body).toEqual(original.body);
  expect(calls('convert_family_transport_document_v1')).toHaveLength(0);
});
it('retries only the complete read after a committed conversion refresh fails', async () => {
  const f = await open();
  failRead = true;
  await expect(f.save(transportFixture(), note)).rejects.toThrow('saved');
  const before = (await journal()).entries[0];
  failRead = false;
  expect((await f.save(transportFixture(), note)).initial_document).toEqual(transportFixture());
  expect((await journal()).entries[0]).toEqual(before);
  expect(calls('convert_family_transport_document_v1')).toHaveLength(1);
});
it.each(['source', 'path', 'header', 'query', 'base'] as const)(
  'refuses mismatched HTTP %s before SDK send',
  async (kind) => {
    const original = await pending(),
      p = parseTransportConversionOriginal(original),
      headers: Record<string, string> = { 'X-Idempotency-Key': original.id };
    let path = original.url;
    if (kind === 'source') p.source_url = 'https://other.invalid';
    if (kind === 'path') path = path.replace(booking, CS.person_id);
    if (kind === 'header') headers['X-Idempotency-Key'] = CS.person_id;
    if (kind === 'query') path += '?changed=1';
    if (kind === 'base') headers['X-Base-Updated-At'] = 'changed';
    const before = await rows();
    boundary.rpc.mockClear();
    await expect(api.post(path, p, { headers })).rejects.toThrow();
    expect(boundary.rpc).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  }
);
it.each(['source', 'actor', 'layer', 'offline', 'closed', 'reset'] as const)(
  'retires conversion forms on %s changes',
  async (kind) => {
    const f = await open();
    if (kind === 'source') boundary.source = 'https://other.invalid';
    if (kind === 'actor') actor = { ...actor, personId: CS.user_id };
    if (kind === 'layer') repo.setLayer(trip, 'myDraft');
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'closed') f.close();
    if (kind === 'reset') managers[managers.length - 1]?.reset();
    await expect(f.save(transportFixture(), note)).rejects.toThrow();
    expect(await rows()).toEqual([]);
    expect(calls('convert_family_transport_document_v1')).toHaveLength(0);
  }
);
it('rejects a mismatched context text digest before retention', async () => {
  boundary.rpc.mockResolvedValueOnce({
    data: { ...fixture.context, original_json: fixture.context.original_json + ' ' },
    error: null,
  });
  await expect(open()).rejects.toThrow('digest');
  expect(await rows()).toEqual([]);
});
it('does not publish a V3 packet with incomplete provenance after commit', async () => {
  const f = await open(),
    impl = implementation();
  boundary.rpc.mockImplementation(async (name, args) =>
    name === 'get_family_trip_transport_booking_view_v3'
      ? { data: { ...view(), conversions: [] }, error: null }
      : impl(name, args)
  );
  await expect(f.save(transportFixture(), note)).rejects.toThrow('saved');
  expect(useTripStore.getState().reservations).toEqual([]);
  expect((await journal()).entries[0].state).toBe('committed');
});
it('retains deleted originals in the complete reader even when no live booking remains', async () => {
  await (await open()).save(transportFixture(), note);
  deleted = true;
  const p = await reader().read(trip);
  expect(p.reservations).toEqual([]);
  expect(p.conversions?.get(booking)?.state).toBeNull();
  expect(calls('get_family_trip_booking_view_v1')).toHaveLength(0);
  expect((await familyTransportConversionRepo.original(trip, booking))?.state).toBeNull();
});
it('keeps restricted copy markers and deleted copied history in the qualified V3 reader', async () => {
  const f = await transferFixture(),
    target = f.view.booking_view;
  actor = { ...actor, familyId: target.family_id, userId: target.user_id, personId: target.person_id };
  f.origin.original = null as never;
  f.view.copy_origins = [f.origin];
  boundary.rpc.mockResolvedValue({ data: f.view, error: null });
  const p = await reader().read(target.trip_id);
  expect(p.copyOrigins?.get(f.origin.reservation_id)?.original).toBeNull();
  expect(p.reservations[0]).toHaveProperty('family_transport_copy_origin', f.origin);
  f.origin.state = null as never;
  f.view.copy_origins = [f.origin];
  f.view.documents = [];
  f.view.booking_view.bookings = [];
  expect((await reader().read(target.trip_id)).copyOrigins?.get(f.origin.reservation_id)?.state).toBeNull();
});
it('preserves originals through cleanup, export and a real local-account database reopen', async () => {
  await reopenForUser(actor.userId);
  const original = await pending();
  await expect(clearAll()).rejects.toThrow();
  expect(await retainedWorkCount()).toBeGreaterThan(0);
  expect(JSON.parse(await (await prepareRetainedWorkExport()).blob.text()).rows[0].body).toEqual(original.body);
  await deleteCurrentUserDb();
  await reopenForUser(actor.userId);
  expect((await rows())[0]).toEqual(original);
});
it('preserves earlier document/route namespaces when terminal conversion is recorded', async () => {
  await offlineDb.syncMeta.put(
    originalCommandMetadata(originalCommandMetadata(undefined, 'transport_route', []), 'transport_document', [])
  );
  await (await open()).save(transportFixture(), note);
  const all = originalCommandDomains(await offlineDb.syncMeta.get(-4));
  expect(all?.transport_document).toEqual([]);
  expect(all?.transport_route).toEqual([]);
  expect(all?.transport_conversion).toHaveLength(1);
});
it('refuses a changed stored original without dispatch or removal', async () => {
  const original = await pending();
  await offlineDb.mutationQueue.update(original.id, {
    body: { ...parseTransportConversionOriginal(original), extra: true },
  });
  boundary.rpc.mockClear();
  await expect(createTransportConversionRecovery(repo, (await rows())[0])).rejects.toThrow();
  expect(boundary.rpc).not.toHaveBeenCalled();
  expect(await rows()).toHaveLength(1);
});
it('rechecks the read-session fence after a late V3 response', async () => {
  await (await open()).save(transportFixture(), note);
  const impl = implementation();
  boundary.rpc.mockImplementation(async (name, args) => {
    const value = await impl(name, args);
    if (name === 'get_family_trip_transport_booking_view_v3') invalidateOfflineSession();
    return value;
  });
  await expect(reader().read(trip)).rejects.toThrow('read session');
});
