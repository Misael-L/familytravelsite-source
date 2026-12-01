import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { checkedCompletePlannerView } from './completePlannerContract';
import { projectCompleteLodgings, projectCompleteReservations } from './completePlannerProjection';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { completeTripCapture } from './plannerCompleteCapture';
import { projectPlannerState } from './plannerProjection';
import type { PlannerReadGuard } from './plannerReadGuard';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
/** Published online candidate. Never interprets this complete packet as an older offline-cache grammar. */
export function createCompletePlannerReader(
  repo: FamilyFrontendRepository,
  disposed: () => boolean,
  source: () => string
) {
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
      const response = await getSupabaseBrowserClient().rpc('get_family_complete_planner_view_v1', { p_trip_id: trip });
      await fence();
      if (response.error)
        throw new FamilyApiError(
          503,
          'complete_planner_unavailable',
          'The complete planner read was refused or unavailable.'
        );
      const checked = await checkedCompletePlannerView(response.data, {
        trip_id: trip,
        family_id: actor.familyId,
        user_id: actor.userId,
        person_id: actor.personId,
        layer: 'published',
      });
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
      return {
        planner: { ...checked.planner, state, [completeTripCapture]: undefined },
        booking: { packet: checked.transport.packet, reservations: projectCompleteReservations(checked, views), fence },
        stays: projectCompleteLodgings(checked, ids),
        view: checked.view,
        fence,
      };
    },
  };
}
