import { getSupabaseBrowserClient } from '@family/backend/supabase/client';
import { allowsTripLifecycleRpc, tripLifecycleRpcNames } from '../../src/integrations/family/tripLifecycleSdkBoundary';
// Isolated product-control renderer on genuine nonce-owned local services.
// The driver supplies synthetic account credentials in memory, never from a hosted source.
import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import api from '../../src/api/client';
import { detachOfflineDatabase, offlineDb, reopenAnonymous, reopenForUser } from '../../src/db/offlineDb';
import { notifyPrivateSessionEnd } from '../../src/db/privateSessionEvents';
import { installSourcePolicy, sourceOwnerName } from '../../src/db/sourceDatabase';
import { TranslationProvider } from '../../src/i18n/TranslationContext';
import '../../src/index.css';
import { createFamilyApplicationHandler } from '../../src/integrations/family/applicationHandler';
import { createAuthenticatedTripLifecycleWorkspace } from '../../src/integrations/family/authenticatedTripLifecycleWorkspace';
import { FamilyAggregateTrash } from '../../src/integrations/family/FamilyAggregateTrash';
import { FamilyTripLifecycleDialog } from '../../src/integrations/family/FamilyTripLifecycleDialog';
import { FamilyFrontendRepository, familyReaders } from '../../src/integrations/family/repository';
import { activateFamilyFrontend } from '../../src/integrations/family/runtime';
import { createFamilyAxiosAdapter } from '../../src/integrations/family/transport';
import type { TripLifecycleListResult } from '../../src/integrations/family/tripLifecycleDialogBinding';
import {
  checkedTripLifecycleEntry,
  readTripLifecycleJournal,
} from '../../src/integrations/family/tripLifecycleJournal';
import { setAuthed } from '../../src/sync/authGate';
import { setForcedOffline } from '../../src/sync/networkMode';
import { captureWriteSession } from '../../src/sync/writeSession';
type Input = {
  source: string;
  user: string;
  person: string;
  family: string;
  trip: string;
  native_user: number;
  session: Pick<Session, 'access_token' | 'refresh_token'>;
};
const input = (window as unknown as { __lifecycleInput: Input }).__lifecycleInput;
if (input.source !== 'http://127.0.0.1:58071') throw Error('Local lifecycle services required');
const originalFetch = globalThis.fetch.bind(globalThis);
let gatedCalls = 0;
globalThis.fetch = async (request, options) => {
  const url = new URL(typeof request === 'string' ? request : request instanceof URL ? request.href : request.url);
  const rpc = url.pathname.split('/').pop();
  if (url.origin === input.source && tripLifecycleRpcNames.some((name) => name === rpc)) {
    if (typeof options?.body !== 'string' || !allowsTripLifecycleRpc(rpc, JSON.parse(options.body)))
      throw Error('Lifecycle RPC arguments or admission refused');
    gatedCalls++;
  }
  return originalFetch(request, options);
};
Object.assign(window, { __lifecyclePhase: 'auth-start' });
const auth = await getSupabaseBrowserClient().auth.setSession(input.session);
if (auth.error) throw auth.error;
Object.assign(window, { __lifecyclePhase: 'auth-ready' });
const owner = {
  format: 'family.native-owner.v1' as const,
  source: input.source,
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
Object.assign(window, { __lifecyclePhase: 'database-ready' });
activateFamilyFrontend();
const session = {
  userId: input.user,
  personId: input.person,
  familyId: input.family,
  user: {
    username: 'Synthetic lifecycle QA',
    email: 'fixture@example.invalid',
    avatar_url: null,
    created_at: '2026-01-01',
  },
};
const repo = new FamilyFrontendRepository(
  async () => session,
  familyReaders,
  () => ({ ...session, source: input.source })
);
await repo.session();
Object.assign(window, { __lifecyclePhase: 'views-ready' });
const native = (await repo.views()).ids.register('trip', input.trip);
api.defaults.adapter = createFamilyAxiosAdapter(createFamilyApplicationHandler(repo));
const state = { published: 0 };
const open = () =>
  createAuthenticatedTripLifecycleWorkspace(
    repo,
    { source: () => input.source, disposed: () => false, canDispatch: () => true },
    input.trip
  );
const snapshot = async () => {
  const j = await readTripLifecycleJournal(captureWriteSession());
  return {
    phases: j.entries.map((e) => checkedTripLifecycleEntry(e).phase),
    entries: j.entries,
    queue: j.rows,
    cached: await offlineDb.trips.get(native),
    published: state.published,
    gatedCalls,
  };
};
Object.assign(window, {
  __lifecycleProbe: {
    snapshot,
    offline: setForcedOffline,
    expire: notifyPrivateSessionEnd,
    prepare: async () => {
      const w = await open();
      return w.prepare({ operation_id: crypto.randomUUID(), action: 'archive', context: await w.observe() });
    },
    pending: async () => {
      const row = {
        id: crypto.randomUUID(),
        tripId: native,
        url: '/trips/' + native,
        method: 'PUT' as const,
        body: { title: 'Kept local edit' },
        status: 'pending' as const,
        attempts: 0,
        createdAt: 1,
        lastError: null,
      };
      await offlineDb.mutationQueue.add(row);
      return row.id;
    },
    clearPending: (id: string) => offlineDb.mutationQueue.delete(id),
  },
});
function App() {
  const [action, setAction] = useState<'archive' | 'unarchive' | 'trash' | 'restore' | null>(null),
    [result, setResult] = useState<TripLifecycleListResult | null>(null),
    [error, setError] = useState('');
  const refresh = async () => {
    const [a, b] = await Promise.all([repo.listTrips(), repo.listTrips(true)]);
    setResult({ trips: a.trips, archivedTrips: b.trips });
  };
  useEffect(() => {
    void refresh().catch((e) => setError(String(e?.message ?? e)));
  }, []);
  return (
    <TranslationProvider>
      <main className="mx-auto max-w-4xl space-y-4 p-4 text-content">
        <h1>Trip lifecycle qualification</h1>
        {error && <p role="alert">{error}</p>}
        <p>
          Active: {result?.trips.filter((t) => t.id === native).length ?? 'loading'}; Archived:{' '}
          {result?.archivedTrips.filter((t) => t.id === native).length ?? 'loading'}
        </p>
        <p role="status">Confirmed controls: {state.published}</p>
        <div className="flex flex-wrap gap-2">
          {(['archive', 'unarchive', 'trash', 'restore'] as const).map((v) => (
            <button className="rounded-lg border p-3" key={v} onClick={() => setAction(v)}>
              Open {v}
            </button>
          ))}
        </div>
        <FamilyAggregateTrash
          domain="trips"
          repo={repo}
          triggerClassName="rounded-lg border p-3"
          onRestored={refresh}
        />
        {action && (
          <FamilyTripLifecycleDialog
            tripId={native}
            tripTitle="Preserved service trip"
            action={action}
            repo={repo}
            onClose={() => setAction(null)}
            onConfirmed={(value, current) => {
              if (current()) {
                state.published++;
                setResult(value);
                setAction(null);
              }
            }}
          />
        )}
      </main>
    </TranslationProvider>
  );
}
const element = document.getElementById('root');
if (!element) throw Error('Missing root');
createRoot(element).render(<App />);
