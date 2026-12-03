import { useShallow } from 'zustand/react/shallow';
// Local-only actual desktop/phone transport entrypoints, complete cohort and real owned Auth/REST services.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../../src/api/client';
import { ReservationModal } from '../../../src/components/Planner/ReservationModal';
import { ToastContainer, useToast } from '../../../src/components/shared/Toast';
import { offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { originalCommandDomains } from '../../../src/db/originalCommandArchive';
import { useTranslation } from '../../../src/i18n';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import '../../../src/index.css';
import { FamilyBookingReviewEntry } from '../../../src/integrations/family/FamilyBookingReview';
import { FamilyPlannerBoundary } from '../../../src/integrations/family/FamilyPlannerBoundary';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow } from '../../../src/integrations/family/bookingUnitQueue';
import { bookingUnitReviewArchiveSnapshot } from '../../../src/integrations/family/bookingUnitReviewQueue';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { getSupabaseUrl } from '../../../src/integrations/family/legacy/data/supabase/env';
import { packingDependencyHash } from '../../../src/integrations/family/packingBagDependencyContract';
import { currentPlannerBoundaryOwner } from '../../../src/integrations/family/plannerBoundaryOwner';
import { createFamilyPlannerCohort } from '../../../src/integrations/family/plannerCohort';
import { FamilyFrontendRepository, type FamilySession } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';

import '../../../src/mobile/mobile.css';
import type { TripPlanner } from '../../../src/mobile/screens/trip/MTripShell';
import MReservationSheet from '../../../src/mobile/screens/trip/sheets/MReservationSheet';
import { useAddonStore } from '../../../src/store/addonStore';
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
  booking_id: string;
  profile: 'desktop' | 'phone';
};
type Login = { email: string; password: string; factor: string; code: string };
const sdk = getSupabaseBrowserClient();
let members: { id: number; username: string; is_guest: boolean }[] = [];
let actor: FamilySession | null = null,
  cohort: ReturnType<typeof createFamilyPlannerCohort> | undefined,
  release: (() => void) | undefined,
  config: Config;
const failures: string[] = [];
let legacyCalls = 0;
const checked = <T,>(r: { data: T; error: unknown }) => {
  if (r.error) {
    const e = r.error as { code?: string; message?: string };
    throw new Error(`Actual SDK request refused (${e.code ?? 'unknown'}): ${e.message ?? 'No detail'}`);
  }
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
  useAddonStore.setState({
    addons: [{ id: 'budget', name: 'Budget', type: 'core', icon: 'Wallet', enabled: true }],
    loaded: true,
  });
  activateFamilyFrontend();
  setAuthed(true);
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
    reportError: (e) => failures.push(e instanceof Error ? e.message : 'Planner read refused'),
  });
  release = cohort.install();
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  const roster = checked(
    await sdk.rpc('get_family_complete_planner_view_v6', { p_trip_id: config.trip_id })
  ).booking_roster;
  members = roster.map((r: { person_id: string; display_name: string; is_guest: boolean }) => ({
    id: views.ids.register('person', r.person_id),
    username: r.display_name,
    is_guest: r.is_guest,
  }));
  try {
    await cohort.loadTrip(config.trip_id);
  } catch (e) {
    if (
      !(await offlineDb.mutationQueue.count()) &&
      !(await bookingUnitArchiveSnapshot(captureWriteSession())).entries.some((entry) => entry.state === 'pending') &&
      !(await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries.some(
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

export function NativePlanner() {
  const state = useTripStore(
      useShallow((s) => ({
        trip: s.trip,
        days: s.days,
        places: s.places,
        assignments: s.assignments,
        reservations: s.reservations,
      }))
    ),
    { t } = useTranslation(),
    toast = useToast();
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<number | null>(null);
  const editing = selected === null ? null : (state.reservations.find((r) => r.id === selected) ?? null);
  const close = () => {
    setOpen(false);
    setSelected(null);
  };
  const rawSave = async () => {
    legacyCalls++;
    failures.push('Legacy raw booking save called');
    throw new Error('Legacy raw save forbidden');
  };
  const p = {
    t,
    toast,
    tripId: state.trip?.id ?? 0,
    days: state.days,
    places: state.places,
    assignments: state.assignments,
    tripAccommodations: [],
    tripMembers: members,
    selectedDayId: null,
    reservationModalDayId: null,
    showReservationModal: open,
    setShowReservationModal: (v: boolean) => (v ? setOpen(true) : close()),
    editingReservation: editing,
    setEditingReservation: () => setSelected(null),
    reservationPrefill: null,
    bookingForAssignmentId: null,
    setBookingForAssignmentId: () => {},
    setReservationModalDayId: () => {},
    importReviewActive: false,
    handleSaveReservation: rawSave,
    canUploadFiles: true,
    tripActions: { addFile: rawSave },
  } as unknown as TripPlanner;
  return (
    <main className="p-4">
      <h1>Complete booking candidate qualification</h1>
      <button
        onClick={() => {
          setSelected(null);
          setOpen(true);
        }}
      >
        New booking
      </button>
      {state.reservations.map((r) => (
        <button
          key={r.id}
          onClick={() => {
            setSelected(r.id);
            setOpen(true);
          }}
        >
          Edit {r.title}
        </button>
      ))}
      <FamilyBookingReviewEntry />
      {config.profile === 'phone' ? (
        <MReservationSheet
          planner={p}
          onOpenExpense={() => {
            void rawSave();
          }}
        />
      ) : (
        <ReservationModal
          isOpen={open}
          onClose={close}
          onSave={rawSave}
          reservation={editing}
          days={state.days}
          places={state.places}
          assignments={state.assignments}
          selectedDayId={null}
          files={[]}
          accommodations={[]}
          tripMembers={members}
          onFileUpload={rawSave}
          onOpenExpense={() => {
            void rawSave();
          }}
          onFileDelete={rawSave}
        />
      )}
      <ToastContainer />
    </main>
  );
}
async function facts() {
  return checked(await sdk.rpc('get_family_complete_planner_view_v6', { p_trip_id: config.trip_id }));
}
async function assignDates(start: string) {
  const calendar = checked(await sdk.rpc('get_family_trip_calendar_v1', { p_trip_id: config.trip_id }));
  return checked(
    await sdk.rpc('revise_family_trip_calendar_v2', {
      p_trip_id: config.trip_id,
      p_operation_id: crypto.randomUUID(),
      p_observation: calendar.observation,
      p_change: { action: 'assign_dates', start_date: start },
    })
  );
}
async function appendDay() {
  return cohort.calendar.append(config.trip_id);
}

Object.assign(globalThis, {
  completeBooking: {
    ready: true,
    boot,
    facts,
    appendDay,
    assignDates,
    refresh: () => cohort.loadTrip(config.trip_id),
    flush: () => mutationQueue.flush(),
    exported: async () => JSON.parse(await (await prepareRetainedWorkExport()).blob.text()),
    snapshot: async () => {
      const owner = captureWriteSession();
      return {
        reservations: useTripStore.getState().reservations,
        places: useTripStore.getState().places,
        members: members,
        days: useTripStore.getState().days,
        assignments: useTripStore.getState().assignments,
        rows: await owner.db.mutationQueue.toArray(),
        meta: await owner.db.syncMeta.get(-4),
        journal: (await bookingUnitArchiveSnapshot(owner)).entries,
        reviewJournal: (await bookingUnitReviewArchiveSnapshot(owner)).entries,
        nativeTrip: useTripStore.getState().trip?.id,
        failures,
        legacyCalls,
        locks: !!navigator.locks,
        db: owner.db.name,
      };
    },
    // Execute an exact retained earlier v1 row only to establish mixed-client acceptance.
    // V1 grammar and original bytes are checked; this bridge has no alternate writer.
    seedPrior: async (row: unknown, proof: unknown) => {
      const typed = row as Parameters<typeof parseBookingUnitRow>[0];
      if (
        ![7, 9, 11, 13].includes(typed.schemaVersion) ||
        parseBookingUnitRow(typed).format !== `family.booking-unit-intent.v${(typed.schemaVersion - 5) / 2}`
      )
        throw new Error('Exact historical original required');
      const { originalCommandMetadata } = await import('../../../src/db/originalCommandArchive');
      const owner = captureWriteSession(),
        meta = await owner.db.syncMeta.get(-4);
      const domains = originalCommandDomains(meta);
      if (!domains) throw new Error('Existing originals cannot be changed');
      await owner.db.syncMeta.put(
        originalCommandMetadata(meta, 'booking_units', [
          ...domains.booking_units,
          { id: typed.id, row: typed, row_sha256: await packingDependencyHash(typed, true), state: 'cancelled', proof },
        ])
      );
      return (await bookingUnitArchiveSnapshot(owner)).entries.find((e) => e.id === typed.id);
    },
  },
});
