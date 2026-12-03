import 'fake-indexeddb/auto';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import packets from '../../../tests/helpers/fixtures/bookingUnits.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { ReservationModal } from '../../components/Planner/ReservationModal';
import { clearAll, invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MReservationSheet from '../../mobile/screens/trip/sheets/MReservationSheet';
import { installPlannerBookingPort, type PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitIntent, type BookingUnitIntent } from './bookingUnitContract';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { checkedCompletePlannerView } from './completePlannerContract';
import { projectCompleteReservations } from './completePlannerProjection';
import { nativeBookingBaseline } from './nativeBookingDetails';
import { openObservedBookingUnit } from './observedBookingUnit';
import { createPlannerBookingUnitRecovery } from './plannerBookingUnitRecovery';
import { PlannerCohortBookings } from './plannerCohortBookings';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
import { usePlannerBookingForm } from './usePlannerBookingForm';

vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
  translateApiError: (_t: unknown, e: Error) => e.message,
}));
vi.mock('../../components/shared/Toast', () => ({ useToast: () => toast }));
vi.mock('react-router', async (original) => ({
  ...(await original<typeof import('react-router')>()),
  useParams: () => ({ id: String(native) }),
}));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => auth(),
}));
vi.mock('../../components/shared/CustomDateTimePicker', () => ({
  CustomDatePicker: ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
    <input aria-label="date picker" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../../components/shared/CustomTimePicker', () => ({
  default: ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
    <input aria-label="time picker" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  closed = vi.fn(),
  legacy = vi.fn();
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
  adapter = api.defaults.adapter;
let repo: FamilyFrontendRepository,
  actor: FamilySession,
  sid: string,
  source: string,
  native: number,
  view: typeof packets.view;
let disposed: boolean, direct: boolean, loseSave: boolean, loseCancel: boolean, failRead: boolean, failOutcome: boolean;
let release: () => void, stop: () => void;
const originals = new Map<string, BookingUnitIntent>(),
  statuses = new Map<string, string>();
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const scope = () => ({ ...packets.context.scope, session_id: sid });
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => bookingUnitArchiveSnapshot(captureWriteSession());
const saves = () => rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v1');
const currentBooking = () => view.transport.booking_view.bookings[0];
function revision() {
  return view.revision;
}
function acknowledge(p: BookingUnitIntent, status = statuses.get(p.command.operation_id) ?? 'committed') {
  return {
    format: 'family.booking-unit-receipt.v1',
    operation_id: p.command.operation_id,
    trip_id: p.command.scope.trip_id,
    reservation_id: p.command.reservation_id,
    action: p.command.action,
    status,
    changed: status === 'committed',
    read_current_required: true,
  };
}
function outcome(p: BookingUnitIntent) {
  const status = statuses.get(p.command.operation_id) ?? 'unknown';
  return {
    format: 'family.booking-unit-outcome.v1',
    current_scope: scope(),
    operation_id: p.command.operation_id,
    trip_id: p.command.scope.trip_id,
    reservation_id: p.command.reservation_id,
    status,
    acknowledgement: ['unknown', 'cancelled'].includes(status) ? null : acknowledge(p, status),
  };
}
function apply(p: BookingUnitIntent) {
  const c = p.command;
  if (c.action === 'create') {
    const template = structuredClone(currentBooking());
    template.record.id = c.reservation_id;
    template.dates.reservation_id = c.reservation_id;
    view.transport.booking_view.bookings.push(template);
    view.booking_allocations.push({ reservation_id: c.reservation_id, person_ids: [] });
  }
  const row = view.transport.booking_view.bookings.find((r) => r.record.id === c.reservation_id);
  if (!row) throw new Error('Missing original booking');
  for (const [key, value] of Object.entries(c.booking)) {
    if (key === 'dates') continue;
    Reflect.set(row.record, key, value);
  }
  const selection = view.booking_allocations.find((r) => r.reservation_id === c.reservation_id);
  if (!selection) throw new Error('Missing complete selection');
  selection.person_ids = [...c.travelers];
  view.revision++;
  view.planner.state.trip_revision = view.transport.booking_view.trip_revision = view.lodgings.revision = view.revision;
}
async function hydrate() {
  if (failRead) throw new Error('Current read interrupted');
  const checked = await checkedCompletePlannerView(view, { ...view.planner.scope, layer: 'published' });
  useTripStore.setState({ reservations: projectCompleteReservations(checked, await repo.views()) });
}
const members = () =>
  view.booking_roster.map((p) => ({
    id: repo.knownViews().ids.register('person', p.person_id),
    username: p.display_name,
    is_guest: p.is_guest,
  }));
const request = (create = false): PlannerBookingRequest => ({
  tripId: native,
  original: create ? null : useTripStore.getState().reservations[0],
  accommodations: [],
  places: [],
  withCheckInEnd: true,
});
const open = (create = false, requireNativeControls = false) =>
  openObservedBookingUnit(repo, request(create), hydrate, {
    qualified: true,
    requireNativeControls,
    disposed: () => disposed,
    source: () => source,
    auth,
  });
it('normal startup refuses an unadmitted backend without retaining or sending a save', async () => {
  await expect(open(false, true)).rejects.toThrow('server has not admitted');
  expect(rpc.mock.calls.map(([name]) => name)).toEqual(['get_family_booking_unit_context_v1']);
  expect(await rows()).toEqual([]);
});
it('normal startup accepts an explicitly admitted coherent backend context', async () => {
  const current = rpc.getMockImplementation();
  if (!current) throw new Error('Missing fixture RPC implementation');
  rpc.mockImplementation(async (name, args) => {
    const value = await current(name, args);
    return name === 'get_family_booking_unit_context_v1' ? { ...(value as Record<string, unknown>), native_controls: true } : value;
  });
  const form = await open(false, true);
  form.close();
  expect(await rows()).toEqual([]);
});
function fields(r = request()) {
  if (r.original) return { ...nativeBookingBaseline(r.original, r), notes: 'Unit edited notes' };
  return {
    title: 'Created unit',
    type: 'event',
    status: 'pending',
    reservation_time: '',
    reservation_end_time: '',
    location: '',
    confirmation_number: '',
    notes: '',
    url: '',
    assignment_id: '',
    accommodation_id: '',
    place_id: '',
    metadata: {},
    endpoints: [],
    needs_review: false,
  };
}
async function pending(commit = false) {
  const f = await open();
  if (commit) loseSave = true;
  else failOutcome = true;
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow();
  failOutcome = false;
  const row = (await rows())[0];
  expect(row).toBeDefined();
  return row;
}

beforeEach(async () => {
  cleanup();
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  mutationQueue._resetFlushing();
  originals.clear();
  statuses.clear();
  toast.success.mockReset();
  toast.error.mockReset();
  closed.mockReset();
  legacy.mockReset();
  source = 'https://source.example.test';
  sid = packets.context.scope.session_id;
  direct = true;
  disposed = loseSave = loseCancel = failRead = failOutcome = false;
  actor = {
    userId: packets.context.scope.user_id,
    familyId: packets.context.scope.family_id,
    personId: packets.context.scope.person_id,
    user: {
      username: 'Synthetic unit actor',
      email: 'unit@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', packets.context.scope.trip_id);
  view = structuredClone(packets.view);
  view.revision = packets.context.observation.trip_revision;
  view.planner.state.trip_revision = view.transport.booking_view.trip_revision = view.lodgings.revision = view.revision;
  currentBooking().record = {
    ...packets.context.state.booking.record,
    conversion_original_sha256: null,
    copy_origin_retained: false,
  };
  currentBooking().dates = structuredClone(packets.context.state.booking.dates);
  view.booking_allocations[0].person_ids = [...packets.context.state.travelers];
  view.booking_roster.forEach((p, i) => {
    p.display_name = p.is_guest ? 'Guest traveler' : 'Family traveler ' + i;
  });
  useTripStore.setState({
    trip: { id: native, title: 'Synthetic unit Trip' } as never,
    days: [],
    places: [],
    assignments: {},
    files: [],
    budgetItems: [],
  });
  await hydrate();
  rpc.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v1') {
      const existing = view.transport.booking_view.bookings.find((r) => r.record.id === args.p_reservation_id);
      const state = existing
        ? {
            booking: {
              record: (({ conversion_original_sha256: _a, copy_origin_retained: _b, ...record }) => record)(
                existing.record
              ),
              dates: existing.dates,
            },
            travelers: view.booking_allocations.find((a) => a.reservation_id === args.p_reservation_id).person_ids,
          }
        : null;
      return {
        ...packets.context,
        scope: scope(),
        action: args.p_action,
        reservation_id: args.p_reservation_id,
        state,
        observation: { ...packets.context.observation, trip_revision: revision() },
        admission: { direct, propose: true },
      };
    }
    const p = bookingUnitIntent.parse({
      format: 'family.booking-unit-intent.v1',
      source_url: source,
      command: args.p_command,
    });
    const id = p.command.operation_id;
    if (name === 'get_family_booking_unit_outcome_v1') {
      if (failOutcome) throw new Error('Outcome unavailable');
      if (args.p_cancel === true && ['unknown', 'proposed'].includes(statuses.get(id) ?? 'unknown')) {
        statuses.set(id, 'cancelled');
        if (loseCancel) {
          loseCancel = false;
          throw new Error('Cancellation response lost');
        }
      }
      return outcome(p);
    }
    if (name !== 'save_family_booking_unit_v1') throw new Error('Unqualified RPC: ' + name);
    if (!originals.has(id)) {
      if (!direct && p.command.publication === 'direct') throw new Error('Direct permission changed');
      if (p.command.observation.trip_revision !== revision()) throw new Error('Original observation changed');
      originals.set(id, structuredClone(p));
      statuses.set(id, p.command.publication === 'direct' ? 'committed' : 'proposed');
      if (p.command.publication === 'direct') apply(p);
    }
    if (loseSave) {
      loseSave = false;
      throw new Error('Commit response lost');
    }
    return acknowledge(p);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(createBookingUnitHandler(repo, { source: () => source, rpc, auth }));
  release = installPlannerBookingPort({
    unitMode: true,
    open: (r) =>
      openObservedBookingUnit(repo, r, hydrate, {
        qualified: true,
        disposed: () => disposed,
        source: () => source,
        auth,
      }),
  });
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  cleanup();
  disposed = true;
  release();
  stop();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});

it('persists first, joins identical saves and archives one exact original decision', async () => {
  const f = await open(),
    selection = [repo.knownViews().ids.register('person', packets.command.travelers[0])];
  const [a, b] = await Promise.all([
    f.unit.save(fields(), ['travelers'], selection),
    f.unit.save(fields(), ['travelers'], selection),
  ]);
  expect(a).toEqual(b);
  expect(a.status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(await rows()).toEqual([]);
  const j = await journal();
  expect(j.entries).toHaveLength(1);
  expect(parseBookingUnitRow(j.entries[0].row).command.travelers).toEqual(packets.command.travelers);
  expect(isSupportedMutationFormat(j.entries[0].row)).toBe(false);
});
it('creates an ordinary booking and its explicit guest selection with one identity', async () => {
  const f = await open(true),
    guest = view.booking_roster.find((p) => p.is_guest);
  const result = await f.unit.save(
    fields(request(true)),
    ['travelers'],
    [repo.knownViews().ids.register('person', guest.person_id)]
  );
  expect(result.status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(view.booking_allocations[view.booking_allocations.length - 1].person_ids).toEqual([guest.person_id]);
});
it('recovers a lost commit without submitting a second command or fetching a new context', async () => {
  const f = await open();
  loseSave = true;
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow();
  const original = structuredClone((await rows())[0]);
  const result = await f.unit.save(fields(), [], []);
  expect(result.status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(rpc.mock.calls.filter(([n]) => n === 'get_family_booking_unit_context_v1')).toHaveLength(1);
  expect((await journal()).entries[0].row).toEqual(original);
});
it('refuses changed traveler or field intent after a lost response', async () => {
  const f = await open();
  loseSave = true;
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow();
  await expect(f.unit.save({ ...fields(), notes: 'Changed retry' }, [], [])).rejects.toThrow('unchanged');
  await expect(f.unit.save(fields(), ['travelers'], f.unit.initialTravelers)).rejects.toThrow('unchanged');
  expect(saves()).toHaveLength(1);
});
it('keeps a committed original recoverable when the coherent refresh fails', async () => {
  const f = await open();
  failRead = true;
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow('refresh');
  expect((await journal()).entries[0].proof).toMatchObject({ status: 'committed' });
  failRead = false;
  expect((await f.unit.save(fields(), [], [])).status).toBe('committed');
  expect(saves()).toHaveLength(1);
});
it.each(['files', 'cost', 'importing'])('refuses the whole unit for unsupported %s effects', async (effect) => {
  const f = await open();
  await expect(f.unit.save(fields(), [effect], [])).rejects.toThrow();
  expect(saves()).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('requires the complete explicit selection and the Person namespace', async () => {
  const f = await open();
  await expect(f.save(fields(), [])).rejects.toThrow('explicit');
  await expect(f.unit.save(fields(), [], undefined)).rejects.toThrow('explicit');
  await expect(f.unit.save(fields(), [], [repo.knownViews().ids.register('auth', actor.personId)])).rejects.toThrow();
  expect(saves()).toHaveLength(0);
});
it('keeps a proposal distinct from published data and supports explicit withdrawal', async () => {
  direct = false;
  const old = structuredClone(currentBooking()),
    f = await open();
  const result = await f.unit.save(fields(), [], []);
  expect(result.status).toBe('proposed');
  expect(currentBooking()).toEqual(old);
  const original = (await journal()).entries[0].row;
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  expect((await engine.cancel()).status).toBe('cancelled');
  expect(currentBooking()).toEqual(old);
});
it('arms cancellation before sending and a lost response cannot become an execution', async () => {
  const original = await pending();
  loseCancel = true;
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  await expect(engine.cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  expect((await engine.retry()).status).toBe('cancelled');
  expect(saves()).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('a successor sign-in can inspect and cancel but cannot execute an unknown original', async () => {
  const original = await pending();
  sid = crypto.randomUUID();
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  await expect(engine.retry()).rejects.toThrow('earlier sign-in');
  expect(saves()).toHaveLength(0);
  expect((await engine.check()).status).toBe('unknown');
  expect((await engine.cancel()).status).toBe('cancelled');
});
it('checks a committed original after a successor sign-in without replay', async () => {
  const original = await pending(true);
  sid = crypto.randomUUID();
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  expect((await engine.retry()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
});
it('finds an unknown original from a cold planner before its complete load', async () => {
  const original = await pending();
  const recovery = createPlannerBookingUnitRecovery(repo, packets.context.scope.trip_id, {
    source: () => source,
    current: () => !disposed,
  });
  const entry = await recovery.inspect();
  expect(entry.domain).toBe('booking');
  expect(await entry.check()).toBe('unknown');
  expect(await entry.retry()).toBe('committed');
  expect((await journal()).entries[0].row).toEqual(original);
});
it('preserves older journal entries losslessly while adding the v6 namespace', async () => {
  const old = originalCommandMetadata(undefined, 'stay_management', []);
  await offlineDb.syncMeta.put(old);
  const f = await open();
  await f.unit.save(fields(), [], []);
  const now = (await journal()).meta;
  expect(originalCommandDomains(now).stay_management).toEqual([]);
  expect(originalCommandDomains(old).booking_units).toEqual([]);
  expect((now.familyBookingCreationArchive as { format: string }).format).toBe('family.original-command-archive.v6');
  expect((old.familyBookingCreationArchive as { format: string }).format).toBe('family.original-command-archive.v5');
});
it('does not remove or execute a tampered original', async () => {
  const original = await pending();
  await offlineDb.mutationQueue.update(original.id, {
    body: { ...(original.body as Record<string, unknown>), unknown: true },
  });
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  await expect(engine.check()).rejects.toThrow('changed');
  expect(await rows()).toHaveLength(1);
  expect(saves()).toHaveLength(0);
});
it('preserves work when the account, source, itinerary layer, network or lifetime changes', async () => {
  for (const change of ['source', 'layer', 'offline', 'disposed']) {
    const f = await open(),
      oldSource = source;
    if (change === 'source') source = 'https://other.example.test';
    if (change === 'layer') repo.setLayer(packets.context.scope.trip_id, 'myDraft');
    if (change === 'offline') setForcedOffline(true);
    if (change === 'disposed') disposed = true;
    await expect(f.unit.save(fields(), [], [])).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    source = oldSource;
    repo.setLayer(packets.context.scope.trip_id, 'published');
    setForcedOffline(false);
    disposed = false;
  }
});
it('refuses stale native allocation facts at opening instead of rebasing them', async () => {
  view.revision++;
  await expect(open()).rejects.toThrow('changed before');
  expect(saves()).toHaveLength(0);
});
it('closes the form without adopting a late completion in the successor view', async () => {
  const f = await open();
  f.close();
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow();
  expect(saves()).toHaveLength(0);
});
it('does not turn changed Direct authority into a proposal', async () => {
  const f = await open();
  direct = false;
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow('permission');
  expect([...statuses.values()]).toEqual([]);
  expect(parseBookingUnitRow((await rows())[0]).command.publication).toBe('direct');
});
it('does not use generic cache clear as a way to discard an unresolved original', async () => {
  const original = await pending();
  await expect(clearAll()).rejects.toThrow('retained');
  expect((await rows())[0]).toEqual(original);
});
it('does not send when original persistence fails', async () => {
  const f = await open();
  vi.spyOn(captureWriteSession().db.mutationQueue, 'add').mockRejectedValueOnce(new Error('Disk write failed'));
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow('Disk write failed');
  expect(saves()).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('keeps an unknown original unresolved when its exact server outcome is unavailable', async () => {
  const original = await pending();
  failOutcome = true;
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  await expect(engine.retry()).rejects.toThrow('Outcome unavailable');
  expect((await rows())[0]).toEqual(original);
  expect(saves()).toHaveLength(0);
});
it('does not accept a receipt for another operation or publication choice', async () => {
  const f = await open();
  const original = rpc.getMockImplementation();
  rpc.mockImplementation(async (name, args) => {
    const r = await original(name, args);
    return name === 'save_family_booking_unit_v1' ? { ...(r as object), operation_id: crypto.randomUUID() } : r;
  });
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow('receipt');
  expect(await rows()).toHaveLength(1);
  expect((await f.unit.save(fields(), [], [])).status).toBe('committed');
  expect(saves()).toHaveLength(1);
});
it('does not retire the original when durable proof storage fails after a committed save', async () => {
  const f = await open();
  vi.spyOn(captureWriteSession().db.syncMeta, 'put').mockRejectedValueOnce(new Error('Proof write failed'));
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow('Proof write failed');
  expect(await rows()).toHaveLength(1);
  expect((await f.unit.save(fields(), [], [])).status).toBe('committed');
  expect(saves()).toHaveLength(1);
});
it('finds a pending cancellation retained only in the journal', async () => {
  const original = await pending();
  loseCancel = true;
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  await expect(engine.cancel()).rejects.toThrow();
  await offlineDb.mutationQueue.delete(original.id);
  const cold = createPlannerBookingUnitRecovery(repo, packets.context.scope.trip_id, {
    source: () => source,
    current: () => true,
  });
  const task = await cold.inspect();
  expect(task.intent).toBe('cancel-command');
  expect(await task.retry()).toBe('cancelled');
  expect(saves()).toHaveLength(0);
});
it('does not overlap conflicting actions on the same recovery instance', async () => {
  const original = await pending();
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  const cancellation = engine.cancel();
  await expect(engine.retry()).rejects.toThrow('Wait for');
  expect((await cancellation).status).toBe('cancelled');
});
it('keeps the original when a server commit completes after the form closes', async () => {
  const f = await open(),
    before = useTripStore.getState().reservations;
  let resume: () => void;
  const pause = new Promise<void>((resolve) => {
      resume = resolve;
    }),
    implementation = rpc.getMockImplementation();
  rpc.mockImplementation(async (name, args) => {
    const result = await implementation(name, args);
    if (name === 'save_family_booking_unit_v1') await pause;
    return result;
  });
  const save = f.unit.save(fields(), [], []);
  await waitFor(() => expect(originals.size).toBe(1));
  f.close();
  resume();
  await expect(save).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
  expect(useTripStore.getState().reservations).toBe(before);
  const recovery = await createBookingUnitRecovery(repo, (await rows())[0], { source: () => source, auth });
  expect((await recovery.check()).status).toBe('committed');
});
it('refuses a changed actor before any booking dispatch', async () => {
  const f = await open();
  actor = { ...actor, userId: crypto.randomUUID() };
  await expect(f.unit.save(fields(), [], [])).rejects.toThrow();
  expect(saves()).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('does not accept an outcome belonging to another Family', async () => {
  const original = await pending(true),
    implementation = rpc.getMockImplementation();
  rpc.mockImplementation(async (name, args) => {
    const result = await implementation(name, args);
    return name === 'get_family_booking_unit_outcome_v1'
      ? {
          ...(result as object),
          current_scope: { ...scope(), family_id: crypto.randomUUID() },
        }
      : result;
  });
  const recovery = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  await expect(recovery.check()).rejects.toThrow();
  expect((await rows())[0]).toEqual(original);
});
it('refuses a context belonging to another sign-in rather than silently reopening it', async () => {
  const implementation = rpc.getMockImplementation();
  rpc.mockImplementation(async (name, args) => {
    const result = await implementation(name, args);
    return name === 'get_family_booking_unit_context_v1'
      ? { ...(result as object), scope: { ...scope(), session_id: crypto.randomUUID() } }
      : result;
  });
  await expect(open()).rejects.toThrow('sign-in');
  expect(saves()).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('does not publish or retire after session retirement during an in-flight outcome', async () => {
  const original = await pending();
  const engine = await createBookingUnitRecovery(repo, original, { source: () => source, auth });
  rpc.mockImplementationOnce(async () => {
    invalidateOfflineSession();
    return outcome(bookingUnitIntent.parse(parseBookingUnitRow(original)));
  });
  await expect(engine.check()).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
});

function Desktop() {
  const [open, setOpen] = useState(true),
    [original] = useState(useTripStore.getState().reservations[0]);
  return (
    <ReservationModal
      isOpen={open}
      onClose={() => {
        closed();
        setOpen(false);
      }}
      onSave={legacy}
      reservation={original}
      days={[]}
      places={[]}
      assignments={{}}
      selectedDayId={null}
      accommodations={[]}
      onFileDelete={legacy}
      tripMembers={members()}
    />
  );
}
function Phone() {
  const [open, setOpen] = useState(true),
    [original] = useState(useTripStore.getState().reservations[0]);
  const planner = {
    t: (k: string) => k,
    toast,
    tripId: native,
    days: [],
    places: [],
    tripAccommodations: [],
    tripMembers: members(),
    selectedDayId: null,
    showReservationModal: open,
    setShowReservationModal: (value: boolean) => {
      if (!value) closed();
      setOpen(value);
    },
    editingReservation: original,
    setEditingReservation: vi.fn(),
    reservationPrefill: null,
    bookingForAssignmentId: null,
    setBookingForAssignmentId: vi.fn(),
    assignments: {},
    importReviewActive: false,
    advanceImportReview: legacy,
    handleSaveReservation: legacy,
    canUploadFiles: false,
    setReservationModalDayId: vi.fn(),
    reservationModalDayId: null,
    tripActions: { addFile: legacy },
  } as unknown as TripPlanner;
  return <MReservationSheet planner={planner} onOpenExpense={legacy} />;
}
async function shown(shell: 'desktop' | 'phone') {
  render(shell === 'desktop' ? <Desktop /> : <Phone />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: direct ? 'common.update' : 'Submit proposal' })).not.toBeDisabled()
  );
}
it('holds the native selection until its original context is ready', async () => {
  let resume: () => void;
  const pause = new Promise<void>((resolve) => {
      resume = resolve;
    }),
    implementation = rpc.getMockImplementation();
  rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v1') await pause;
    return implementation(name, args);
  });
  render(<Desktop />);
  expect(screen.getByRole('button', { name: 'common.update' })).toBeDisabled();
  await act(async () => resume());
  await waitFor(() => expect(screen.getByRole('button', { name: 'common.update' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: 'common.update' }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect([...originals.values()][0].command.travelers).toEqual(packets.context.state.travelers);
});
it.each(['desktop', 'phone'] as const)(
  '%s actual callback saves notes and the explicit guest selection together',
  async (shell) => {
    await shown(shell);
    fireEvent.change(screen.getByPlaceholderText('reservations.notesPlaceholder'), {
      target: { value: 'Native unit notes' },
    });
    if (shell === 'desktop') fireEvent.click(screen.getByRole('button', { name: /Guest traveler/ }));
    if (shell === 'desktop')
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('button', { name: /Guest traveler/ }));
    else fireEvent.click(screen.getByText('Guest traveler'));
    fireEvent.click(screen.getByRole('button', { name: 'common.update' }));
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(legacy).not.toHaveBeenCalled();
    const p = [...originals.values()][0];
    expect(p.command.booking.notes).toBe('Native unit notes');
    expect(p.command.travelers).not.toContain(view.booking_roster.find((r) => r.is_guest).person_id);
    expect(saves()).toHaveLength(1);
  }
);
it.each(['desktop', 'phone'] as const)(
  '%s shows proposal submission rather than claiming a published booking',
  async (shell) => {
    direct = false;
    const before = structuredClone(currentBooking());
    await shown(shell);
    fireEvent.change(screen.getByPlaceholderText('reservations.notesPlaceholder'), {
      target: { value: 'Proposed native notes' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(toast.success).toHaveBeenCalledWith('Booking proposal submitted for Family review.');
    expect(currentBooking()).toEqual(before);
  }
);

it('does not let a closed opening seed a reopened copy of the same booking', async () => {
  let resume: () => void;
  const pause = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const implementation = rpc.getMockImplementation();
  let contexts = 0;
  rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v1' && ++contexts === 1) await pause;
    return implementation(name, args);
  });
  const hook = renderHook(({ isOpen }) => usePlannerBookingForm(isOpen, request()), { initialProps: { isOpen: true } });
  await waitFor(() => expect(contexts).toBe(1));
  expect(hook.result.current.loading).toBe(true);
  hook.rerender({ isOpen: false });
  hook.rerender({ isOpen: true });
  expect(hook.result.current.loading).toBe(true);
  expect(hook.result.current.initialTravelers).toBeUndefined();
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  const second = hook.result.current.initialTravelers;
  expect(second).toHaveLength(packets.context.state.travelers.length);
  await act(async () => {
    resume();
  });
  expect(hook.result.current.initialTravelers).toBe(second);
  expect(saves()).toHaveLength(0);
});

it('the qualified cohort opens the same complete form and invalidates it on reset', async () => {
  const bookings = new PlannerCohortBookings(
    repo,
    hydrate,
    () => disposed,
    () => source,
    { bookingUnits: true }
  );
  expect(bookings.unitMode).toBe(true);
  const form = await bookings.open(request());
  expect(form.unit.initialTravelers).toEqual(
    packets.context.state.travelers.map((id) => repo.knownViews().ids.register('person', id))
  );
  bookings.reset();
  await expect(form.unit.save(fields(), [], [])).rejects.toThrow();
  expect(saves()).toHaveLength(0);
});
