// Real main/App entry. Sign-in uses the actual UI. This QA bridge only observes
// state and invokes ordinary global logout; it installs no substitute adapters.
import { offlineDb } from '../../../src/db/offlineDb';
import { currentPlannerBoundaryOwner } from '../../../src/integrations/family/plannerBoundaryOwner';
import '../../../src/main';
import { currentPlannerReadPort } from '../../../src/repo/plannerReadPort';
import { useAuthStore } from '../../../src/store/authStore';
import { useTripStore } from '../../../src/store/tripStore';
Object.assign(globalThis, {
  plannerAuthority: {
    ready: true,
    signout: () => useAuthStore.getState().logout(),
    model: async () => {
      const state = useTripStore.getState(),
        auth = useAuthStore.getState();
      return {
        trip: state.trip,
        days: state.days,
        places: state.places,
        assignments: state.assignments,
        dayNotes: state.dayNotes,
        todoItems: state.todoItems,
        packingItems: state.packingItems,
        reservations: state.reservations,
        stays: state.trip ? currentPlannerReadPort()?.currentStays?.(state.trip.id) : null,
        publication: !!currentPlannerBoundaryOwner()?.get(),
        readProblem: currentPlannerBoundaryOwner()?.getProblem()?.message ?? null,
        authenticated: auth.isAuthenticated,
        authFailed: auth.authCheckFailed,
        rows: await offlineDb.mutationQueue.toArray(),
      };
    },
  },
});
