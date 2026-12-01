import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import {
  BOOKING_CREATION_ARCHIVE_KEY,
  bookingCreationArchiveCount,
  hasPendingBookingCreation,
} from '../../db/bookingCreationArchive';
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
import type { TransportRouteCommand } from './transportRouteContract';
import { addTransportStop, moveTransportStop, removeTransportStop, transportRouteDraft } from './transportRouteDraft';
import { parseTransportOriginal, transportArchiveSnapshot } from './transportRouteQueue';
import { createTransportRouteRecovery } from './transportRouteRecovery';
const boundary = vi.hoisted(() => ({ rpc: vi.fn(), source: 'https://fixture.supabase.invalid' }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => boundary.source }));
const id = (n: number) => `f0240000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const trip = id(1),
  booking = id(6),
  adapter = api.defaults.adapter;
let actor: FamilySession, repo: FamilyFrontendRepository, native: number, nativeBooking: number, sid: string;
let committed: TransportRouteCommand | undefined, terminal: 'committed' | 'cancelled' | undefined;
let loseSave: boolean, loseCancel: boolean, denied: boolean, failRead: boolean, disposed: boolean;
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => transportArchiveSnapshot(captureWriteSession());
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
const context = () => ({
  format: 'family.transport-route-context.v1',
  reservation_id: booking,
  scope: scope(),
  observation: { trip_revision: 1, state_sha256: 'a'.repeat(64) },
  admission: { save: !denied },
  native_controls: false,
});
const route = (): TransportRouteCommand['route'] => ({
  endpoints: [
    { id: id(11), sequence: 0, role: 'from', name: 'A', code: null, latitude: null, longitude: null },
    { id: id(12), sequence: 1, role: 'stop', name: 'B', code: null, latitude: null, longitude: null },
    { id: id(13), sequence: 2, role: 'to', name: 'C', code: null, latitude: null, longitude: null },
  ],
  legs: [
    {
      id: id(21),
      sequence: 0,
      from_endpoint_id: id(11),
      to_endpoint_id: id(12),
      carrier_name: null,
      service_number: 'R1',
      seat: null,
      platform: null,
    },
    {
      id: id(22),
      sequence: 1,
      from_endpoint_id: id(12),
      to_endpoint_id: id(13),
      carrier_name: null,
      service_number: 'R2',
      seat: null,
      platform: null,
    },
  ],
});
const ack = (c: TransportRouteCommand) => ({
  format: 'family.transport-route-receipt.v1',
  state: 'published',
  operation_id: c.operation_id,
  trip_id: trip,
  reservation_id: booking,
  changed: true,
  read_current_required: true,
});
const outcome = (c: TransportRouteCommand) => ({
  format: 'family.transport-route-outcome.v1',
  operation_id: c.operation_id,
  trip_id: trip,
  reservation_id: booking,
  current_scope: scope(),
  status: terminal ?? 'unknown',
  acknowledgement: terminal === 'committed' ? ack(c) : null,
});
function snapshot() {
  const r = committed?.route ?? route();
  return {
    record: {
      id: booking,
      trip_id: trip,
      type: 'train',
      status: 'confirmed',
      title: 'Manual route',
      start_trip_day_id: null,
      end_trip_day_id: null,
      starts_at: null,
      ends_at: null,
      confirmation_code: null,
      notes: null,
      url: null,
      place_id: null,
      hotel_id: null,
      schedule_item_id: null,
      metadata: {},
      sort_order: 0,
      created_at: '2026-11-29T00:00:00Z',
    },
    dates: {
      trip_id: trip,
      reservation_id: booking,
      revision: 1,
      start_date: null,
      end_date: null,
      start_day_id: null,
      end_day_id: null,
    },
    visit_state: 'none',
    endpoints: r.endpoints.map((e) => ({
      ...e,
      reservation_id: booking,
      airport_id: null,
      place_id: null,
      local_date: null,
      local_time: null,
      time_zone: null,
    })),
    legs: r.legs.map((l) => ({ ...l, reservation_id: booking, airline_id: null })),
  };
}
const managers: PlannerCohortBookings[] = [];
const open = (qualified = true) => {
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
    { transport: qualified }
  );
  managers.push(manager);
  return manager.openTransportRoute({ tripId: native, reservationId: nativeBooking });
};
async function pending(saved = false) {
  const form = await open();
  loseSave = saved;
  if (!saved)
    boundary.rpc.mockImplementationOnce(async () => {
      throw new Error('Check unavailable');
    });
  await expect(form.save(route())).rejects.toThrow();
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
  committed = undefined;
  terminal = undefined;
  loseSave = loseCancel = denied = failRead = disposed = false;
  boundary.rpc.mockReset();
  actor = {
    userId: id(2),
    familyId: id(3),
    personId: id(4),
    user: { username: 'Fixture', email: 'route@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ ...actor, source: boundary.source })
  );
  const ids = (await repo.views()).ids;
  native = ids.register('trip', trip);
  nativeBooking = ids.register('reservation', booking);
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
    if (name === 'get_family_transport_route_context_v1') return { data: context(), error: null };
    if (name === 'get_family_trip_booking_view_v1') {
      if (failRead) throw new Error('Read unavailable');
      return {
        data: {
          version: 1,
          trip_id: trip,
          family_id: actor.familyId,
          user_id: actor.userId,
          person_id: actor.personId,
          trip_revision: 1,
          days: [],
          bookings: [snapshot()],
        },
        error: null,
      };
    }
    const c = args.p_command as TransportRouteCommand;
    if (name === 'get_family_transport_route_outcome_v1') {
      if (args.p_cancel && !terminal) terminal = 'cancelled';
      if (args.p_cancel && loseCancel) {
        loseCancel = false;
        throw new Error('Cancel reply lost');
      }
      return { data: outcome(c), error: null };
    }
    if (name !== 'save_family_transport_route_v1') throw new Error('Unexpected RPC ' + name);
    if (denied || c.scope.session_id !== sid || terminal === 'cancelled')
      return { data: null, error: { code: '42501', message: 'Original refused' } };
    committed = structuredClone(c);
    terminal = 'committed';
    if (loseSave) {
      loseSave = false;
      throw new Error('Save reply lost');
    }
    return { data: ack(c), error: null };
  });
});
afterEach(async () => {
  for (const manager of managers.splice(0)) manager.reset();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  await resetOfflineTestDatabase();
});
it('keeps default admission closed before requesting context', async () => {
  await expect(open(false)).rejects.toThrow('not available');
  expect(boundary.rpc).not.toHaveBeenCalled();
});
it('retains the complete original before SDK send and joins double submit', async () => {
  const form = await open(),
    impl = boundary.rpc.getMockImplementation();
  if (!impl) throw new Error('Missing SDK fixture');
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'save_family_transport_route_v1')
      expect(parseTransportOriginal((await rows())[0]).command).toEqual(args.p_command);
    return impl(name, args);
  });
  const [a, b] = await Promise.all([form.save(route()), form.save(route())]);
  expect(a).toEqual(b);
  expect(calls('save_family_transport_route_v1')).toHaveLength(1);
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0].state).toBe('committed');
  form.close();
});
it('recovers a lost committed reply cold without writing again', async () => {
  const original = await pending(true),
    body = structuredClone(original.body);
  invalidateOfflineSession();
  const recovery = createPlannerCommandRecovery(repo, trip, { source: () => boundary.source, current: () => true });
  const task = await recovery.inspect();
  expect(task?.action).toBe('update route');
  expect(await task?.retry()).toBe('committed');
  expect(calls('save_family_transport_route_v1')).toHaveLength(1);
  expect((await journal()).entries[0].row.body).toEqual(body);
});
it('retries an unknown original without fetching a newer observation', async () => {
  const original = await pending(),
    count = calls('get_family_transport_route_context_v1').length;
  const recovery = await createTransportRouteRecovery(repo, original);
  expect((await recovery.retry()).status).toBe('committed');
  expect(calls('get_family_transport_route_context_v1')).toHaveLength(count);
  expect(calls('save_family_transport_route_v1')[0][1].p_command).toEqual(parseTransportOriginal(original).command);
});
it('refuses a changed draft while preserving its retained original', async () => {
  const form = await open();
  boundary.rpc.mockImplementationOnce(async () => {
    throw new Error('Offline');
  });
  await expect(form.save(route())).rejects.toThrow();
  const before = await rows(),
    changed = route();
  changed.endpoints[0].name = 'Changed';
  await expect(form.save(changed)).rejects.toThrow('Resolve the original');
  expect(await rows()).toEqual(before);
  form.close();
});
it('retains a pending cancellation and resolves a lost reply after reload', async () => {
  const original = await pending();
  loseCancel = true;
  const recovery = await createTransportRouteRecovery(repo, original);
  await expect(recovery.cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  expect(hasPendingBookingCreation(await offlineDb.syncMeta.get(BOOKING_CREATION_ARCHIVE_KEY))).toBe(true);
  invalidateOfflineSession();
  const reopened = await createTransportRouteRecovery(repo, original);
  expect((await reopened.check()).status).toBe('cancelled');
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0].row).toEqual(original);
});
it('lets a successor check/cancel without resending the predecessor original', async () => {
  const original = await pending();
  sid = id(90);
  const recovery = await createTransportRouteRecovery(repo, original);
  expect((await recovery.check()).status).toBe('unknown');
  await expect(recovery.retry()).rejects.toThrow('earlier sign-in');
  expect(calls('save_family_transport_route_v1')).toHaveLength(0);
  expect((await recovery.cancel()).status).toBe('cancelled');
});
it.each(['source', 'actor', 'person', 'trip', 'offline', 'disposed'] as const)(
  'refuses changed %s ownership',
  async (kind) => {
    const original = await pending(),
      recovery = await createTransportRouteRecovery(repo, original, {
        source: () => boundary.source,
        disposed: () => disposed,
      });
    if (kind === 'source') boundary.source = 'https://other.invalid';
    if (kind === 'actor') actor = { ...actor, userId: id(91) };
    if (kind === 'person') actor = { ...actor, personId: id(92) };
    if (kind === 'trip') repo.setLayer(trip, 'myDraft');
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'disposed') disposed = true;
    await expect(recovery.retry()).rejects.toThrow();
    expect(await rows()).toEqual([original]);
  }
);
it('refreshes a saved route without another write after its read failed', async () => {
  const form = await open();
  failRead = true;
  await expect(form.save(route())).rejects.toThrow('saved');
  failRead = false;
  await form.save(route());
  expect(calls('save_family_transport_route_v1')).toHaveLength(1);
  form.close();
});
it('exports settled originals and preserves them during cleanup and sign-out', async () => {
  await reopenForUser(actor.userId);
  const form = await open();
  await form.save(route());
  form.close();
  const entry = (await journal()).entries[0];
  expect(await retainedWorkCount()).toBe(1);
  const result = await prepareRetainedWorkExport();
  expect(
    JSON.parse(await result.blob.text()).booking_creation_terminal_originals.familyBookingCreationArchive.format
  ).toBe('family.original-command-archive.v2');
  await clearAll();
  expect((await journal()).entries[0]).toEqual(entry);
  await deleteCurrentUserDb();
  await reopenForUser(actor.userId);
  expect((await journal()).entries[0]).toEqual(entry);
});
it('never sends opaque route originals through generic replay', async () => {
  const original = await pending();
  expect(isSupportedMutationFormat(original)).toBe(false);
  const before = await rows();
  await mutationQueue.flush();
  expect(await rows()).toEqual(before);
  expect(calls('save_family_transport_route_v1')).toHaveLength(0);
});
it('refuses a mutated retained original without removing it', async () => {
  const original = await pending();
  await offlineDb.mutationQueue.update(original.id, { body: { ...parseTransportOriginal(original), extra: 1 } });
  await expect(createTransportRouteRecovery(repo, (await rows())[0])).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
});
it('keeps geometry-free canonical stops and outgoing leg IDs across reorder/insert/remove', () => {
  const initial = transportRouteDraft(snapshot() as Parameters<typeof transportRouteDraft>[0]);
  expect(initial.endpoints).toHaveLength(3);
  let n = 100;
  const uuid = () => id(n++),
    moved = moveTransportStop(initial, id(12), 0, uuid);
  expect(moved.endpoints.map((e) => e.id)).toEqual([id(12), id(11), id(13)]);
  expect(moved.legs.map((l) => l.id)).toEqual([id(22), id(21)]);
  const added = addTransportStop(moved, 1, 'New', uuid),
    removed = removeTransportStop(added, added.endpoints[1].id, uuid);
  expect(added.legs[0].id).toBe(id(22));
  expect(removed).toEqual(moved);
  expect(initial).toEqual(route());
});
it.each(['metadata', 'clock', 'catalog', 'leg_reference'] as const)('refuses unsupported original %s', (kind) => {
  const row = snapshot();
  if (kind === 'metadata') row.record.metadata = { provider: 'retained' } as never;
  if (kind === 'clock') row.endpoints[0].local_time = '10:00' as never;
  if (kind === 'catalog') row.endpoints[0].airport_id = id(99) as never;
  if (kind === 'leg_reference') Object.assign(row.legs[0], { confirmation_code: 'Chosen leg reference' });
  expect(() => transportRouteDraft(row as Parameters<typeof transportRouteDraft>[0])).toThrow('complete');
});
it('preserves legacy booking entries when adding a transport namespace', async () => {
  const original = await pending(),
    decision = {
      id: id(80),
      row: { ...original, id: id(80) },
      row_sha256: 'b'.repeat(64),
      state: 'cancelled' as const,
      proof: { original: 'unchanged' },
    };
  const legacy = originalCommandMetadata(undefined, 'booking_creation', [decision]),
    next = originalCommandMetadata(legacy, 'transport_route', []);
  expect(originalCommandDomains(next)?.booking_creation[0]).toEqual(decision);
  expect(bookingCreationArchiveCount(next)).toBe(1);
});
it.each(['source', 'path', 'header', 'query', 'base'] as const)(
  'refuses a mismatched HTTP %s before dispatch',
  async (kind) => {
    const original = await pending(),
      p = parseTransportOriginal(original),
      headers: Record<string, string> = { 'X-Idempotency-Key': original.id };
    let url = original.url;
    if (kind === 'source') p.source_url = 'https://other.invalid';
    if (kind === 'path') url = url.replace(booking, id(99));
    if (kind === 'header') headers['X-Idempotency-Key'] = id(99);
    if (kind === 'query') url += '?changed=1';
    if (kind === 'base') headers['X-Base-Updated-At'] = 'changed';
    const before = await rows();
    boundary.rpc.mockClear();
    await expect(api.post(url, p, { headers })).rejects.toThrow();
    expect(boundary.rpc).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  }
);
it('rejects a context for another booking without retaining or publishing anything', async () => {
  boundary.rpc.mockResolvedValueOnce({ data: { ...context(), reservation_id: id(99) }, error: null });
  await expect(open()).rejects.toThrow('another booking');
  expect(await rows()).toEqual([]);
});
it('blocks opaque or corrupt metadata instead of overwriting it during retention', async () => {
  const form = await open(),
    meta = originalCommandMetadata(undefined, 'transport_route', []);
  meta.familyBookingCreationArchive = { format: 'future-unknown' };
  await offlineDb.syncMeta.put(meta);
  await expect(form.save(route())).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(BOOKING_CREATION_ARCHIVE_KEY)).toEqual(meta);
  expect(calls('save_family_transport_route_v1')).toHaveLength(0);
  form.close();
});

it('retires an open route form when the planner cohort resets', async () => {
  const form = await open();
  const manager = managers[managers.length - 1];
  if (!manager) throw new Error('Missing planner cohort');
  manager.reset();
  await expect(form.save(route())).rejects.toThrow('changed');
  expect(await rows()).toEqual([]);
  expect(calls('save_family_transport_route_v1')).toHaveLength(0);
});
