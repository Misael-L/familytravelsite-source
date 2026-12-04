import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { checkedLifecyclePlannerView } from './bookingLifecycleReadContract';
import { checkedCompletePlannerView } from './completePlannerContract';
import { projectCompleteLodgings, projectCompleteReservations } from './completePlannerProjection';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { completeTripCapture } from './plannerCompleteCapture';
import { projectPlannerState } from './plannerProjection';
import type { PlannerReadGuard } from './plannerReadGuard';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
type BookingReadOptions = {
  ordinaryBookings?: boolean;
  timedBookingRead?: boolean;
  hotelBookingRead?: boolean;
  bookingConversionRead?: boolean;
  bookingLifecycleRead?: boolean;
  nativeLifecycle?: boolean;
};
function nativeLifecycleGeneration(options: BookingReadOptions) {
  if (!options.nativeLifecycle) return;
  if (!options.bookingLifecycleRead)
    throw new FamilyApiError(
      409,
      'booking_lifecycle_native_read_required',
      'Native lifecycle requires the complete lifecycle read.'
    );
  return { rpc: 'get_family_complete_planner_view_v8', format: 'family.complete-planner-view.v8' };
}
function readGeneration(allocations: boolean, choice: boolean | BookingReadOptions) {
  const options = typeof choice === 'boolean' ? { ordinaryBookings: choice } : choice;
  const ordinary = options.ordinaryBookings,
    timed = options.timedBookingRead,
    hotel = options.hotelBookingRead,
    conversion = options.bookingConversionRead;
  if (conversion && !hotel)
    throw new FamilyApiError(409, 'booking_conversion_read_required', 'Conversions require the complete hotel read.');
  if (hotel && (!timed || !ordinary || !allocations))
    throw new FamilyApiError(
      409,
      'hotel_booking_read_required',
      'Hotel facts require the complete timed booking read.'
    );
  if (timed && (!ordinary || !allocations))
    throw new FamilyApiError(
      409,
      'timed_booking_read_required',
      'Timing facts require the complete ordinary booking read.'
    );
  const lifecycle = options.bookingLifecycleRead;
  if (lifecycle && !conversion)
    throw new FamilyApiError(
      409,
      'booking_lifecycle_read_required',
      'Booking Trash requires the complete conversion read.'
    );
  const native = nativeLifecycleGeneration(options);
  if (native) return native;
  const version = lifecycle ? 7 : conversion ? 6 : hotel ? 5 : timed ? 4 : ordinary ? 3 : allocations ? 2 : 1;
  return { rpc: `get_family_complete_planner_view_v${version}`, format: `family.complete-planner-view.v${version}` };
}
/** Published online candidate. Never interprets this complete packet as an older offline-cache grammar. */
export function createCompletePlannerReader(
  repo: FamilyFrontendRepository,
  disposed: () => boolean,
  source: () => string,
  bookingAllocations = false,
  bookingRead: boolean | BookingReadOptions = false
) {
  const generation = readGeneration(bookingAllocations, bookingRead);
  return {
    read: async (value: string | number, signal?: AbortSignal, guard?: PlannerReadGuard) => {
      const lease = captureReadSession(),
        origin = source(),
        opening = repo.captureContext(undefined, { revision: false });
      const checkOpening = () => {
        lease.assertCurrent();
        opening.assertCurrent();
        if (disposed() || source() !== origin || signal?.aborted || isEffectivelyOffline())
          throw new FamilyApiError(409, 'complete_planner_opening', 'The original online planner session ended.');
      };
      checkOpening();
      const actor = await repo.session();
      checkOpening();
      const trip = await repo.tripUuid(value);
      checkOpening();
      const views = await repo.views(),
        ids = views.ids;
      checkOpening();
      const owner = repo.captureContext(trip),
        layer = repo.getLayer(trip);
      const check = () => {
        lease.assertCurrent();
        owner.assertCurrent();
        if (
          disposed() ||
          source() !== origin ||
          signal?.aborted ||
          repo.knownViews()?.ids !== ids ||
          repo.getLayer(trip) !== layer ||
          layer !== 'published' ||
          isEffectivelyOffline()
        )
          throw new FamilyApiError(
            409,
            'complete_planner_scope',
            'A current online published Trip is required for this complete read.'
          );
      };
      const fence = async () => {
        check();
        const now = await repo.session();
        check();
        if (now.userId !== actor.userId || now.familyId !== actor.familyId || now.personId !== actor.personId)
          throw new FamilyApiError(409, 'complete_planner_actor', 'The complete planner account changed.');
        await guard?.check();
        check();
      };
      await fence();
      const request = getSupabaseBrowserClient().rpc(generation.rpc, { p_trip_id: trip });
      const response = await (signal ? request.abortSignal(signal) : request);
      await fence();
      if (response.error)
        throw new FamilyApiError(
          503,
          'complete_planner_unavailable',
          'The complete planner read was refused or unavailable.'
        );
      if (response.data?.format !== generation.format)
        throw new FamilyApiError(
          502,
          'complete_planner_generation',
          'The complete planner returned another read generation.'
        );
      const scope = {
        trip_id: trip,
        family_id: actor.familyId,
        user_id: actor.userId,
        person_id: actor.personId,
        layer: 'published' as const,
      };
      const lifecycle = ['family.complete-planner-view.v7', 'family.complete-planner-view.v8'].includes(
        generation.format
      )
        ? await checkedLifecyclePlannerView(
            response.data,
            scope,
            generation.format === 'family.complete-planner-view.v8'
          )
        : undefined;
      const checked = lifecycle?.complete ?? (await checkedCompletePlannerView(response.data, scope));
      await fence();
      if (!checked.planner.readiness.ready)
        throw new FamilyApiError(
          409,
          'complete_planner_readiness',
          'Resolve the retained planner work before loading this Trip.'
        );
      const state = await projectPlannerState(checked.planner.state, ids, fence);
      await fence();
      if (!state.readiness.ready)
        throw new FamilyApiError(
          409,
          'complete_planner_readiness',
          'The complete planner contains unclassified records.'
        );
      return projectRead(checked, state, views, lifecycle, fence);
    },
  };
}

/** Keep all checked source facts while separating the two native presentation sets. */
function projectRead(
  checked: Awaited<ReturnType<typeof checkedCompletePlannerView>>,
  state: Awaited<ReturnType<typeof projectPlannerState>>,
  views: Awaited<ReturnType<FamilyFrontendRepository['views']>>,
  lifecycle: Awaited<ReturnType<typeof checkedLifecyclePlannerView>> | undefined,
  fence: () => Promise<void>
) {
  const allReservations = projectCompleteReservations(checked, views);
  const trashIds = new Set(lifecycle?.trashedReservationIds.map((id) => views.ids.register('reservation', id)));
  return {
    ...(lifecycle
      ? {
          lifecycle: {
            view: lifecycle.view,
            retainedReservations: allReservations.filter((r) => trashIds.has(r.id)),
          },
        }
      : {}),
    planner: { ...checked.planner, state, [completeTripCapture]: undefined },
    booking: {
      packet: checked.transport.packet,
      reservations: allReservations.filter((r) => !trashIds.has(r.id)),
      fence,
    },
    stays: projectCompleteLodgings(checked, views.ids),
    view: checked.view,
    fence,
  };
}
