// Isolated rendered-browser fixture. Synthetic local Auth/session data only;
// no real GoTrue, Storage or hosted backend is contacted or qualified.
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import wire from '../../../family-backend/tests/expensePlanningCommandSqlFixture.json';
import { detachOfflineDatabase, offlineDb, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../src/db/sourceDatabase';
import { TranslationProvider } from '../../src/i18n/TranslationContext';
import '../../src/index.css';
import { createAuthenticatedExpensePlanningWorkspace } from '../../src/integrations/family/authenticatedExpensePlanningWorkspace';
import {
  checkedExpensePlanningEntry,
  readExpensePlanningJournal,
} from '../../src/integrations/family/expensePlanningJournal';
import { FamilyExpensePlanningEditor } from '../../src/integrations/family/FamilyExpensePlanningEditor';
import { FamilyFrontendRepository } from '../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import { setAuthed } from '../../src/sync/authGate';
import { setForcedOffline } from '../../src/sync/networkMode';
import { captureWriteSession } from '../../src/sync/writeSession';
activateFamilyFrontend();
const records = wire.records as any;
const s = records.command.scope,
  source = 'http://127.0.0.1:58071',
  expense = records.command.expense_id;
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
  native_user: 298303,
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
const state = {};
const repo = new FamilyFrontendRepository(
  async () => session,
  undefined,
  () => ({ ...session, source })
);
await repo.session();
const native = (await repo.views()).ids.register('trip', s.trip_id);
repo.tripHeader = async (value) => ({ id: String(value), family_id: s.family_id }) as never;
const probe = {
  state,
  offline: (v: boolean) => setForcedOffline(v),
  expire: () => notifyPrivateSessionEnd(),
  prepare: async () => {
    const w = await createAuthenticatedExpensePlanningWorkspace(
      repo,
      { source: () => source, disposed: () => false, canDispatch: () => true },
      s.trip_id
    );
    await w.prepare({
      operation_id: records.command.operation_id,
      expense_id: expense,
      desired: records.command.context.desired,
    });
  },
  snapshot: async () => ({
    queue: await offlineDb.mutationQueue.count(),
    phases: (await readExpensePlanningJournal(captureWriteSession())).entries.map(
      (e) => checkedExpensePlanningEntry(e).phase
    ),
  }),
};
Object.assign(window, { __planningCountsProbe: probe });
function App() {
  const [open, setOpen] = useState(false);
  return (
    <TranslationProvider>
      <main className="mx-auto max-w-4xl p-4 text-content">
        <h1 className="mb-4 text-xl font-semibold">Synthetic expense planning</h1>
        <button type="button" className="mb-4 rounded-lg border border-edge p-2" onClick={() => setOpen((v) => !v)}>
          {open ? 'Close planning' : 'Open planning'}
        </button>
        {open ? (
          <FamilyExpensePlanningEditor
            repo={repo}
            tripId={native}
            expense={records.command.context.money.state}
            cohort={probe}
            assertCurrent={() => {}}
          />
        ) : null}
      </main>
    </TranslationProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
