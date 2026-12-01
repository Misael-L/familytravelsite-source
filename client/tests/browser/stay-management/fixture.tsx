// Local protocol harness only. Real Auth, SDK, website adapter, IndexedDB and locks;
// it deliberately does not pretend to qualify the production stay forms or default App.
import { createRoot } from 'react-dom/client';
import api from '../../../src/api/client';
import { clearAll, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { createFamilyApplicationHandler } from '../../../src/integrations/family/applicationHandler';
import { getSupabaseBrowserClient } from '../../../src/integrations/family/legacy/data/supabase/client';
import { getSupabaseUrl } from '../../../src/integrations/family/legacy/data/supabase/env';
import { FamilyFrontendRepository, type FamilySession } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { stayManagementArchiveSnapshot } from '../../../src/integrations/family/stayManagementQueue';
import { createStayWebsiteSession } from '../../../src/integrations/family/stayWebsiteSession';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { mutationQueue } from '../../../src/sync/mutationQueue';
import { prepareRetainedWorkExport } from '../../../src/sync/retainedRecovery';
import { captureWriteSession } from '../../../src/sync/writeSession';
type Config = {
  trip_id: string;
  location_id: string;
  days: { id: string; day_index: number; civil_day: string | null }[];
  user_id: string;
  family_id: string;
  person_id: string;
};
type Login = { email: string; password: string; factor: string; code: string };
const sdk = getSupabaseBrowserClient();
let actor: FamilySession | null = null,
  config: Config,
  manager: Awaited<ReturnType<typeof createStayWebsiteSession>>,
  form: Awaited<ReturnType<typeof manager.openCreate>>,
  draft: Record<string, unknown>,
  current: Awaited<ReturnType<typeof manager.view>>,
  lastStay: string | undefined;
const repo = new FamilyFrontendRepository(
  async () => {
    if (!actor || !(await sdk.auth.getSession()).data.session) throw new Error('Real sign-in required');
    return actor;
  },
  undefined,
  () => (actor ? { ...actor, source: getSupabaseUrl() } : null)
);
const checked = <T,>(r: { data: T; error: unknown }) => {
  if (r.error) throw new Error('Real SDK request failed');
  return r.data;
};
const host = document.getElementById('root');
if (!host) throw new Error('Fixture host required');
const root = createRoot(host);
async function boot(next: Config, login?: Login) {
  manager?.close();
  actor = null;
  repo.clear();
  config = next;
  if (login) {
    checked(await sdk.auth.signInWithPassword({ email: login.email, password: login.password }));
    const challenge = checked(await sdk.auth.mfa.challenge({ factorId: login.factor }));
    checked(await sdk.auth.mfa.verify({ factorId: login.factor, challengeId: challenge.id, code: login.code }));
  }
  const { user } = checked(await sdk.auth.getUser()),
    b = checked(await sdk.rpc('get_my_auth_bootstrap'));
  if (
    !user ||
    user.id !== config.user_id ||
    b.gate !== 'ok' ||
    b.family_id !== config.family_id ||
    b.person_id !== config.person_id
  )
    throw new Error('Unexpected real Auth/Family bootstrap');
  actor = {
    userId: user.id,
    familyId: b.family_id,
    personId: b.person_id,
    user: { username: 'Synthetic stay browser', email: user.email, avatar_url: null, created_at: user.created_at },
  };
  activateFamilyFrontend();
  setAuthed(true);
  const views = await repo.views();
  await reopenForUser(views.ids.register('auth', user.id));
  const header = await repo.tripHeader(config.trip_id);
  useTripStore.setState({
    trip: { ...views.trip(header), user_id: views.ids.register('auth', user.id) },
    days: [],
    places: [],
    assignments: {},
    reservations: [],
  });
  api.defaults.adapter = createFamilyAxiosAdapter(createFamilyApplicationHandler(repo));
  manager = await createStayWebsiteSession(repo, config.trip_id, { qualified: true });
  current = await manager.view();
  root.render(
    <main>
      <h1>Local stay protocol</h1>
      <p>Real password/TOTP, website adapter and retained browser commands.</p>
    </main>
  );
}
async function prepare(withBooking = true) {
  form?.close();
  form = await manager.openCreate(config.location_id, withBooking);
  lastStay = crypto.randomUUID();
  draft = {
    publication: 'direct',
    stay: {
      id: lastStay,
      location_id: config.location_id,
      dates: { kind: 'trip_days', arrival: config.days[0], departure: config.days[2] },
      check_in_time: '22:00',
      check_in_window_end: '02:00',
      check_out_time: '11:00',
      check_in_window_end_day_offset: 1,
      time_zone: 'America/Mexico_City',
      notes: 'Separate stay note',
    },
    booking: withBooking
      ? {
          id: crypto.randomUUID(),
          title: 'Independent hotel facts',
          status: 'pending',
          dates: { start_date: '2028-05-01', end_date: '2028-05-02' },
          notes: 'Separate hotel note',
          confirmation_code: 'SYNTHETIC',
          url: null,
        }
      : null,
    arrival: null,
  };
  return lastStay;
}
async function submit(publication = 'direct') {
  draft.publication = publication;
  const result = await form.submit(draft);
  current = result.current;
  return result.status;
}
async function change(action: 'save' | 'trash' | 'restore', publication = 'direct') {
  const view = await manager.view(),
    row =
      view.stays.find((s) => s.calendar.stay_id === lastStay) ??
      view.trash.items.find((s) => s.state.calendar.stay_id === lastStay)?.state;
  if (!row) throw new Error('Expected selected stay');
  const selection =
    action === 'trash'
      ? { location_id: null, booking: { kind: 'retain' } }
      : { location_id: config.location_id, booking: { kind: 'set', reservation_id: null } };
  const editor = await manager.openChange(row.calendar.stay_id, selection);
  const result = await editor.submit({
    publication,
    stay_id: row.calendar.stay_id,
    action,
    payload:
      action === 'trash'
        ? { keep_stop: true }
        : {
            target: {
              id: row.calendar.stay_id,
              location_id: config.location_id,
              dates: row.calendar.dates,
              ...row.fields,
              notes: publication === 'propose' ? 'Proposed stay note' : 'Edited stay only',
            },
            booking: selection.booking,
            arrival: { policy: 'release', visit_id: crypto.randomUUID() },
          },
  });
  current = result.current;
  return result.status;
}
async function review(kind: 'review_creation' | 'review_change', accept: boolean) {
  const view = await manager.view(),
    queue = kind === 'review_creation' ? view.creation_proposals : view.change_proposals;
  const proposal = queue.find((p) => p.status === 'proposed');
  if (!proposal) throw new Error('Expected retained proposal');
  const task = await manager.openReview(kind, proposal.id),
    result = await task.submit({ accept, note: 'Family browser decision' });
  current = result.current;
  const authorOriginal = (await manager.retained()).find((r) => r.id === proposal.operation_id);
  if (authorOriginal) await (await manager.recover(authorOriginal)).check();
  return result.status;
}
async function recover(action: 'check' | 'retry' | 'cancel') {
  const rows = await manager.retained(),
    live = await offlineDb.mutationQueue.toArray(),
    row = rows.find((r) => live.some((s) => s.id === r.id)) ?? rows[rows.length - 1];
  if (!row) throw new Error('Expected original command');
  const result = await (await manager.recover(row))[action]();
  current = await manager.view();
  return result.status;
}
const model = async () => ({
  current,
  rows: await offlineDb.mutationQueue.toArray(),
  archive: (await stayManagementArchiveSnapshot(captureWriteSession())).entries,
  db: offlineDb.name,
  lastStay,
  nativeStays: await offlineDb.accommodations.toArray(),
  locks: !!navigator.locks,
});
Object.assign(globalThis, {
  stayFixture: {
    ready: true,
    boot,
    prepare,
    submit,
    change,
    review,
    recover,
    model,
    joined: () => Promise.all([submit(), submit()]),
    read: async () => {
      current = await manager.view();
      return current;
    },
    flush: () => mutationQueue.flush(),
    cleanup: () => clearAll(),
    export: async () => JSON.parse(await (await prepareRetainedWorkExport()).blob.text()),
    close: () => manager.close(),
  },
});
