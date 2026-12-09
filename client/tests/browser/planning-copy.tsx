// Isolated rendered-browser fixture. Synthetic local Auth/session data only;
// no real GoTrue, Storage or hosted backend is contacted or qualified.
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import wire from '../../../family-backend/tests/tripPlanningCopySqlFixture.json';
import { detachOfflineDatabase, offlineDb, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../src/db/sourceDatabase';
import { TranslationProvider } from '../../src/i18n/TranslationContext';
import '../../src/index.css';
import { createAuthenticatedTripPlanningCopyWorkspace } from '../../src/integrations/family/authenticatedTripPlanningCopyWorkspace';
import { FamilyTripPlanningCopyDialog } from '../../src/integrations/family/FamilyTripPlanningCopyDialog';
import { FamilyFrontendRepository, familyReaders } from '../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import {
  checkedTripPlanningCopyEntry,
  readTripPlanningCopyJournal,
} from '../../src/integrations/family/tripPlanningCopyJournal';
import { setAuthed } from '../../src/sync/authGate';
import { setForcedOffline } from '../../src/sync/networkMode';
import { captureWriteSession } from '../../src/sync/writeSession';
activateFamilyFrontend();
const records = wire.records as any;
const s = records.original.command.scope,
  source = 'http://127.0.0.1:58071',
  destination = records.ack.destination_trip_id;
const expires = Math.floor(Date.now() / 1000) + 3600,
  encode = (v: unknown) => btoa(JSON.stringify(v)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const token = [
  encode({ alg: 'HS256', typ: 'JWT' }),
  encode({ sub: s.user_id, session_id: s.session_id, exp: expires, aal: 'aal2', role: 'authenticated' }),
  'synthetic',
].join('.');
localStorage.setItem(
  'sb-127-auth-token',
  JSON.stringify({
    access_token: token,
    refresh_token: 'synthetic',
    expires_at: expires,
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id: s.user_id,
      email: 'fixture@example.invalid',
      aud: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
    },
  })
);
const owner = {
  format: 'family.native-owner.v1' as const,
  source,
  native_user: 295303,
  user_id: s.user_id,
  person_id: s.person_id,
  family_id: s.family_id,
};
await reopenAnonymous();
const name = await sourceOwnerName(owner);
installSourcePolicy({
  select: async () => ({ name, owner, current: () => true, writable: () => true, initialize: () => true }),
  read: async () => ({ name, owner, current: () => true, writable: () => true, initialize: () => true }),
});
detachOfflineDatabase();
setAuthed(true);
await reopenForUser(owner.native_user);
const session = {
  userId: s.user_id,
  personId: s.person_id,
  familyId: s.family_id,
  user: { username: 'Fixture', email: 'fixture@example.invalid', avatar_url: null, created_at: '2026-01-01' },
};
const state = { committed: false, rejectList: false, published: 0 };
const header = (id: string) => ({
  id,
  family_id: s.family_id,
  title: id === destination ? 'Copied Iceland' : 'Iceland',
  currency: 'EUR',
  is_archived: 0,
  reminder_days: 3,
  status: 'planned' as const,
});
const repo = new FamilyFrontendRepository(
  async () => session,
  {
    ...familyReaders,
    trips: {
      ...familyReaders.trips,
      listFamilyTrips: async () => {
        if (state.rejectList) throw Error('Trip list temporarily unavailable');
        return {
          trips: [header(s.trip_id), ...(state.committed ? [header(destination)] : [])],
          archivedTrips: [],
        } as never;
      },
    },
  },
  () => ({ ...session, source })
);
await repo.session();
const native = (await repo.views()).ids.register('trip', s.trip_id);
repo.tripHeader = async (value) => header(String(value)) as never;
const probe = {
  state,
  offline: (value: boolean) => setForcedOffline(value),
  expire: () => notifyPrivateSessionEnd(),
  prepare: async () => {
    const w = await createAuthenticatedTripPlanningCopyWorkspace(
      repo,
      { source: () => source, disposed: () => false, canDispatch: () => true },
      s.trip_id
    );
    await w.prepare({ operation_id: records.original.command.operation_id, title: 'Iceland (copy)' });
  },
  snapshot: async () => ({
    queue: await offlineDb.mutationQueue.count(),
    phases: (await readTripPlanningCopyJournal(captureWriteSession())).entries.map(
      (e) => checkedTripPlanningCopyEntry(e).phase
    ),
  }),
};
Object.assign(window, { __planningCopyProbe: probe });
function App() {
  const [open, setOpen] = useState(false),
    [done, setDone] = useState(false);
  return (
    <TranslationProvider>
      <main className="p-6 text-content">
        <button type="button" onClick={() => setOpen(true)}>
          Open copy dialog
        </button>
        {done ? <p role="status">Copied trip confirmed</p> : null}
        {open ? (
          <FamilyTripPlanningCopyDialog
            tripId={native}
            tripTitle="Iceland"
            repo={repo}
            onClose={() => setOpen(false)}
            onCopied={() => {
              state.published++;
              setDone(true);
              setOpen(false);
            }}
          />
        ) : null}
      </main>
    </TranslationProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
