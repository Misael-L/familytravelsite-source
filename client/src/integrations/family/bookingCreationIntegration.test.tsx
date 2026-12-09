import {activateFamilyFrontend} from './runtime';
import 'fake-indexeddb/auto';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { ReservationModal } from '../../components/Planner/ReservationModal';
import { reservationFieldsFrom, reservationSaveData } from '../../components/Planner/reservationFormModel';
import { BOOKING_CREATION_ARCHIVE_KEY as KEY, bookingCreationArchiveCount } from '../../db/bookingCreationArchive';
import { BOOKING_CREATION_QUEUE_SCHEMA_VERSION } from '../../db/bookingCreationArchive';
import { isSupportedMutationFormat, MUTATION_SCHEMA_VERSION } from '../../db/queueFormat';
import { clearAll, deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MReservationSheet from '../../mobile/screens/trip/sheets/MReservationSheet';
import { installPlannerBookingPort } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { retainedWorkCount, prepareRetainedWorkExport } from '../../sync/retainedRecovery';
import { captureWriteSession } from '../../sync/writeSession';
import { captureReadSession } from '../../sync/readSession';
import type { Reservation } from '../../types';
import { createFamilyApplicationHandler } from './applicationHandler';
import type { BookingCreationCommand, BookingCreationIntent } from './bookingCreationContract';
import { bookingArchiveSnapshot, parseBookingOriginal } from './bookingCreationQueue';
import { createBookingCreationRecovery } from './bookingCreationRecovery';
import { handleFamilyBookingCreation } from './bookingCreationHandler';
import { nativeBookingCreation } from './nativeBookingCreation';
import { PlannerCohortBookings } from './plannerCohortBookings';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { guardedPlannerRead } from './plannerReadGuard';
import { createPlannerBookingReader } from './plannerBookings';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
const boundary = vi.hoisted(() => ({ rpc: vi.fn(), source: 'https://fixture.supabase.invalid' }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => boundary.source }));
vi.mock('../../i18n', async () => {
 const {default:common}=await import('../../../../family-shared/src/i18n/en/common');
 return {useTranslation:()=>({t:(key:string)=>key.startsWith('family.recovery.')?common[key]??key:key,locale:'en'}),translateApiError:(_t:unknown,error:Error)=>error.message};
});
vi.mock('../../components/shared/Toast', () => ({ useToast: () => toast }));
vi.mock('react-router', async (original) => ({ ...(await original<typeof import('react-router')>()), useParams: () => ({ id: String(tripKey) }) }));
function required<T>(value: T | null | undefined): T { if (value === null || value === undefined) throw new Error('Missing fixture value'); return value; }
const id = (n: number) => `f0230000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const trip = id(1), originalAdapter = api.defaults.adapter;
let repo: FamilyFrontendRepository, session: FamilySession, manager: PlannerCohortBookings, tripKey: number;
let authSession: string, denied: boolean, loseCreate: boolean, loseCancel: boolean, failRead: boolean;
let decisions: Map<string, { state: 'committed' | 'cancelled'; command: BookingCreationCommand }>;
let releasePort: () => void;
const legacy = vi.fn(), closed = vi.fn(), toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() };
const scope = () => ({ version: 1, layer: 'published', trip_id: trip, user_id: session.userId, family_id: session.familyId, person_id: session.personId, session_id: authSession });
const receipt = (p: BookingCreationCommand) => ({ format: 'family.booking-create-receipt.v1', state: 'published', trip_id: trip, operation_id: p.operation_id, reservation_id: p.reservation_id, read_current_required: true });
const outcome = (p: BookingCreationCommand) => {
  const state = decisions.get(p.operation_id)?.state ?? 'unknown';
  return { format: 'family.booking-create-outcome.v1', trip_id: trip, operation_id: p.operation_id, reservation_id: p.reservation_id,
    status: state, current_scope: scope(), acknowledgement: state === 'committed' ? receipt(p) : null };
};
const data = () => reservationSaveData(reservationFieldsFrom({ title: 'Dinner', type: 'restaurant', status: 'pending', notes: 'Bring tickets' } as Reservation, [], [], false),
  { assignmentId: '', isEdit: false, withCheckInEnd: false });
const rows = () => offlineDb.mutationQueue.toArray();
const journal = async () => (await bookingArchiveSnapshot(captureWriteSession())).entries;
const calls = (name: string) => boundary.rpc.mock.calls.filter(([n]) => n === name);
const createCalls = () => calls('create_family_booking_v1');
const open = () => manager.open({ tripId: tripKey, original: null, accommodations: [], places: [], withCheckInEnd: false });
async function pending(committed = false) {
  const form = await open();
  if (committed) loseCreate = true;
  else boundary.rpc.mockImplementationOnce(async () => ({ data: null, error: { code: '08006', message: 'Reply lost' } }));
  await expect(form.save(data(), [])).rejects.toThrow();
  form.close();
  const original = (await rows())[0];
  expect(original).toBeDefined();
  return original;
}
beforeEach(async () => {
  cleanup(); resetAllStores(); await resetOfflineTestDatabase(); localStorage.clear();
  mutationQueue._resetFlushing(); _resetNetworkMode(); setAuthed(true); installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  boundary.source = 'https://fixture.supabase.invalid'; authSession = id(5);
  denied = loseCreate = loseCancel = failRead = false;
  decisions = new Map(); boundary.rpc.mockReset(); legacy.mockReset(); closed.mockReset(); toast.error.mockReset(); toast.success.mockReset();
  session = { userId: id(2), familyId: id(3), personId: id(4), user: { username: 'Fixture', email: 'booking@fixture.invalid', avatar_url: null, created_at: '2026-01-01' } };
  repo = new FamilyFrontendRepository(async () => session, undefined, () => ({ ...session, source: boundary.source }));
  tripKey = (await repo.views()).ids.register('trip', trip);
  useTripStore.setState({ trip: buildTrip({ id: tripKey }), days: [], places: [], assignments: {}, reservations: [], files: [], budgetItems: [] });
  api.defaults.adapter = createFamilyAxiosAdapter(createFamilyApplicationHandler(repo));
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_creation_context_v1') return { data: { format: 'family.booking-create-context.v1', scope: scope(), observation: { trip_revision: 1 }, admission: { create: !denied }, native_controls: false }, error: null };
    if (name === 'get_family_trip_booking_view_v1') {
      if (failRead) throw new Error('Read unavailable');
      return { data: { version: 1, trip_id: trip, family_id: session.familyId, user_id: session.userId, person_id: session.personId,
        trip_revision: 1, days: [], bookings: [...decisions.values()].filter((d) => d.state === 'committed').map(({ command: p }) => ({
          record: { id: p.reservation_id, trip_id: trip, title: p.booking.title, type: p.booking.type, status: p.booking.status,
            notes: p.booking.notes, confirmation_code: p.booking.confirmation_code, url: p.booking.url, metadata: {},
            starts_at: null, ends_at: null, start_trip_day_id: null, end_trip_day_id: null, place_id: null, hotel_id: null,
            schedule_item_id: null, sort_order: 0, created_at: '2026-11-29T00:00:00Z' },
          dates: { reservation_id: p.reservation_id, trip_id: trip, revision: 1, ...p.booking.dates, start_day_id: null, end_day_id: null },
          visit_state: 'none', endpoints: [], legs: [],
        })) }, error: null };
    }
    const p = args.p_command as BookingCreationCommand;
    if (name === 'get_family_booking_creation_outcome_v1') {
      if (args.p_cancel && !decisions.has(p.operation_id)) decisions.set(p.operation_id, { state: 'cancelled', command: p });
      if (args.p_cancel && loseCancel) { loseCancel = false; throw new Error('Cancellation reply lost'); }
      return { data: outcome(p), error: null };
    }
    if (name !== 'create_family_booking_v1') throw new Error('Unexpected RPC ' + name);
    if (p.scope.session_id !== authSession) return { data: null, error: { code: '42501', message: 'Original session ended' } };
    if (decisions.get(p.operation_id)?.state === 'cancelled') return { data: null, error: { code: 'PT409', message: 'Cancelled original' } };
    decisions.set(p.operation_id, { state: 'committed', command: structuredClone(p) });
    if (loseCreate) { loseCreate = false; throw new Error('Creation reply lost'); }
    return { data: receipt(p), error: null };
  });
  const reader = createPlannerBookingReader(repo, () => false, () => boundary.source);
  manager = new PlannerCohortBookings(repo, async (value) => {
    useTripStore.setState({ reservations: (await reader.read(String(value))).reservations });
  }, () => false, () => boundary.source, true);
  releasePort = installPlannerBookingPort({ open: (r) => manager.open(r) });
});
afterEach(async () => { cleanup(); manager.reset(); releasePort(); api.defaults.adapter = originalAdapter; setAuthed(false); _resetNetworkMode(); await resetOfflineTestDatabase(); });

describe('observed creation through native cohort, Axios handler, SDK fixture and real IndexedDB', () => {
  it.each([false, true])('normal native admission requires the backend declaration: %s', async (enabled) => {
    const reader = createPlannerBookingReader(repo, () => false, () => boundary.source);
    const native = new PlannerCohortBookings(repo, async (t) => {
      useTripStore.setState({ reservations: (await reader.read(String(t))).reservations });
    }, () => false, () => boundary.source, 'native');
    boundary.rpc.mockResolvedValueOnce({ data: { format: 'family.booking-create-context.v1', scope: scope(),
      observation: { trip_revision: 1 }, admission: { create: true }, native_controls: enabled }, error: null });
    const opening = native.open({ tripId: tripKey, original: null, accommodations: [], places: [], withCheckInEnd: false });
    if (!enabled) {
      await expect(opening).rejects.toThrow('not available');
      expect(await rows()).toEqual([]); expect(createCalls()).toHaveLength(0);
    } else {
      const form = await opening;
      expect((await form.save(data(), [])).title).toBe('Dinner'); form.close();
      expect(createCalls()).toHaveLength(1); expect(await rows()).toEqual([]);
    }
    native.reset();
  });
  it('a native capability declaration never substitutes for action admission', async () => {
    boundary.rpc.mockResolvedValueOnce({ data: { format: 'family.booking-create-context.v1', scope: scope(),
      observation: { trip_revision: 1 }, admission: { create: false }, native_controls: true }, error: null });
    const native = new PlannerCohortBookings(repo, async () => {}, () => false, () => boundary.source, 'native');
    await expect(native.open({ tripId: tripKey, original: null, accommodations: [], places: [], withCheckInEnd: false })).rejects.toThrow('not available');
    expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([]); native.reset();
  });
  it('default cohort still refuses creation without a context RPC', async () => {
    const gated = new PlannerCohortBookings(repo, async () => {}, () => false);
    await expect(gated.open({ tripId: tripKey, original: null, accommodations: [], places: [], withCheckInEnd: false })).rejects.toThrow('not available');
    expect(boundary.rpc).not.toHaveBeenCalled();
  });
  it('retains before sending, creates once on double click and archives the exact original with a current reread', async () => {
    const form = await open(), implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => {
      if (name === 'create_family_booking_v1') expect((await rows())[0].body).toEqual({ format: 'family.booking-create-intent.v1', source_url: boundary.source, command: args.p_command });
      return implementation(name, args);
    });
    const [a, b] = await Promise.all([form.save(data(), []), form.save(data(), [])]);
    expect(a).toEqual(b); expect(a.notes).toBe('Bring tickets'); expect(createCalls()).toHaveLength(1);
    expect(await rows()).toEqual([]); expect((await journal())[0].row.body).toEqual({ format: 'family.booking-create-intent.v1', source_url: boundary.source, command: createCalls()[0][1].p_command });
    expect(await retainedWorkCount()).toBe(1);
  });
  it('lost committed reply checks and settles without another create', async () => {
    const row = await pending(true), engine = await createBookingCreationRecovery(repo, row);
    expect((await engine.retry()).status).toBe('committed'); expect(createCalls()).toHaveLength(1);
    expect(await rows()).toEqual([]); expect((await journal())[0].row).toEqual(row);
  });
  it('canonical refresh failure retries the same archived intent without replay', async () => {
    const form = await open(); failRead = true;
    await expect(form.save(data(), [])).rejects.toThrow('refresh');
    failRead = false; expect((await form.save(data(), [])).title).toBe('Dinner'); expect(createCalls()).toHaveLength(1);
  });
  it('changed form data cannot replace an unacknowledged original', async () => {
    const form = await open(); loseCreate = true;
    await expect(form.save(data(), [])).rejects.toThrow();
    await expect(form.save({ ...data(), notes: 'Different' }, [])).rejects.toThrow('original');
    expect(createCalls()).toHaveLength(1); expect(((await rows())[0].body as BookingCreationIntent).command.booking.notes).toBe('Bring tickets');
  });
  it.each(['location', 'assignment_id', 'accommodation_id', 'place_id', 'metadata', 'endpoints', 'create_accommodation', 'reservation_time'])('refuses unsupported %s before any retained intent or write', async (field) => {
    const form = await open();
    const value = field === 'metadata' ? { price: 9 } : field === 'endpoints' ? [{ name: 'Station' }] : field === 'reservation_time' ? '2027-04-01T12:00' : 'unsupported';
    await expect(form.save({ ...data(), [field]: value }, [])).rejects.toThrow();
    expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([]);
  });
  it('refuses non-plain metadata and later effects rather than flattening companions', () => {
    expect(() => nativeBookingCreation({ ...data(), metadata: new Date() }, [])).toThrow();
    expect(() => nativeBookingCreation(data(), ['files'])).toThrow();
  });
  it.each(['source', 'actor', 'trip', 'layer', 'epoch', 'close'] as const)('refuses save after %s changes', async (change) => {
    const form = await open();
    if (change === 'source') boundary.source = 'https://other.supabase.invalid';
    if (change === 'actor') session = { ...session, personId: id(90) };
    if (change === 'trip') useTripStore.setState({ trip: buildTrip({ id: 999 }) });
    if (change === 'layer') repo.setLayer(trip, 'myDraft');
    if (change === 'epoch') invalidateOfflineSession();
    if (change === 'close') form.close();
    await expect(form.save(data(), [])).rejects.toThrow(); expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([]);
  });
  it('offline save never creates or silently queues a booking', async () => {
    const form = await open(); setForcedOffline(true);
    await expect(form.save(data(), [])).rejects.toThrow(); expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([]);
  });
  it('refused admission and mismatched contexts never open a creator', async () => {
    denied = true; await expect(open()).rejects.toThrow('not available');
    boundary.rpc.mockResolvedValueOnce({ data: { format: 'family.booking-create-context.v1', scope: { ...scope(), trip_id: id(90) }, observation: { trip_revision: 1 }, admission: { create: true }, native_controls: false }, error: null });
    await expect(open()).rejects.toThrow(); expect(createCalls()).toHaveLength(0);
  });
});

describe('terminal booking recovery and preservation', () => {
  it('local retention failure prevents every remote mutation', async () => {
    const form = await open(), fail = vi.spyOn(offlineDb.mutationQueue, 'add').mockRejectedValueOnce(new Error('Disk full'));
    try { await expect(form.save(data(), [])).rejects.toThrow('Disk full'); } finally { fail.mockRestore(); }
    expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([]);
  });
  it('local journal failure prevents cancellation and never deletes the original', async () => {
    const row = await pending(), engine = await createBookingCreationRecovery(repo, row), fail = vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(new Error('Disk full'));
    try { await expect(engine.cancel()).rejects.toThrow('Disk full'); } finally { fail.mockRestore(); }
    expect(calls('get_family_booking_creation_outcome_v1').some(([, args]) => args.p_cancel)).toBe(false);
    expect(await rows()).toEqual([row]); expect(await journal()).toEqual([]);
  });
  it('archive and dequeue roll back together when removal fails', async () => {
    const row = await pending(true), engine = await createBookingCreationRecovery(repo, row), fail = vi.spyOn(offlineDb.mutationQueue, 'delete').mockRejectedValueOnce(new Error('Disk full'));
    try { await expect(engine.check()).rejects.toThrow('Disk full'); } finally { fail.mockRestore(); }
    expect(await journal()).toEqual([]); expect(await rows()).toEqual([row]);
    expect((await engine.check()).status).toBe('committed'); expect(createCalls()).toHaveLength(1);
  });
  it('unknown check is read-only; cancel persists before RPC and settles once', async () => {
    const row = await pending(), engine = await createBookingCreationRecovery(repo, row);
    expect((await engine.check()).status).toBe('unknown'); expect(await journal()).toEqual([]);
    const implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => {
      if (args.p_cancel) { expect((await journal())[0].state).toBe('pending'); expect(await rows()).toEqual([row]); }
      return implementation(name, args);
    });
    expect((await engine.cancel()).status).toBe('cancelled');
    expect(await rows()).toEqual([]); expect((await journal())[0]).toMatchObject({ state: 'cancelled', row });
    expect(createCalls()).toHaveLength(0); expect(bookingCreationArchiveCount(await offlineDb.syncMeta.get(KEY))).toBe(1);
  });
  it('lost cancellation reply leaves a pending journal; fresh recovery checks without creating', async () => {
    const row = await pending(), engine = await createBookingCreationRecovery(repo, row); loseCancel = true;
    await expect(engine.cancel()).rejects.toThrow(); expect((await journal())[0].state).toBe('pending');
    expect((await (await createBookingCreationRecovery(repo, row)).check()).status).toBe('cancelled');
    expect(await rows()).toEqual([]); expect(createCalls()).toHaveLength(0);
  });
  it('pending cancellation forbids execution even when the server still says unknown', async () => {
    const row = await pending(), engine = await createBookingCreationRecovery(repo, row), implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => args.p_cancel ? Promise.reject(new Error('Offline')) : implementation(name, args));
    await expect(engine.cancel()).rejects.toThrow();
    await expect(engine.retry()).rejects.toThrow('cancellation'); expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([row]);
  });
  it('a new authentication session can check or cancel, but cannot execute the original', async () => {
    const row = await pending(); authSession = id(88);
    const engine = await createBookingCreationRecovery(repo, row);
    await expect(engine.retry()).rejects.toThrow('earlier sign-in');
    expect((await engine.cancel()).status).toBe('cancelled'); expect(createCalls()).toHaveLength(0);
  });
  it('generic queue flush does not post a retained booking command', async () => {
    const row = await pending(); await mutationQueue.flush(); expect(await rows()).toEqual([row]); expect(createCalls()).toHaveLength(0);
  });
  it('new booking originals are opaque to the generic queue format, without changing unrelated writes', async () => {
    const row = await pending();
    expect(MUTATION_SCHEMA_VERSION).toBe(2);
    expect(row.schemaVersion).toBe(BOOKING_CREATION_QUEUE_SCHEMA_VERSION);
    expect(isSupportedMutationFormat(row)).toBe(false);
    await mutationQueue.retryFailed(); await mutationQueue.flush();
    expect(await rows()).toEqual([row]); expect(createCalls()).toHaveLength(0);
    expect((await (await createBookingCreationRecovery(repo,row)).retry()).status).toBe('committed');
    expect((await journal())[0].row).toEqual(row);
  });
  it('unchanged earlier cohort v2 originals can be cancelled without rewriting their metadata', async () => {
    const row = { ...await pending(), schemaVersion: 2 };
    await offlineDb.mutationQueue.put(row);
    expect((await (await createBookingCreationRecovery(repo,row)).cancel()).status).toBe('cancelled');
    expect((await journal())[0].row).toEqual(row); expect(createCalls()).toHaveLength(0);
  });
  it.each([undefined,0,1,4])('unknown booking queue format %s remains opaque and retained', async (version) => {
    const row = { ...await pending(), schemaVersion: version };
    await offlineDb.mutationQueue.put(row);
    expect(() => parseBookingOriginal(row)).toThrow('changed');
    await expect(createBookingCreationRecovery(repo,row)).rejects.toThrow();
    expect(await rows()).toEqual([row]); expect(createCalls()).toHaveLength(0);
  });
  it('other original Trip work blocks creation without reordering it', async () => {
    const row = await pending(), other = { ...row, id: id(90), url: `/trips/${trip}/family/other-original`, createdAt: row.createdAt + 1 };
    await offlineDb.mutationQueue.put(other);
    await expect((await createBookingCreationRecovery(repo, row)).retry()).rejects.toThrow('other original');
    expect(await rows()).toEqual(expect.arrayContaining([row, other])); expect(createCalls()).toHaveLength(0);
  });
  it('a mismatched receipt retains the original for explicit outcome recovery', async () => {
    const form = await open(), implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => name === 'create_family_booking_v1'
      ? { data: { ...receipt(args.p_command), reservation_id: id(90) }, error: null } : implementation(name, args));
    await expect(form.save(data(), [])).rejects.toThrow('another operation'); expect(await rows()).toHaveLength(1); expect(await journal()).toEqual([]);
  });
  it('an original modified during server outcome is not removed or rewritten', async () => {
    const row = await pending(true), engine = await createBookingCreationRecovery(repo, row), implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => {
      await offlineDb.mutationQueue.update(row.id, { attempts: 7 }); return implementation(name, args);
    });
    await expect(engine.check()).rejects.toThrow('changed'); expect((await rows())[0].attempts).toBe(7); expect(await journal()).toEqual([]);
  });
  it('unknown journal data is preserved and blocks all recovery writes', async () => {
    const row = await pending(); await offlineDb.syncMeta.put({ tripId: KEY, familyBookingCreationArchive: { format: 'future', entries: [] } } as never);
    await expect((await createBookingCreationRecovery(repo, row)).retry()).rejects.toThrow('changed');
    expect(await rows()).toEqual([row]); expect(createCalls()).toHaveLength(0);
  });
  it('a changed archived original cannot be treated as proof of a server decision', async () => {
    const row = await pending(true), engine = await createBookingCreationRecovery(repo, row); await engine.check();
    const meta = await offlineDb.syncMeta.get(KEY);
    (meta.familyBookingCreationArchive as { entries: Array<{ row_sha256: string }> }).entries[0].row_sha256 = '0'.repeat(64);
    await offlineDb.syncMeta.put(meta);
    await expect(engine.check()).rejects.toThrow('changed');
    expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta); expect(createCalls()).toHaveLength(1);
  });
  it('closing after the remote commit preserves the unacknowledged original', async () => {
    const form = await open(), implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => {
      const result = await implementation(name, args); if (name === 'create_family_booking_v1') form.close(); return result;
    });
    await expect(form.save(data(), [])).rejects.toThrow();
    expect(await rows()).toHaveLength(1); expect(await journal()).toEqual([]); expect(useTripStore.getState().reservations).toEqual([]);
    expect((await (await createBookingCreationRecovery(repo, (await rows())[0])).check()).status).toBe('committed');
  });
  it.each(['source', 'idempotency', 'query', 'scope'] as const)('handler refuses a mismatched %s before the SDK boundary', async (change) => {
    const row = await pending(), intent = structuredClone(row.body) as BookingCreationIntent;
    const before = boundary.rpc.mock.calls.length;
    if (change === 'source') intent.source_url = 'https://other.supabase.invalid';
    if (change === 'scope') intent.command.scope.person_id = id(90);
    await expect(handleFamilyBookingCreation(repo, { method: 'POST', pathname: row.url, body: intent,
      query: new URLSearchParams(change === 'query' ? 'extra=1' : ''),
      headers: { 'x-idempotency-key': change === 'idempotency' ? id(90) : row.id },
    })).rejects.toThrow();
    expect(boundary.rpc.mock.calls).toHaveLength(before); expect(await rows()).toEqual([row]);
  });
  it('cache cleanup and logout retain settled original decisions and their export', async () => {
    await reopenForUser(923); setAuthed(true);
    const row = await pending(true); await (await createBookingCreationRecovery(repo, row)).check();
    const meta = await offlineDb.syncMeta.get(KEY);
    await clearAll(); expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
    const exported = await prepareRetainedWorkExport(); expect(await exported.blob.text()).toContain('booking_creation_terminal_originals');
    await deleteCurrentUserDb(); await reopenForUser(923); setAuthed(true);
    expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
  });
  it('closing while waiting for the cross-tab queue lock aborts promptly and preserves original work', async () => {
    const row = await pending(), owner = captureWriteSession(), unlock = await acquireQueueLock(owner, 'exclusive', true), abort = new AbortController();
    const engine = await createBookingCreationRecovery(repo, row, { signal: abort.signal });
    const result = engine.retry(); abort.abort();
    await expect(result).rejects.toThrow(); required(unlock)();
    expect(await rows()).toEqual([row]); expect(createCalls()).toHaveLength(0);
  });
  it('concurrent retry and cancellation serialize to a single terminal operation', async () => {
    const row = await pending(), a = await createBookingCreationRecovery(repo, row), b = await createBookingCreationRecovery(repo, row);
    const results = await Promise.all([a.retry(), b.cancel()]);
    expect(new Set(results.map((r) => r.status)).size).toBe(1); expect(await rows()).toEqual([]); expect(await journal()).toHaveLength(1); expect(createCalls().length).toBeLessThanOrEqual(1);
  });
});

function Desktop() {
  const [visible, setVisible] = useState(true);
  return <ReservationModal isOpen={visible} onClose={() => { closed(); setVisible(false); }} onSave={legacy} reservation={null}
    days={[]} places={[]} assignments={{}} selectedDayId={null} files={[]} accommodations={[]} onFileDelete={legacy} />;
}
function Phone() {
  const [visible, setVisible] = useState(true);
  const planner = { t: (k: string) => k, toast, tripId: tripKey, days: [], places: [], tripAccommodations: [], tripMembers: [],
    selectedDayId: null, showReservationModal: visible, setShowReservationModal: (v: boolean) => { if (!v) closed(); setVisible(v); },
    editingReservation: null, setEditingReservation: vi.fn(), reservationPrefill: null, bookingForAssignmentId: null,
    setBookingForAssignmentId: vi.fn(), assignments: {}, handleSaveReservation: legacy, canUploadFiles: false,
    setReservationModalDayId: vi.fn(), reservationModalDayId: null, tripActions: { addFile: legacy } } as unknown as TripPlanner;
  return <MReservationSheet planner={planner} onOpenExpense={legacy} />;
}
describe('actual shared desktop/phone create callbacks', () => {
  it.each(['desktop', 'phone'] as const)('%s uses the observed creator and canonical refresh', async (shell) => {
    activateFamilyFrontend();
    render(shell === 'desktop' ? <Desktop /> : <Phone />);
    await waitFor(() => expect(calls('get_family_booking_creation_context_v1')).toHaveLength(1));
    fireEvent.change(screen.getByPlaceholderText('reservations.titlePlaceholder'), { target: { value: 'New untimed booking' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.add' }));
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(legacy).not.toHaveBeenCalled(); expect(createCalls()).toHaveLength(1);
    expect(useTripStore.getState().reservations[0].title).toBe('New untimed booking'); expect(await rows()).toEqual([]);
  });
});

describe('ordinary Trip recovery of original booking creation', () => {
  const recovery = (current = () => true) => createPlannerCommandRecovery(repo, trip, {
    source: () => boundary.source, current,
  });
  const inspect = async () => required(await recovery().inspect());
  const show = () => {
    const retry = vi.fn(async () => {});
    activateFamilyFrontend();
    const view = render(<FamilyPlannerTaskRecovery recovery={recovery()} problem={{ current: () => true, retry }} />);
    return { ...view, refresh: retry };
  };
  const startCancellation = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel original booking save…' }));
    await screen.findByRole('group', { name: 'Confirm cancellation of original save' });
  };
  it('discovers without executing, then checks a lost commit and requests a current Trip read', async () => {
    const row = await pending(true), before = boundary.rpc.mock.calls.length, view = show();
    await screen.findByRole('button', { name: 'Check original save' });
    expect(boundary.rpc.mock.calls).toHaveLength(before); expect(await rows()).toEqual([row]);
    fireEvent.click(screen.getByRole('button', { name: 'Check original save' }));
    await waitFor(() => expect(view.refresh).toHaveBeenCalledOnce());
    expect(createCalls()).toHaveLength(1); expect(await rows()).toEqual([]);
    expect((await journal())[0]).toMatchObject({ state: 'committed', row });
    expect(useTripStore.getState().reservations).toEqual([]); // Only the injected canonical read may publish.
  });
  it('ordinary Retry sends the exact unknown original and archives it', async () => {
    const row = await pending(), task = await inspect();
    expect(task.domain).toBe('booking'); expect(await task.retry()).toBe('committed');
    expect(createCalls()).toHaveLength(1); expect(createCalls()[0][1].p_command).toEqual((row.body as BookingCreationIntent).command);
    expect((await journal())[0]).toMatchObject({ state: 'committed', row });
  });
  it('cold entry needs no visible or published Trip snapshot to discover and resolve the original', async () => {
    const row = await pending(true); useTripStore.setState({ trip: null });
    const task = await inspect(); expect(await task.check()).toBe('committed');
    expect(useTripStore.getState().trip).toBeNull();
    expect((await journal())[0]).toMatchObject({ state: 'committed', row });
  });
  it('preparation and dismissal send nothing; a second confirmation cancels and refreshes', async () => {
    const row = await pending(), before = boundary.rpc.mock.calls.length, view = show();
    await startCancellation();
    expect(boundary.rpc.mock.calls).toHaveLength(before); expect(await journal()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Keep original save' }));
    expect(await rows()).toEqual([row]); expect(await journal()).toEqual([]);
    await startCancellation();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }));
    await waitFor(() => expect(view.refresh).toHaveBeenCalledOnce());
    expect((await journal())[0]).toMatchObject({ state: 'cancelled', row }); expect(createCalls()).toHaveLength(0);
  });
  it('a lost cancellation is rediscovered and Retry repeats only that cancellation', async () => {
    const row = await pending(); loseCancel = true;
    await expect(required((await inspect()).creation).prepare().then((d) => d.cancel())).rejects.toThrow();
    const task = await inspect(); expect(task.intent).toBe('cancel-command'); expect(task.creation).toBeUndefined();
    const view = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry original cancellation' }));
    await waitFor(() => expect(view.refresh).toHaveBeenCalledOnce());
    expect(createCalls()).toHaveLength(0); expect((await journal())[0]).toMatchObject({ state: 'cancelled', row });
  });
  it('an armed cancellation that never reached the server is checked without executing, then retried only as cancellation', async () => {
    const row = await pending(), implementation = required(boundary.rpc.getMockImplementation());
    boundary.rpc.mockImplementation(async (name, args) => {
      if (name === 'get_family_booking_creation_outcome_v1' && args.p_cancel) throw new Error('Not sent');
      return implementation(name, args);
    });
    await expect((await createBookingCreationRecovery(repo, row)).cancel()).rejects.toThrow();
    boundary.rpc.mockImplementation(implementation);
    const task = await inspect(); expect(task.intent).toBe('cancel-command');
    expect(await task.check()).toBe('unknown'); expect(await rows()).toEqual([row]);
    expect((await journal())[0].state).toBe('pending'); expect(createCalls()).toHaveLength(0);
    expect(await task.retry()).toBe('cancelled'); expect(createCalls()).toHaveLength(0);
  });
  it('confirmation of an already committed booking preserves the commit and only refreshes', async () => {
    const row = await pending(true), view = show();
    await startCancellation(); fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }));
    await waitFor(() => expect(view.refresh).toHaveBeenCalledOnce());
    expect((await journal())[0]).toMatchObject({ state: 'committed', row });
    expect(calls('get_family_booking_creation_outcome_v1').some(([, args]) => args.p_cancel)).toBe(false);
    expect(createCalls()).toHaveLength(1);
  });
  it('a pending archive without a live row remains discoverable and blocks canonical reads until confirmed', async () => {
    const row = await pending(); loseCancel = true;
    await expect((await createBookingCreationRecovery(repo, row)).cancel()).rejects.toThrow();
    await offlineDb.mutationQueue.delete(row.id);
    const work = vi.fn(async () => 'canonical');
    const read = () => guardedPlannerRead(captureReadSession(), { uuid: trip, native: tripKey }, () => new Error('Retained work'), work);
    await expect(read()).rejects.toThrow('Retained work'); expect(work).not.toHaveBeenCalled();
    expect(await (await inspect()).check()).toBe('cancelled');
    await expect(read()).resolves.toBe('canonical');
    expect((await journal())[0]).toMatchObject({ state: 'cancelled', row });
  });
  it('a pending decision for another Trip does not block this Trip read', async () => {
    const row = await pending(); loseCancel = true;
    await expect((await createBookingCreationRecovery(repo, row)).cancel()).rejects.toThrow();
    await expect(guardedPlannerRead(captureReadSession(), { uuid: id(90), native: 90 },
      () => new Error('Retained work'), async () => 'other Trip')).resolves.toBe('other Trip');
  });
  it('unrecognized archive metadata blocks reads and recovery without rewriting anything', async () => {
    const row = await pending(), meta = { tripId: KEY, familyBookingCreationArchive: { format: 'future', entries: [] } };
    await offlineDb.syncMeta.put(meta as never);
    await expect(recovery().inspect()).rejects.toThrow();
    await expect(guardedPlannerRead(captureReadSession(), { uuid: trip, native: tripKey },
      () => new Error('Retained work'), async () => 'unexpected')).rejects.toThrow('Retained work');
    expect(await rows()).toEqual([row]); expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
  });
  it.each(['source', 'actor', 'layer', 'epoch', 'view'] as const)('a captured %s change retires recovery without a request', async (change) => {
    const row = await pending(); let current = true;
    const task = required(await recovery(() => current).inspect()), before = boundary.rpc.mock.calls.length;
    if (change === 'source') boundary.source = 'https://another.supabase.invalid';
    if (change === 'actor') session = { ...session, personId: id(90) };
    if (change === 'layer') repo.setLayer(trip, 'myDraft');
    if (change === 'epoch') invalidateOfflineSession();
    if (change === 'view') current = false;
    await expect(task.check()).rejects.toThrow();
    expect(boundary.rpc.mock.calls).toHaveLength(before); expect(await rows()).toEqual([row]);
  });
  it('inspection does not offer another actor’s original', async () => {
    const row = await pending(); session = { ...session, personId: id(90) };
    (await repo.views()).ids.register('trip', trip);
    expect(await recovery().inspect()).toBeNull(); expect(await rows()).toEqual([row]);
  });
  it('a successor sign-in can check/cancel but cannot execute the original', async () => {
    const row = await pending(); authSession = id(90);
    const task = await inspect(); expect(await task.check()).toBe('unknown');
    await expect(task.retry()).rejects.toThrow('earlier sign-in'); expect(createCalls()).toHaveLength(0);
    expect(await (await required(task.creation).prepare()).cancel()).toBe('cancelled');
    expect((await journal())[0]).toMatchObject({ state: 'cancelled', row });
  });
  it('unmount aborts a recovery waiting for the queue lock', async () => {
    const row = await pending(), view = show();
    await screen.findByRole('button', { name: 'Retry original save' });
    const unlock = required(await acquireQueueLock(captureWriteSession(), 'exclusive', true));
    fireEvent.click(screen.getByRole('button', { name: 'Retry original save' }));
    view.unmount(); unlock();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(createCalls()).toHaveLength(0); expect(await rows()).toEqual([row]);
  });
});
