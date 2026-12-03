import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import packets from '../../../tests/helpers/fixtures/completeHotelBooking.json';
import historical from '../../../tests/helpers/fixtures/completeTimedBooking.json';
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
const scope = packets.manual_stay.scope;
const opening = () =>
  createCompletePlannerReader(
    repo,
    () => disposed,
    () => source,
    true,
    { ordinaryBookings: true, timedBookingRead: true, hotelBookingRead: true }
  );
const bindActor = async (s: typeof scope) => {
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic hotel reader',
      email: 'reader@fixture.invalid',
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
  (await repo.views()).ids.register('trip', s.trip_id);
};
beforeEach(async () => {
  await resetOfflineTestDatabase();
  _resetNetworkMode();
  setAuthed(true);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  source = 'https://hotel.fixture.invalid';
  disposed = false;
  await bindActor(scope);
  packet = structuredClone(packets.manual_stay);
  sdk.rpc.mockReset();
  sdk.rpc.mockImplementation(async () => ({ data: packet, error: null }));
});
afterEach(async () => {
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
it('explicit hotel candidate reads v5 once and retains its independent hotel facts', async () => {
  const result = await opening().read(scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v5', { p_trip_id: scope.trip_id });
  expect(result.view).toEqual(packet);
  const hotel = result.booking.reservations.find((r) => r.type === 'hotel');
  if (!hotel) throw new Error('Projected synthetic hotel required');
  expect(hotel.family_hotel_booking.trip_revision).toBe(result.view.revision);
  expect(hotel.family_hotel_booking.linked_stay?.active).toBe(true);
  await result.fence();
});
it.each([
  [
    'source',
    () => {
      source = 'https://different.fixture.invalid';
    },
  ],
  [
    'disposal',
    () => {
      disposed = true;
    },
  ],
  [
    'actor',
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
    'draft layer',
    () => {
      repo.setLayer(scope.trip_id, 'myDraft');
    },
  ],
] as const)('does not publish a delayed hotel response after %s changes', async (_label, change) => {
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
it('aborted hotel reads cannot publish the response', async () => {
  const controller = new AbortController();
  sdk.rpc.mockImplementation(async () => {
    controller.abort();
    return { data: packet, error: null };
  });
  await expect(opening().read(scope.trip_id, controller.signal)).rejects.toThrow();
});
it('does not silently downgrade after the API returns an older grammar', async () => {
  packet = { ...packets.manual_stay, format: 'family.complete-planner-view.v4' };
  await expect(opening().read(scope.trip_id)).rejects.toThrow('generation');
  expect(sdk.rpc).toHaveBeenCalledTimes(1);
});
it('does not silently try another RPC after a refused hotel read', async () => {
  sdk.rpc.mockResolvedValue({ data: null, error: { message: 'Synthetic API refusal' } });
  await expect(opening().read(scope.trip_id)).rejects.toThrow('unavailable');
  expect(sdk.rpc).toHaveBeenCalledTimes(1);
});
it('the Trip guard holds a hotel read while prior original work is unresolved', async () => {
  const native = (await repo.views()).ids.register('trip', scope.trip_id);
  await expect(
    guardedPlannerRead(
      captureReadSession(),
      { uuid: scope.trip_id, native },
      () => new Error('Original work retained'),
      async (guard) => {
        vi.spyOn(guard, 'check').mockRejectedValue(new Error('Original work retained'));
        return opening().read(scope.trip_id, undefined, guard);
      }
    )
  ).rejects.toThrow('Original work retained');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('historical timing selection still reads v4 without hotel admission or markers', async () => {
  await bindActor(historical.confirmed.scope);
  packet = structuredClone(historical.confirmed);
  const result = await createCompletePlannerReader(
    repo,
    () => disposed,
    () => source,
    true,
    { ordinaryBookings: true, timedBookingRead: true }
  ).read(historical.confirmed.scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v4', {
    p_trip_id: historical.confirmed.scope.trip_id,
  });
  expect(result.booking.reservations.every((r) => !('family_hotel_booking' in r))).toBe(true);
});
it.each([
  [false, false, false],
  [true, false, true],
  [true, true, false],
  [false, true, true],
])('hotel read requires allocation/ordinary/timing prerequisites (%s/%s/%s)', (allocations, ordinary, timed) => {
  expect(() =>
    createCompletePlannerReader(
      repo,
      () => false,
      () => source,
      allocations,
      { ordinaryBookings: ordinary, timedBookingRead: timed, hotelBookingRead: true }
    )
  ).toThrow('complete timed');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('incomplete cohort composition refuses hotel read before ports are installed', () => {
  expect(() =>
    createFamilyPlannerCohort(repo, { reportError: vi.fn(), hotelBookingRead: true, completePlanner: true })
  ).toThrow('complete timed');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('going offline before opening never calls the hotel API', async () => {
  setForcedOffline(true);
  await expect(opening().read(scope.trip_id)).rejects.toThrow();
  expect(sdk.rpc).not.toHaveBeenCalled();
});
