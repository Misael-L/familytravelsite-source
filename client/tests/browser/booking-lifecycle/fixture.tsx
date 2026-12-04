// Local-only composition of production components, SDK, original journal and actual browser storage.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../../src/api/client';
import { useReservationCard } from '../../../src/components/Planner/bookings/useReservationCard';
import { useReservationDelete } from '../../../src/components/Planner/bookings/useReservationDelete';
import { ToastContainer } from '../../../src/components/shared/Toast';
import { invalidateOfflineSession, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import '../../../src/index.css';
import { FamilyBookingLifecycleEntry } from '../../../src/integrations/family/FamilyBookingLifecycle';
import { FamilyPlannerBoundary } from '../../../src/integrations/family/FamilyPlannerBoundary';
import { bookingLifecycleArchiveSnapshot } from '../../../src/integrations/family/bookingLifecycleQueue';
import { createBookingLifecycleRecovery } from '../../../src/integrations/family/bookingLifecycleRecovery';
import type { BookingLifecycleWorkspaceSession } from '../../../src/integrations/family/bookingLifecycleWorkspacePort';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { getSupabaseUrl } from '../../../src/integrations/family/legacy/data/supabase/env';
import { currentPlannerBoundaryOwner } from '../../../src/integrations/family/plannerBoundaryOwner';
import { createFamilyPlannerCohort } from '../../../src/integrations/family/plannerCohort';
import { FamilyFrontendRepository, type FamilySession } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import '../../../src/mobile/mobile.css';
import { useAddonStore } from '../../../src/store/addonStore';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { setForcedOffline } from '../../../src/sync/networkMode';
import { captureWriteSession } from '../../../src/sync/writeSession';
import type { Reservation } from '../../../src/types';

type Config = {
  trip_id: string;
  booking_id: string;
  user_id: string;
  family_id: string;
  person_id: string;
  profile: 'desktop' | 'phone';
};
type Login = { email: string; password: string; factor: string; code: string };
const sdk = getSupabaseBrowserClient();
let actor: FamilySession | null = null;
let cohort: ReturnType<typeof createFamilyPlannerCohort>;
let release: (() => void) | undefined;
let config: Config;
let source = getSupabaseUrl();
let forbiddenCalls = 0;
let captured: BookingLifecycleWorkspaceSession | undefined;
const failures: string[] = [];
const checked = <T,>(r: { data: T; error: unknown }): T => {
  if (r.error) throw r.error;
  return r.data;
};
const repo = new FamilyFrontendRepository(
  async () => {
    if (!actor || !(await sdk.auth.getSession()).data.session) throw new Error('Actual sign-in required');
    return actor;
  },
  undefined,
  () => (actor ? { ...actor, source } : null)
);
const host = document.getElementById('root');
if (!host) throw new Error('Fixture root required');
const root = createRoot(host);
const forbidden = () => {
  forbiddenCalls++;
  throw new Error('Raw physical booking deletion is forbidden');
};
function Remove({ row }: { row: Reservation }) {
  const desktop = useReservationDelete(
    forbidden,
    () => {
      failures.push('The native booking removal could not open.');
    },
    () => {}
  );
  const phone = useReservationCard(
    row,
    { settings: {}, toast: { error: (e: string) => failures.push(e) }, t: (k: string) => k },
    forbidden
  );
  return (
    <button onClick={() => (config.profile === 'phone' ? phone.askDelete() : desktop.requestDelete(row))}>
      Remove booking
    </button>
  );
}
function NativePlanner() {
  const rows = useTripStore((s) => s.reservations);
  return (
    <main className="p-4">
      <h1>Booking lifecycle browser candidate</h1>
      <FamilyBookingLifecycleEntry />
      {rows.map((r) => (
        <div key={r.id}>
          <span>{r.title}</span>
          <Remove row={r} />
        </div>
      ))}
      <ToastContainer />
    </main>
  );
}
async function boot(next: Config, login?: Login) {
  root.render(null);
  release?.();
  release = undefined;
  captured = undefined;
  actor = null;
  repo.clear();
  config = next;
  failures.splice(0);
  source = getSupabaseUrl();
  setForcedOffline(false);
  if (login) {
    checked(await sdk.auth.signInWithPassword({ email: login.email, password: login.password }));
    const challenge = checked(await sdk.auth.mfa.challenge({ factorId: login.factor }));
    checked(await sdk.auth.mfa.verify({ factorId: login.factor, challengeId: challenge.id, code: login.code }));
  }
  const { user } = checked(await sdk.auth.getUser());
  const b = checked(await sdk.rpc('get_my_auth_bootstrap'));
  if (
    !user ||
    user.id !== next.user_id ||
    b.gate !== 'ok' ||
    b.family_id !== next.family_id ||
    b.person_id !== next.person_id
  )
    throw new Error('Unexpected real Family bootstrap');
  actor = {
    userId: user.id,
    familyId: b.family_id,
    personId: b.person_id,
    user: {
      username: 'Synthetic browser actor',
      email: user.email,
      avatar_url: null,
      created_at: user.created_at,
    },
  };
  activateFamilyFrontend();
  setAuthed(true);
  useAddonStore.setState({ addons: [], loaded: true });
  const views = await repo.views();
  await reopenForUser(views.ids.register('auth', user.id));
  cohort = createFamilyPlannerCohort(repo, {
    completePlanner: true,
    bookingAllocations: true,
    bookingUnits: true,
    bookingReview: true,
    ordinaryBookings: true,
    timedBookingRead: true,
    timedBookings: true,
    hotelBookingRead: true,
    hotelBookings: true,
    bookingConversions: true,
    bookingLifecycle: true,
    bookingLifecycleControls: true,
    nativeBookingControls: false,
    source: () => source,
    reportError: (e) => failures.push(e instanceof Error ? e.message : String(e)),
  });
  release = cohort.install();
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  try {
    await cohort.loadTrip(config.trip_id);
  } catch (e) {
    const s = await bookingLifecycleArchiveSnapshot(captureWriteSession());
    if (!s.rows.length && !s.entries.some((x) => x.state === 'pending')) throw e;
  }
  const native = views.ids.register('trip', config.trip_id);
  root.render(
    <TranslationProvider>
      <MemoryRouter key={crypto.randomUUID()} initialEntries={['/trips/' + native]}>
        <Routes>
          <Route
            path="/trips/:id"
            element={
              <FamilyPlannerBoundary owner={currentPlannerBoundaryOwner()}>
                <NativePlanner />
              </FamilyPlannerBoundary>
            }
          />
        </Routes>
      </MemoryRouter>
    </TranslationProvider>
  );
}
async function snapshot() {
  const s = await bookingLifecycleArchiveSnapshot(captureWriteSession());
  const t = useTripStore.getState();
  return {
    rows: s.rows,
    meta: s.meta,
    journal: s.entries,
    active: t.reservations,
    retained: t.familyBookingLifecycle?.retainedReservations,
    budget: t.budgetItems,
    files: t.files,
    failures,
    forbiddenCalls,
    db: offlineDb.name,
    locks: !!navigator.locks,
  };
}
Object.assign(globalThis, {
  lifecycleBrowser: {
    ready: true,
    boot,
    snapshot,
    facts: async () => checked(await sdk.rpc('get_family_complete_planner_view_v7', { p_trip_id: config.trip_id })),
    refresh: () => cohort.loadTrip(config.trip_id),
    offline: (v: boolean) => setForcedOffline(v),
    // Captures the actual port; ownership changes below test its production fences, not an alternate command path.
    capture: async () => {
      captured?.close();
      captured = await cohort.bookingLifecycle.open(config.trip_id);
      return captured.current();
    },
    retire: async (kind: string) => {
      if (kind === 'source') source += '/changed';
      else if (kind === 'actor') {
        if (!actor) throw new Error('Actor required');
        actor = { ...actor, personId: crypto.randomUUID() };
      } else if (kind === 'layer') repo.setLayer(config.trip_id, 'myDraft');
      else if (kind === 'owner') await reopenForUser('synthetic-other-private-owner');
      else if (kind === 'dispose') release?.();
      else if (kind === 'session') invalidateOfflineSession();
      else throw new Error('Unsupported retirement');
      let refused = false;
      try {
        await captured?.read();
      } catch {
        refused = true;
      }
      return { current: captured?.current(), refused };
    },
    originalRecovery: async (
      row: Parameters<typeof createBookingLifecycleRecovery>[1],
      action: 'check' | 'retry' | 'cancel'
    ) => {
      try {
        return { result: await (await createBookingLifecycleRecovery(repo, row))[action]() };
      } catch (e) {
        return { refused: true, message: e instanceof Error ? e.message : String(e) };
      }
    },
    // Simulates a queue row already gone but an armed journal intact, through the real IndexedDB transaction.
    journalOnly: async (id: string) => {
      const owner = captureWriteSession();
      owner.assertCurrent();
      await owner.db.mutationQueue.delete(id);
      owner.assertCurrent();
    },
  },
});
