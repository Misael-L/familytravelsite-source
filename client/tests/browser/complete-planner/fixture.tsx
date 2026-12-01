// Local-only actual desktop/phone transport entrypoints, complete cohort and real owned Auth/REST services.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../../src/api/client';
import { TransportModal } from '../../../src/components/Planner/TransportModal';
import { invalidateOfflineSession, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import '../../../src/index.css';
import { createFamilyApplicationHandler } from '../../../src/integrations/family/applicationHandler';
import { FamilyPlannerBoundary } from '../../../src/integrations/family/FamilyPlannerBoundary';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { getSupabaseUrl } from '../../../src/integrations/family/legacy/data/supabase/env';
import { installFamilyPlanner } from '../../../src/integrations/family/plannerBootstrap';
import { currentPlannerBoundaryOwner } from '../../../src/integrations/family/plannerBoundaryOwner';
import { FamilyFrontendRepository, type FamilySession } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import { transportConversionArchiveSnapshot } from '../../../src/integrations/family/transportConversionQueue';
import { transportDocumentArchiveSnapshot } from '../../../src/integrations/family/transportDocumentQueue';
import {
  automatedTransportActionsAvailable,
  transportPlannerActionsAvailable,
  useFamilyUiPermissions,
} from '../../../src/integrations/family/uiPermissions';
import '../../../src/mobile/mobile.css';
import type { TripPlanner } from '../../../src/mobile/screens/trip/MTripShell';
import MTransportFormSheet from '../../../src/mobile/screens/trip/sheets/MTransportFormSheet';
import { currentPlannerReadPort } from '../../../src/repo/plannerReadPort';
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
  normalized_id: string;
  legacy_id: string;
  profile: 'desktop' | 'phone';
};
type Login = { email: string; password: string; factor: string; code: string };
const sdk = getSupabaseBrowserClient();
let actor: FamilySession | null = null,
  cohort: ReturnType<typeof installFamilyPlanner> | undefined,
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
    user: {
      username: 'Synthetic native transport actor',
      email: user.email,
      avatar_url: null,
      created_at: user.created_at,
    },
  };
  activateFamilyFrontend();
  setAuthed(true);
  const views = await repo.views();
  await reopenForUser(views.ids.register('auth', user.id));
  cohort = installFamilyPlanner(repo, createFamilyApplicationHandler(repo));
  release = cohort.dispose;
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  try {
    await currentPlannerReadPort()?.loadTrip?.(config.trip_id);
  } catch (e) {
    if (
      !(await offlineDb.mutationQueue.count()) &&
      !(await transportDocumentArchiveSnapshot(captureWriteSession())).entries.some(
        (entry) => entry.state === 'pending'
      ) &&
      !(await transportConversionArchiveSnapshot(captureWriteSession())).entries.some(
        (entry) => entry.state === 'pending'
      )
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
                <NativePlanner />
              </FamilyPlannerBoundary>
            }
          />
        </Routes>
      </MemoryRouter>
    </TranslationProvider>
  );
}
let forceOpen: ((id?: string) => void) | undefined;
export function NativePlanner() {
  const trip = useTripStore((s) => s.trip),
    reservations = useTripStore((s) => s.reservations);
  useFamilyUiPermissions((s) => s.controller);
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<number | null>(null);
  const editing = selected === null ? null : (reservations.find((r) => r.id === selected) ?? null);
  useEffect(() => {
    forceOpen = (id) => {
      const views = repo.knownViews();
      if (!views) throw new Error('A current Trip view is required.');
      setSelected(id ? views.ids.register('reservation', id) : null);
      setOpen(true);
    };
  }, []);
  const close = () => {
    setOpen(false);
    setSelected(null);
  };
  const rawSave = async () => {
    failures.push('Legacy raw transport save called');
    throw new Error('Legacy raw save forbidden');
  };
  const p = {
    tripId: trip?.id ?? 0,
    showTransportModal: open,
    editingTransport: editing,
    transportPrefill: null,
    transportModalAutomated: false,
    transitPrefill: null,
    setShowTransportModal: setOpen,
    setEditingTransport: () => setSelected(null),
    setTransportModalDayId: () => {},
    setTransportModalAutomated: () => {},
    setTransitPrefill: () => {},
    handleSaveTransport: rawSave,
  } as unknown as TripPlanner;
  return (
    <main>
      <h1>Qualified native transport planner</h1>
      <p>
        {useTripStore.getState().days.length} days · {reservations.length} bookings
      </p>
      <button
        type="button"
        disabled={!transportPlannerActionsAvailable()}
        onClick={() => {
          setSelected(null);
          setOpen(true);
        }}
      >
        New transport
      </button>
      {reservations
        .filter((r) => r.type !== 'hotel')
        .map((r) => (
          <button
            type="button"
            key={r.id}
            disabled={!transportPlannerActionsAvailable()}
            onClick={() => {
              setSelected(r.id);
              setOpen(true);
            }}
          >
            Edit {r.title}
          </button>
        ))}
      {config.profile === 'phone' ? (
        <MTransportFormSheet
          planner={p}
          onOpenExpense={() => {
            throw new Error('Expense editor must stay separate');
          }}
        />
      ) : (
        <TransportModal
          isOpen={open}
          onClose={close}
          onSave={rawSave}
          reservation={editing}
          days={useTripStore.getState().days}
          selectedDayId={null}
        />
      )}
    </main>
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
  transportNative: {
    ready: true,
    boot,
    appendDay,
    forceOpen: (id?: string) => forceOpen?.(id),
    flush: () => mutationQueue.flush(),
    signout: async () => {
      const result = await sdk.auth.signOut({ scope: 'global' });
      if (result.error) throw result.error;
      actor = null;
      setAuthed(false);
      invalidateOfflineSession();
    },
    exported: async () => JSON.parse(await (await prepareRetainedWorkExport()).blob.text()),
    model: async () => ({
      reservations: useTripStore.getState().reservations,
      days: useTripStore.getState().days,
      rows: await offlineDb.mutationQueue.toArray(),
      documentArchive: (await transportDocumentArchiveSnapshot(captureWriteSession())).entries,
      conversionArchive: (await transportConversionArchiveSnapshot(captureWriteSession())).entries,
      failures,
      manual: transportPlannerActionsAvailable(),
      automated: automatedTransportActionsAvailable(),
      locks: !!navigator.locks,
      stays: currentPlannerReadPort()?.currentStays?.(config.trip_id),
    }),
  },
});
