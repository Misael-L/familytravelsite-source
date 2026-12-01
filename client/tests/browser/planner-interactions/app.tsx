// Real main/App entry. This read-only QA bridge performs actual SDK sign-in and
// the ordinary auth load; it installs no substitute adapters, stores or cohorts.
import { offlineDb } from '../../../src/db/offlineDb';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { currentPlannerBoundaryOwner } from '../../../src/integrations/family/plannerBoundaryOwner';
import '../../../src/main';
import { currentPlannerReadPort } from '../../../src/repo/plannerReadPort';
import { useAuthStore } from '../../../src/store/authStore';
import { useTripStore } from '../../../src/store/tripStore';
const sdk = getSupabaseBrowserClient();
const checked = <T,>(response: { data: T; error: unknown }) => {
  if (response.error) throw new Error('Actual SDK sign-in refused');
  return response.data;
};
Object.assign(globalThis, {
  plannerInteractions: {
    ready: true,
    signin: async (login: { email: string; password: string; factor: string; code: string }) => {
      checked(await sdk.auth.signInWithPassword({ email: login.email, password: login.password }));
      const challenge = checked(await sdk.auth.mfa.challenge({ factorId: login.factor }));
      checked(await sdk.auth.mfa.verify({ factorId: login.factor, challengeId: challenge.id, code: login.code }));
      await useAuthStore.getState().loadUser();
      if (!useAuthStore.getState().isAuthenticated) throw new Error('Ordinary App sign-in did not qualify');
    },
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
        authenticated: auth.isAuthenticated,
        authFailed: auth.authCheckFailed,
        rows: await offlineDb.mutationQueue.toArray(),
      };
    },
  },
});
