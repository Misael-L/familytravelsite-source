import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import packets from '../../../tests/helpers/fixtures/completeTimedBooking.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { createCompletePlannerReader } from './completePlannerRead';
import { createFamilyPlannerCohort } from './plannerCohort';
import { guardedPlannerRead } from './plannerReadGuard';
import { FamilyFrontendRepository, type FamilySession } from './repository';

const sdk = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
let repo: FamilyFrontendRepository, actor: FamilySession, source: string, disposed: boolean;
let packet: unknown;
const scope = packets.confirmed.scope;
const opening = () =>
  createCompletePlannerReader(
    repo,
    () => disposed,
    () => source,
    true,
    { ordinaryBookings: true, timedBookingRead: true }
  );
beforeEach(async () => {
  await resetOfflineTestDatabase();
  _resetNetworkMode();
  setAuthed(true);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  source = 'https://timing.fixture.invalid';
  disposed = false;
  actor = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: {
      username: 'Synthetic read actor',
      email: 'timing@fixture.invalid',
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
  (await repo.views()).ids.register('trip', scope.trip_id);
  packet = structuredClone(packets.confirmed);
  sdk.rpc.mockReset();
  sdk.rpc.mockImplementation(async () => ({ data: packet, error: null }));
});
afterEach(async () => {
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
it('explicit candidate reads v4 once and projects the same retained timing facts', async () => {
  const result = await opening().read(scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v4', { p_trip_id: scope.trip_id });
  expect(result.view).toEqual(packet);
  expect(result.booking.reservations[0].family_booking_timing.trip_revision).toBe(packets.confirmed.revision);
  await result.fence();
});
it.each([
  [
    'source',
    () => {
      source = 'https://other.fixture.invalid';
    },
  ],
  [
    'disposed',
    () => {
      disposed = true;
    },
  ],
  [
    'account',
    () => {
      actor = { ...actor, personId: scope.user_id };
    },
  ],
  [
    'private database lease',
    () => {
      invalidateOfflineSession();
    },
  ],
  [
    'sign-out',
    () => {
      setAuthed(false);
    },
  ],
  [
    'offline',
    () => {
      setForcedOffline(true);
    },
  ],
  [
    'Trip draft layer',
    () => {
      repo.setLayer(scope.trip_id, 'myDraft');
    },
  ],
] as const)('does not publish a delayed timing response after %s changes', async (_label, change) => {
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => {
      release = r;
    }),
    arrived = new Promise<void>((r) => {
      entered = r;
    });
  sdk.rpc.mockImplementation(async () => {
    entered();
    await gate;
    return { data: packet, error: null };
  });
  const result = opening().read(scope.trip_id);
  await arrived;
  change();
  release();
  await expect(result).rejects.toThrow();
  expect(sdk.rpc).toHaveBeenCalledTimes(1);
});
it('aborting a delayed timing read cannot publish the response', async () => {
  const controller = new AbortController();
  sdk.rpc.mockImplementation(async () => {
    controller.abort();
    return { data: packet, error: null };
  });
  await expect(opening().read(scope.trip_id, controller.signal)).rejects.toThrow();
});
it('refuses a downgraded response instead of retrying the old read API', async () => {
  packet = { ...packets.confirmed, format: 'family.complete-planner-view.v3' };
  await expect(opening().read(scope.trip_id)).rejects.toThrow('generation');
  expect(sdk.rpc).toHaveBeenCalledTimes(1);
});
it('does not silently retry another generation after a refused API call', async () => {
  sdk.rpc.mockResolvedValue({ data: null, error: { message: 'Refused synthetic read' } });
  await expect(opening().read(scope.trip_id)).rejects.toThrow('unavailable');
  expect(sdk.rpc).toHaveBeenCalledTimes(1);
});
it('holds a new complete read when the inherited Trip guard refuses local work', async () => {
  const native = (await repo.views()).ids.register('trip', scope.trip_id);
  await expect(
    guardedPlannerRead(
      captureReadSession(),
      { uuid: scope.trip_id, native },
      () => new Error('Local original retained'),
      async (guard) => {
        vi.spyOn(guard, 'check').mockRejectedValue(new Error('Local original retained'));
        return opening().read(scope.trip_id, undefined, guard);
      }
    )
  ).rejects.toThrow('Local original retained');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('normal v3 read admission stays unchanged and never requests timing v4', async () => {
  const { booking_timings: _timing, ...base } = packets.confirmed;
  packet = { ...base, format: 'family.complete-planner-view.v3' };
  const result = await createCompletePlannerReader(
    repo,
    () => disposed,
    () => source,
    true,
    true
  ).read(scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v3', { p_trip_id: scope.trip_id });
  expect(result.booking.reservations[0]).not.toHaveProperty('family_booking_timing');
});
it.each([
  [false, false],
  [true, false],
  [false, true],
])('timing read cannot omit allocation/ordinary prerequisites (%s/%s)', (allocations, ordinary) => {
  expect(() =>
    createCompletePlannerReader(
      repo,
      () => false,
      () => source,
      allocations,
      { ordinaryBookings: ordinary, timedBookingRead: true }
    )
  ).toThrow('complete ordinary');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('timing read cannot be composed into a normal cohort without the complete ordinary candidate', () => {
  expect(() => createFamilyPlannerCohort(repo, { reportError: vi.fn(), timedBookingRead: true })).toThrow(
    'complete ordinary'
  );
  expect(sdk.rpc).not.toHaveBeenCalled();
});
