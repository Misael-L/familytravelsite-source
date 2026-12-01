// Test-only composition of the explicit route harness and product recovery controls, SDK, coordinator and browser storage.
// No successful Auth/Data API response is substituted. Never deploy this entrypoint.
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../../src/api/client';
import { ToastContainer, useToast } from '../../../src/components/shared/Toast';
import { BOOKING_CREATION_ARCHIVE_KEY } from '../../../src/db/bookingCreationArchive';
import { clearAll, deleteCurrentUserDb, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import { createFamilyApplicationHandler } from '../../../src/integrations/family/applicationHandler';
import { createTransportRouteRecovery } from '../../../src/integrations/family/transportRouteRecovery';
import { transportRouteDraft } from '../../../src/integrations/family/transportRouteDraft';
import type { TransportRouteCommand } from '../../../src/integrations/family/transportRouteContract';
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
import { useSettingsStore } from '../../../src/store/settingsStore';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { mutationQueue } from '../../../src/sync/mutationQueue';
import { prepareRetainedWorkExport } from '../../../src/sync/retainedRecovery';
import { captureReadSession } from '../../../src/sync/readSession';
import '../../../src/index.css';
import '../../../src/mobile/mobile.css';

type Config = { trip_id: string; user_id: string; family_id: string; person_id: string; reservation_id: string; phone: boolean };
type Login = { email: string; password: string; factor: string; code: string };
let current: FamilySession | null = null, manager: PlannerCohortBookings, config: Config;
let nativeTrip = 0;
let canonical: Awaited<ReturnType<typeof reader.read>>;
let form: Awaited<ReturnType<PlannerCohortBookings['openTransportRoute']>>;
const sdk = getSupabaseBrowserClient();
const repo = new FamilyFrontendRepository(async () => {
  if (!current || !(await sdk.auth.getSession()).data.session) throw new Error('Real sign-in required');
  return current;
}, undefined, () => current ? { ...current, source: getSupabaseUrl() } : null);
const reader = createPlannerBookingReader(repo, () => current === null, getSupabaseUrl);
async function hydrate(trip: number | string) {
  const snapshot = await reader.read(trip); canonical = snapshot;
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
  manager?.reset(); current = null; repo.clear(); config = next;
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
  manager = new PlannerCohortBookings(repo, hydrate, () => current === null, getSupabaseUrl, { transport: true });
  await hydrate(config.trip_id);
  root.render(<TranslationProvider><MemoryRouter initialEntries={['/trips/'+nativeTrip]}><Routes>
    <Route path="/trips/:id" element={<Shell key={crypto.randomUUID()} />} />
  </Routes></MemoryRouter></TranslationProvider>);
  return { nativeTrip, authenticated: true };
}
async function recover(action: 'check' | 'retry' | 'cancel') {
  const rows = await offlineDb.mutationQueue.toArray();
  if (rows.length !== 1) throw new Error('One exact retained booking required');
  const engine = await createTransportRouteRecovery(repo, rows[0]);
  const outcome = await engine[action]();
  if (outcome.status === 'committed') await hydrate(config.trip_id);
  return outcome.status;
}
let prepared: Awaited<ReturnType<typeof createTransportRouteRecovery>>;
async function prepare() {
  const rows = await offlineDb.mutationQueue.toArray();
  if (rows.length !== 1) throw new Error('One exact retained booking required');
  prepared = await createTransportRouteRecovery(repo, rows[0]);
}
export function Shell() {
  const [route, setRoute] = useState<TransportRouteCommand['route'] | null>(null),
    [status, setStatus] = useState(''), [recoveryVisible, setRecoveryVisible] = useState(false);
  const open = async () => {
    const ids = (await repo.views()).ids;
    form = await manager.openTransportRoute({ tripId: nativeTrip, reservationId: ids.register('reservation', config.reservation_id) });
    const row = canonical.packet.bookings.find((b) => b.record.id === config.reservation_id);
    if (!row) throw new Error('Canonical route required');
    setRoute(transportRouteDraft(row)); setStatus('');
  };
  const save = async () => {
    if (!route) return;
    setStatus('working');
    try { await form.save(route); setStatus('saved'); setRoute(null); }
    catch (e) { setStatus('refused: '+(e instanceof Error ? e.message : 'Save failed')); }
  };
  const action = (name: 'check' | 'retry' | 'cancel') => {
    setStatus('working'); void recover(name).then(setStatus, (e) => setStatus('refused: '+e.message));
  };
  return <main style={{ padding: 16, maxWidth: config.phone ? 390 : 960 }}>
    <h1>Local route protocol qualification</h1>
    <p>Explicit test composition; full transport forms remain disabled.</p>
    <button onClick={() => void open().catch((e) => setStatus('refused: '+e.message))}>Edit route</button>
    {route && <section aria-label="Route harness">{route.endpoints.map((stop, index) =>
      <label key={stop.id} style={{display:'block'}}>Stop {index+1}<input aria-label={'Stop '+(index+1)} value={stop.name ?? ''}
        onChange={(e) => setRoute({ ...route, endpoints: route.endpoints.map((s, i) => i === index ? {...s, name:e.target.value} : s) })} /></label>)}
      <button onClick={() => void save()}>Save route</button>
      <button onClick={() => { form.close(); setRoute(null); }}>Close route</button></section>}
    <div>{(['check','retry','cancel'] as const).map((name) => <button key={name} onClick={() => action(name)}>{name} retained route</button>)}</div>
    <output data-testid="recovery-status">{status}</output>
    <button onClick={() => setRecoveryVisible(true)}>Resolve original route</button>
    {recoveryVisible && <BookingRecovery done={() => setRecoveryVisible(false)} />}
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
    db: offlineDb.name, bookings: canonical.packet.bookings, reservations: useTripStore.getState().reservations };
}
async function signOut() {
  manager.reset(); checked(await sdk.auth.signOut({ scope:'global' }));
  current = null; setAuthed(false); await deleteCurrentUserDb();
}
async function exported() {
  const result = await prepareRetainedWorkExport();
  return result.blob.text();
}
// A deliberately explicit fixture bridge, never an application or production API.
const fixture = { ready: true, boot, model, recover, signOut, exported,
  doubleSave: async () => { const row = canonical.packet.bookings.find((b) => b.record.id === config.reservation_id); if (!row) throw new Error("Canonical route required"); const route = transportRouteDraft(row); route.endpoints[0].name = "Double submit"; return Promise.all([form.save(route), form.save(route)]); },
  prepare, prepared: async (action: 'retry' | 'cancel') => (await prepared[action]()).status,
  flush: () => mutationQueue.flush(), cleanupCaches: () => clearAll() };
Object.assign(globalThis, { transportFixture: fixture });
