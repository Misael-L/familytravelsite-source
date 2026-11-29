// Test-only composition of the actual native forms, SDK, coordinator and browser storage.
// No successful Auth/Data API response is substituted. Never deploy this entrypoint.
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../../src/api/client';
import { ReservationModal } from '../../../src/components/Planner/ReservationModal';
import { ToastContainer, useToast } from '../../../src/components/shared/Toast';
import { BOOKING_CREATION_ARCHIVE_KEY } from '../../../src/db/bookingCreationArchive';
import { clearAll, deleteCurrentUserDb, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { TranslationProvider, useTranslation } from '../../../src/i18n/TranslationContext';
import { createFamilyApplicationHandler } from '../../../src/integrations/family/applicationHandler';
import { createBookingCreationRecovery } from '../../../src/integrations/family/bookingCreationRecovery';
import { FamilyPlannerTaskRecovery } from '../../../src/integrations/family/FamilyPlannerTaskRecovery';
import { createPlannerCommandRecovery } from '../../../src/integrations/family/plannerCommandRecovery';
import { guardedPlannerRead } from '../../../src/integrations/family/plannerReadGuard';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { getSupabaseUrl } from '../../../src/integrations/family/legacy/data/supabase/env';
import { createPlannerBookingReader } from '../../../src/integrations/family/plannerBookings';
import { PlannerCohortBookings } from '../../../src/integrations/family/plannerCohortBookings';
import { FamilyFrontendRepository, type FamilySession } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import type { TripPlanner } from '../../../src/mobile/screens/trip/MTripShell';
import MReservationSheet from '../../../src/mobile/screens/trip/sheets/MReservationSheet';
import { installPlannerBookingPort } from '../../../src/repo/plannerBookingPort';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { mutationQueue } from '../../../src/sync/mutationQueue';
import { prepareRetainedWorkExport } from '../../../src/sync/retainedRecovery';
import { captureReadSession } from '../../../src/sync/readSession';
import '../../../src/index.css';
import '../../../src/mobile/mobile.css';

type Config = { trip_id: string; user_id: string; family_id: string; person_id: string; phone: boolean };
type Login = { email: string; password: string; factor: string; code: string };
let current: FamilySession | null = null, manager: PlannerCohortBookings, config: Config, releasePort = () => {};
let nativeTrip = 0, closed = 0, legacyCalls = 0;
const sdk = getSupabaseBrowserClient();
const repo = new FamilyFrontendRepository(async () => {
  if (!current || !(await sdk.auth.getSession()).data.session) throw new Error('Real sign-in required');
  return current;
}, undefined, () => current ? { ...current, source: getSupabaseUrl() } : null);
const reader = createPlannerBookingReader(repo, () => current === null, getSupabaseUrl);
const legacy = () => { legacyCalls++; throw new Error('Unexpected stock booking fallback'); };
async function hydrate(trip: number | string) {
  const snapshot = await reader.read(trip);
  useTripStore.setState({ reservations: snapshot.reservations });
}
function checked<T>(value: { data?: T; error: unknown }): T {
  if (value.error) throw new Error('Real SDK request failed');
  return value.data;
}
const host = document.getElementById('root');
if (!host) throw new Error('Fixture host required');
const root = createRoot(host);
async function boot(next: Config, login?: Login) {
  manager?.reset(); releasePort(); current = null; repo.clear(); config = next;
  if (login) {
    checked(await sdk.auth.signInWithPassword({ email: login.email, password: login.password }));
    const challenge = checked(await sdk.auth.mfa.challenge({ factorId: login.factor }));
    checked(await sdk.auth.mfa.verify({ factorId: login.factor, challengeId: challenge.id, code: login.code }));
  }
  const { user } = checked(await sdk.auth.getUser());
  if (!user || user.id !== config.user_id) throw new Error('Wrong real Auth actor');
  const b = checked(await sdk.rpc('get_my_auth_bootstrap'));
  if (b.gate !== 'ok' || b.user_id !== user.id || b.family_id !== config.family_id || b.person_id !== config.person_id)
    throw new Error('Unexpected real Family bootstrap: '+b.gate);
  current = { userId: user.id, personId: b.person_id, familyId: b.family_id,
    user: { username: 'Browser fixture', email: user.email, avatar_url: null, created_at: user.created_at } };
  activateFamilyFrontend(); setAuthed(true);
  const views = await repo.views();
  nativeTrip = views.ids.register('trip', config.trip_id);
  await reopenForUser(views.ids.register('auth', current.userId));
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, language: 'en' } });
  const header = await repo.tripHeader(config.trip_id);
  useTripStore.setState({ trip: { ...views.trip(header), user_id: views.ids.register('auth', user.id) }, days: [], places: [], assignments: {}, reservations: [], files: [], budgetItems: [] });
  api.defaults.adapter = createFamilyAxiosAdapter(createFamilyApplicationHandler(repo));
  manager = new PlannerCohortBookings(repo, hydrate, () => current === null, getSupabaseUrl, true);
  releasePort = installPlannerBookingPort({ open: (r) => manager.open(r) });
  await hydrate(config.trip_id);
  root.render(<TranslationProvider><MemoryRouter initialEntries={['/trips/'+nativeTrip]}><Routes>
    <Route path="/trips/:id" element={<Shell key={crypto.randomUUID()} />} />
  </Routes></MemoryRouter></TranslationProvider>);
  return { nativeTrip, authenticated: true };
}
async function recover(action: 'check' | 'retry' | 'cancel') {
  const rows = await offlineDb.mutationQueue.toArray();
  if (rows.length !== 1) throw new Error('One exact retained booking required');
  const engine = await createBookingCreationRecovery(repo, rows[0]);
  const outcome = await engine[action]();
  if (outcome.status === 'committed') await hydrate(config.trip_id);
  return outcome.status;
}
let prepared: Awaited<ReturnType<typeof createBookingCreationRecovery>>;
async function prepare() {
  const rows = await offlineDb.mutationQueue.toArray();
  if (rows.length !== 1) throw new Error('One exact retained booking required');
  prepared = await createBookingCreationRecovery(repo, rows[0]);
}
export function Shell() {
  const [visible, setVisible] = useState(false), [status, setStatus] = useState(''), [recoveryVisible, setRecoveryVisible] = useState(false),
    bookings = useTripStore((s) => s.reservations), { t } = useTranslation(), toast = useToast();
  const close = () => { closed++; setVisible(false); };
  const action = (name: 'check' | 'retry' | 'cancel') => {
    setStatus('working'); void recover(name).then(setStatus, (e) => setStatus('refused: '+e.message));
  };
  const planner = { t, toast, tripId: nativeTrip, days: [], places: [], tripAccommodations: [], tripMembers: [],
    selectedDayId: null, showReservationModal: visible, setShowReservationModal: (v: boolean) => { if (!v) close(); else setVisible(v); },
    editingReservation: null, setEditingReservation: () => {}, reservationPrefill: null, bookingForAssignmentId: null,
    setBookingForAssignmentId: () => {}, assignments: {}, handleSaveReservation: legacy, canUploadFiles: false,
    setReservationModalDayId: () => {}, reservationModalDayId: null, tripActions: { addFile: legacy } } as unknown as TripPlanner;
  return <main style={{padding:16}}>
    <h1>Local booking qualification</h1><button onClick={() => setVisible(true)}>New booking</button>
    <div>{bookings.map((b) => <p key={b.id} data-testid="saved-booking">{b.title}</p>)}</div>
    <div>{(['check','retry','cancel'] as const).map((name) => <button key={name} onClick={() => action(name)}>{name} retained booking</button>)}</div>
    <output data-testid="recovery-status">{status}</output>
    <button onClick={() => setRecoveryVisible(true)}>Resolve original booking</button>
    {recoveryVisible && <BookingRecovery done={() => setRecoveryVisible(false)} />}
    {config.phone ? <MReservationSheet planner={planner} onOpenExpense={legacy} /> :
      <ReservationModal isOpen={visible} onClose={close} onSave={legacy} reservation={null}
        days={[]} places={[]} assignments={{}} selectedDayId={null} files={[]} accommodations={[]} onFileDelete={legacy} />}
    <ToastContainer />
  </main>;
}
function BookingRecovery({ done }: { done: () => void }) {
  const scope = useMemo(() => {
    const abort = new AbortController();
    const currentView = () => !abort.signal.aborted && current !== null;
    return { current: currentView, dispose: () => abort.abort(),
      recovery: createPlannerCommandRecovery(repo, config.trip_id, { source: getSupabaseUrl, current: currentView }) };
  }, []);
  useEffect(() => scope.dispose, [scope]);
  const problem = { current: scope.current, retry: async () => {
    await guardedPlannerRead(captureReadSession(), { uuid: config.trip_id, native: nativeTrip },
      () => new Error('Original work still blocks this Trip read'), () => hydrate(config.trip_id));
    if (scope.current()) done();
  } };
  return <FamilyPlannerTaskRecovery recovery={scope.recovery} problem={problem} />;
}
async function model() {
  return { rows: await offlineDb.mutationQueue.toArray(), journal: await offlineDb.syncMeta.get(BOOKING_CREATION_ARCHIVE_KEY),
    closed, legacyCalls, db: offlineDb.name, bookings: useTripStore.getState().reservations };
}
async function signOut() {
  manager.reset(); releasePort(); checked(await sdk.auth.signOut({ scope:'global' }));
  current = null; setAuthed(false); await deleteCurrentUserDb();
}
async function exported() {
  const result = await prepareRetainedWorkExport();
  return result.blob.text();
}
// A deliberately explicit fixture bridge, never an application or production API.
const fixture = { ready: true, boot, model, recover, signOut, exported,
  prepare, prepared: async (action: 'retry' | 'cancel') => (await prepared[action]()).status,
  flush: () => mutationQueue.flush(), cleanupCaches: () => clearAll() };
Object.assign(globalThis, { bookingFixture: fixture });
