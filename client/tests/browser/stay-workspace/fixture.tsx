// Local-only composition of the product dialog, real cohort, SDK and nonce-owned Auth/REST fixture.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../../src/api/client';
import { offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import '../../../src/index.css';
import { FamilyPlannerBoundary } from '../../../src/integrations/family/FamilyPlannerBoundary';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { getSupabaseUrl } from '../../../src/integrations/family/legacy/data/supabase/env';
import { currentPlannerBoundaryOwner } from '../../../src/integrations/family/plannerBoundaryOwner';
import { createFamilyPlannerCohort } from '../../../src/integrations/family/plannerCohort';
import { FamilyFrontendRepository, type FamilySession } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { stayManagementArchiveSnapshot } from '../../../src/integrations/family/stayManagementQueue';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import '../../../src/mobile/mobile.css';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { mutationQueue } from '../../../src/sync/mutationQueue';
import { prepareRetainedWorkExport } from '../../../src/sync/retainedRecovery';
import { captureWriteSession } from '../../../src/sync/writeSession';
type Config = {
  trip_id: string;
  user_id: string;
  family_id: string;
  person_id: string;
  location_id: string;
  hotel_id: string;
};
type Login = { email: string; password: string; factor: string; code: string };
const sdk = getSupabaseBrowserClient();
let actor: FamilySession | null = null,
  cohort: ReturnType<typeof createFamilyPlannerCohort> | undefined,
  release: (() => void) | undefined,
  config: Config;
const failures: string[] = [];
const checked = <T,>(r: { data: T; error: unknown }) => {
  if (r.error) throw new Error('Actual SDK request refused');
  return r.data;
};
const repo = new FamilyFrontendRepository(
  async () => {
    if (!actor || !(await sdk.auth.getSession()).data.session) throw new Error('Actual sign-in required');
    return actor;
  },
  undefined,
  () => (actor ? { ...actor, source: getSupabaseUrl() } : null)
);
const host = document.getElementById('root');
if (!host) throw new Error('Fixture root required');
const root = createRoot(host);
async function boot(next: Config, login?: Login) {
  release?.();
  release = undefined;
  actor = null;
  repo.clear();
  config = next;
  failures.splice(0);
  if (login) {
    checked(await sdk.auth.signInWithPassword({ email: login.email, password: login.password }));
    const challenge = checked(await sdk.auth.mfa.challenge({ factorId: login.factor }));
    checked(await sdk.auth.mfa.verify({ factorId: login.factor, challengeId: challenge.id, code: login.code }));
  }
  const { user } = checked(await sdk.auth.getUser()),
    b = checked(await sdk.rpc('get_my_auth_bootstrap'));
  if (
    !user ||
    user.id !== next.user_id ||
    b.gate !== 'ok' ||
    b.family_id !== next.family_id ||
    b.person_id !== next.person_id
  )
    throw new Error('Unexpected actual Family bootstrap');
  actor = {
    userId: user.id,
    familyId: b.family_id,
    personId: b.person_id,
    user: { username: 'Synthetic lodging actor', email: user.email, avatar_url: null, created_at: user.created_at },
  };
  activateFamilyFrontend();
  setAuthed(true);
  const views = await repo.views();
  await reopenForUser(views.ids.register('auth', user.id));
  cohort = createFamilyPlannerCohort(repo, {
    stayManagement: true,
    reportError: (e) => failures.push(e instanceof Error ? e.message : 'Planner read refused'),
  });
  release = cohort.install();
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  try {
    await cohort.loadTrip(config.trip_id);
  } catch (e) {
    if (
      !(await offlineDb.mutationQueue.count()) &&
      !(await stayManagementArchiveSnapshot(captureWriteSession())).entries.some((entry) => entry.state === 'pending')
    )
      throw e;
  }
  const native = views.ids.register('trip', config.trip_id),
    owner = currentPlannerBoundaryOwner();
  root.render(
    <TranslationProvider>
      <MemoryRouter key={crypto.randomUUID()} initialEntries={['/trips/' + native]}>
        <Routes>
          <Route
            path="/trips/:id"
            element={
              <FamilyPlannerBoundary owner={owner}>
                <PlannerFacts />
              </FamilyPlannerBoundary>
            }
          />
        </Routes>
      </MemoryRouter>
    </TranslationProvider>
  );
}
export function PlannerFacts() {
  const days = useTripStore((s) => s.days),
    reservations = useTripStore((s) => s.reservations),
    assignments = useTripStore((s) => s.assignments);
  return (
    <main>
      <h1>Qualified local planner</h1>
      <p data-testid="planner-counts">
        {days.length} days · {reservations.length} bookings · {Object.values(assignments).flat().length} visits
      </p>
    </main>
  );
}
async function management() {
  return checked(
    await sdk.rpc('get_family_stay_management_view_v1', { p_trip_id: config.trip_id, p_after: null, p_limit: 25 })
  );
}
async function appendDay() {
  const calendar = checked(await sdk.rpc('get_family_trip_calendar_v1', { p_trip_id: config.trip_id }));
  checked(
    await sdk.rpc('revise_family_trip_calendar_v2', {
      p_trip_id: config.trip_id,
      p_operation_id: crypto.randomUUID(),
      p_observation: calendar.observation,
      p_change: { action: 'append' },
    })
  );
}
Object.assign(globalThis, {
  stayWorkspace: {
    ready: true,
    boot,
    management,
    appendDay,
    model: async () => ({
      view: await management(),
      rows: await offlineDb.mutationQueue.toArray(),
      archive: (await stayManagementArchiveSnapshot(captureWriteSession())).entries,
      days: useTripStore.getState().days,
      reservations: useTripStore.getState().reservations,
      assignments: useTripStore.getState().assignments,
      failures: [...failures],
      locks: !!navigator.locks,
      db: offlineDb.name,
    }),
    flush: () => mutationQueue.flush(),
    exported: async () => JSON.parse(await (await prepareRetainedWorkExport()).blob.text()),
  },
});
