import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import api from '../../../src/api/client';
import { detachOfflineDatabase, offlineDb, reopenAnonymous, reopenForUser } from '../../../src/db/offlineDb';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../../src/db/sourceDatabase';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { FamilyPlannerTaskRecovery } from '../../../src/integrations/family/FamilyPlannerTaskRecovery';
import { governanceOriginalIntent } from '../../../src/integrations/family/governanceOriginalContract';
import { createGovernanceOriginalHandler } from '../../../src/integrations/family/governanceOriginalHandler';
import {
  governanceOriginalArchiveSnapshot,
  retainGovernanceOriginal,
} from '../../../src/integrations/family/governanceOriginalQueue';
import { createGovernanceOriginalRecovery } from '../../../src/integrations/family/governanceOriginalRecovery';
import { createPlannerCommandRecovery } from '../../../src/integrations/family/plannerCommandRecovery';
import { guardedPlannerRead } from '../../../src/integrations/family/plannerReadGuard';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { createFamilyAxiosAdapter } from '../../../src/integrations/family/transport';
import '../../../src/mobile/mobile.css';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
import { captureReadSession } from '../../../src/sync/readSession';
import { captureWriteSession } from '../../../src/sync/writeSession';
import wire from '../../helpers/fixtures/governanceOriginalRecovery.json';
const source = 'http://127.0.0.1:55331',
  scope = wire.submit_command.scope,
  trip = scope.trip_id;
const active = true;
let loseSave = false,
  loseCancel = false;
const owner: SourceDatabaseOwner = {
  format: 'family.native-owner.v1',
  source,
  native_user: 161603,
  user_id: scope.user_id,
  person_id: scope.person_id,
  family_id: scope.family_id,
};
const auth = () => ({ user_id: scope.user_id, session_id: localStorage.getItem('governance-sid') ?? scope.session_id });
const host = document.getElementById('root');
if (!host) throw new Error('Fixture root missing');
const root = createRoot(host);
const repo = new FamilyFrontendRepository(async () => ({
  userId: scope.user_id,
  familyId: scope.family_id,
  personId: scope.person_id,
  user: {
    username: 'Synthetic browser planner',
    email: 'local@fixture.invalid',
    avatar_url: null,
    created_at: '2026-12-04T00:00:00Z',
  },
}));
const ledger = () =>
  JSON.parse(localStorage.getItem('governance-ledger') ?? '{}') as Record<string, { status: string; ack: unknown }>;
const count = (name: string) => Number(localStorage.getItem('governance-' + name) ?? 0);
const increment = (name: string) => localStorage.setItem('governance-' + name, String(count(name) + 1));
const rpc = async (name: string, args: Record<string, unknown>) => {
  const p = governanceOriginalIntent.parse({
      format: 'family.plan-governance-intent.v2',
      source_url: source,
      command: args.p_command,
    }),
    c = p.command,
    l = ledger();
  if (name === 'execute_family_plan_governance_v2') {
    if (l[c.operation_id]?.status === 'cancelled') throw new Error('Cancelled original');
    if (!l[c.operation_id]) {
      increment('saves');
      l[c.operation_id] = {
        status: 'committed',
        ack: {
          version: 1,
          trip_id: trip,
          operation_id: c.operation_id,
          action: c.action,
          target_id: c.target_id,
          result: { request_id: crypto.randomUUID() },
        },
      };
      localStorage.setItem('governance-ledger', JSON.stringify(l));
    }
    if (loseSave) {
      loseSave = false;
      throw new Error('Synthetic committed reply lost');
    }
    return l[c.operation_id].ack;
  }
  if (name !== 'get_family_plan_governance_outcome_v2') throw new Error('Unexpected browser RPC');
  if (args.p_cancel && !l[c.operation_id]) {
    increment('cancels');
    l[c.operation_id] = { status: 'cancelled', ack: null };
    localStorage.setItem('governance-ledger', JSON.stringify(l));
  }
  if (args.p_cancel && loseCancel) {
    loseCancel = false;
    throw new Error('Synthetic cancellation reply lost');
  }
  return {
    format: 'family.plan-governance-outcome.v2',
    current_scope: { ...c.scope, session_id: auth().session_id },
    trip_id: trip,
    operation_id: c.operation_id,
    status: l[c.operation_id]?.status ?? 'unknown',
    acknowledgement: l[c.operation_id]?.ack ?? null,
  };
};
let native: number;
async function model() {
  const j = await governanceOriginalArchiveSnapshot(captureWriteSession());
  return { rows: j.rows, entries: j.entries, saves: count('saves'), cancels: count('cancels'), sid: auth().session_id };
}
const recovery = createPlannerCommandRecovery.bind(null, repo, trip);
export function Shell() {
  const [loaded, setLoaded] = useState(false);
  const [controls] = useState(() =>
    recovery({ source: () => source, current: () => active, governanceOriginals: true })
  );
  return (
    <MemoryRouter>
      <main className="mx-auto max-w-xl p-4" style={{ paddingTop: 40 }}>
        <h1 className="mb-4 text-2xl font-bold">Retained Family decision</h1>
        {loaded ? (
          <p role="status">Current Trip loaded</p>
        ) : (
          <FamilyPlannerTaskRecovery
            recovery={controls}
            problem={{
              current: () => active,
              retry: async () => {
                await guardedPlannerRead(
                  captureReadSession(),
                  { uuid: trip, native },
                  () => new Error('Pending local work'),
                  (guard) =>
                    guard.commit(() => {
                      setLoaded(true);
                    })
                );
              },
            }}
          />
        )}
      </main>
    </MemoryRouter>
  );
}
async function render() {
  root.render(
    <TranslationProvider>
      <Shell key={crypto.randomUUID()} />
    </TranslationProvider>
  );
}
async function seed(mode: 'lost' | 'unknown' | 'cancel') {
  const p = governanceOriginalIntent.parse({
    format: 'family.plan-governance-intent.v2',
    source_url: source,
    command: {
      ...structuredClone(wire.submit_command),
      operation_id: crypto.randomUUID(),
      scope: { ...scope, session_id: auth().session_id },
    },
  });
  const row = await retainGovernanceOriginal(captureWriteSession(), p, native),
    e = await createGovernanceOriginalRecovery(repo, row, { source: () => source, auth: async () => auth() });
  if (mode === 'lost') {
    loseSave = true;
    try {
      await e.retry();
    } catch {
      /* deliberate lost reply */
    }
  }
  if (mode === 'cancel') {
    loseCancel = true;
    try {
      await e.cancel();
    } catch {
      /* deliberate lost reply */
    }
    await offlineDb.mutationQueue.delete(row.id);
  }
  await render();
  return row;
}
async function boot() {
  await reopenAnonymous();
  const select = async () => ({
    name: await sourceOwnerName(owner),
    owner,
    current: () => active,
    writable: () => active,
    initialize: () => active,
  });
  installSourcePolicy({ select, read: select });
  detachOfflineDatabase();
  setAuthed(true);
  await reopenForUser(owner.native_user);
  native = (await repo.views()).ids.register('trip', trip);
  useTripStore.setState({ trip: null });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createGovernanceOriginalHandler(repo, { qualified: true, source: () => source, auth: async () => auth(), rpc })
  );
  const test = {
    ready: true,
    auth,
    model,
    seed,
    newSignIn: () => localStorage.setItem('governance-sid', crypto.randomUUID()),
  };
  (window as unknown as { governanceBrowser: typeof test }).governanceBrowser = test;
  if ((await model()).rows.length || (await model()).entries.some((e) => e.state === 'pending')) await render();
}
void boot();
