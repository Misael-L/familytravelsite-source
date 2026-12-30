// Isolated shared-control qualification on genuine owned loopback Auth/REST.
// Header/list projections below intentionally exclude the complete enriched App/bootstrap path.
import { getSupabaseBrowserClient } from '@family/backend/supabase/client';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  currentOfflineDatabase,
  detachOfflineDatabase,
  offlineDb,
  reopenAnonymous,
  reopenForUser,
} from '../../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../../src/db/sourceDatabase';
import { TranslationProvider } from '../../../src/i18n/TranslationContext';
import '../../../src/index.css';
import { createAuthenticatedGuestCopyWorkspace } from '../../../src/integrations/family/authenticatedGuestCopyWorkspace';
import { FamilyRetainedTripCopyDialog } from '../../../src/integrations/family/FamilyRetainedTripCopyDialog';
import { checkedGuestCopyEntry, readGuestCopyJournal } from '../../../src/integrations/family/guestCopyJournal';
import { FamilyFrontendRepository, familyReaders } from '../../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { setAuthed } from '../../../src/sync/authGate';
import { setForcedOffline } from '../../../src/sync/networkMode';
import { captureWriteSession } from '../../../src/sync/writeSession';
type Input = {
  api: string;
  user: string;
  person: string;
  family: string;
  trip: string;
  native_user: number;
  session: { access_token: string; refresh_token: string };
};
const input = (window as unknown as { guestCopyInput: Input }).guestCopyInput;
if (input.api !== 'http://127.0.0.1:58071') throw Error('Owned loopback only');
const sdk = getSupabaseBrowserClient(),
  signedIn = await sdk.auth.setSession(input.session);
if (signedIn.error) throw signedIn.error;
const owner = {
  format: 'family.native-owner.v1' as const,
  source: input.api,
  native_user: input.native_user,
  user_id: input.user,
  person_id: input.person,
  family_id: input.family,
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
activateFamilyFrontend();
const session = {
  userId: input.user,
  personId: input.person,
  familyId: input.family,
  user: {
    username: 'Synthetic guest Copy',
    email: 'fixture@example.invalid',
    avatar_url: null,
    created_at: '2026-01-01',
  },
};
const state = { published: 0 };
const project = (row: { id: string; family_id: string; name: string; currency_code: string | null }) => ({
  id: row.id,
  family_id: row.family_id,
  title: row.name,
  currency: row.currency_code,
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
        const r = await sdk.from('trips').select('id,family_id,name,currency_code').eq('family_id', input.family);
        if (r.error) throw r.error;
        return { trips: r.data.map(project), archivedTrips: [] } as never;
      },
    },
  },
  () => ({ ...session, source: input.api })
);
await repo.session();
const native = (await repo.views()).ids.register('trip', input.trip);
repo.tripHeader = async (selector) => {
  const id = await repo.tripUuid(selector),
    r = await sdk.from('trips').select('id,family_id,name,currency_code').eq('id', id);
  if (r.error) throw r.error;
  if (r.data.length !== 1) throw Error('Current Trip unavailable');
  return project(r.data[0]) as never;
};
repo.core = async () => ({}) as never;
Object.assign(window, {
  guestCopyProbe: {
    state,
    offline: setForcedOffline,
    expire: notifyPrivateSessionEnd,
    prepare: async () => {
      const w = await createAuthenticatedGuestCopyWorkspace(
        repo,
        { source: () => input.api, disposed: () => false, canDispatch: () => true },
        input.trip
      );
      return w.prepare({ operation_id: crypto.randomUUID(), title: 'Prepared guest Copy' });
    },
    snapshot: async () => ({
      database: currentOfflineDatabase().name,
      queue: await offlineDb.mutationQueue.toArray(),
      entries: (await readGuestCopyJournal(captureWriteSession())).entries.map((e) => ({
        entry: e,
        phase: checkedGuestCopyEntry(e).phase,
      })),
    }),
  },
});
function App() {
  const [open, setOpen] = useState(false),
    [done, setDone] = useState(false);
  return (
    <TranslationProvider>
      <main className="p-6 text-content">
        <button
          onClick={() => {
            setDone(false);
            setOpen(true);
          }}
        >
          Open copy dialog
        </button>
        {done && <p role="status">Copied trip confirmed</p>}
        {open && (
          <FamilyRetainedTripCopyDialog
            tripId={native}
            tripTitle="Guest Copy source"
            repo={repo}
            onClose={() => setOpen(false)}
            onCopied={() => {
              state.published++;
              setDone(true);
              setOpen(false);
            }}
          />
        )}
      </main>
    </TranslationProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
