import {activateFamilyFrontend} from './runtime';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import wire from '../../../tests/helpers/fixtures/governanceOriginalRecovery.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { clearAll, invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import {
  governanceOriginalCommand,
  governanceOriginalIntent,
  type GovernanceOriginalIntent,
} from './governanceOriginalContract';
import { governanceOriginalIdentity, governanceOriginalUrl } from './governanceOriginalDispatch';
import { createGovernanceOriginalHandler } from './governanceOriginalHandler';
import { GovernanceOriginalPort } from './governanceOriginalPort';
import {
  governanceOriginalArchiveSnapshot,
  parseGovernanceOriginalRow,
  retainGovernanceOriginal,
  saveGovernanceOriginalDecision,
} from './governanceOriginalQueue';
import { createGovernanceOriginalRecovery } from './governanceOriginalRecovery';
import { createPlannerGovernanceOriginalRecovery } from './plannerGovernanceOriginalRecovery';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => auth(),
}));
let actor: FamilySession,
  sid: string,
  source: string,
  repo: FamilyFrontendRepository,
  native: number,
  disposed: boolean,
  loseSave: boolean,
  loseCancel: boolean,
  saves: number,
  cancels: number,
  base: GovernanceOriginalIntent['command'];
const auth = async () => ({ user_id: actor.userId, session_id: sid }),
  rpc = vi.fn(),
  prior = api.defaults.adapter,
  ledger = new Map<string, { body: string; status: 'committed' | 'cancelled'; ack: unknown }>();
const journal = () => governanceOriginalArchiveSnapshot(captureWriteSession());
const p = () =>
  governanceOriginalIntent.parse({
    format: 'family.plan-governance-intent.v2',
    source_url: source,
    command: { ...structuredClone(base), operation_id: crypto.randomUUID() },
  });
function ack(original: GovernanceOriginalIntent) {
  const c = original.command;
  return {
    version: 1,
    trip_id: c.scope.trip_id,
    operation_id: c.operation_id,
    action: c.action,
    target_id: c.target_id,
    result: { request_id: crypto.randomUUID() },
  };
}
function context() {
  const { session_id: _sid, ...scope } = base.scope;
  return {
    format: 'family.plan-governance-context.v2',
    scope: { ...base.scope, session_id: sid },
    trip_revision: 1,
    native_controls: false,
    view: {
      version: 1,
      scope: { ...scope, version: 1 },
      permissions: {
        can_mutate: true,
        can_draft: true,
        outcomes: { 'trip.places.manage': 'direct', 'trip.schedule.manage': 'direct' },
      },
      draft: structuredClone(base.observation),
      requests: [],
    },
  };
}
function out(original: GovernanceOriginalIntent) {
  const c = original.command,
    e = ledger.get(c.operation_id);
  return {
    format: 'family.plan-governance-outcome.v2',
    current_scope: { ...c.scope, session_id: sid },
    trip_id: c.scope.trip_id,
    operation_id: c.operation_id,
    status: e?.status ?? 'unknown',
    acknowledgement: e?.status === 'committed' ? e.ack : null,
  };
}
const retain = (original = p()) => retainGovernanceOriginal(captureWriteSession(), original, native);
const engine = (row: Awaited<ReturnType<typeof retain>>) =>
  createGovernanceOriginalRecovery(repo, row, { source: () => source, disposed: () => disposed, auth });
const cold = () =>
  createPlannerGovernanceOriginalRecovery(repo, base.scope.trip_id, { source: () => source, current: () => !disposed });
beforeEach(async () => {
  cleanup();
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  source = 'https://governance.example.test';
  base = governanceOriginalCommand.parse(wire.submit_command);
  sid = base.scope.session_id;
  actor = {
    userId: base.scope.user_id,
    familyId: base.scope.family_id,
    personId: base.scope.person_id,
    user: {
      username: 'Synthetic planner',
      email: 'fixture@example.invalid',
      avatar_url: null,
      created_at: '2026-12-04T00:00:00Z',
    },
  };
  disposed = loseSave = loseCancel = false;
  saves = cancels = 0;
  ledger.clear();
  rpc.mockReset();
  repo = new FamilyFrontendRepository(async () => actor);
  native = (await repo.views()).ids.register('trip', base.scope.trip_id);
  useTripStore.setState({ trip: buildTrip({ id: native }) });
  repo.setLayer(base.scope.trip_id, 'myDraft');
  rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === 'get_family_plan_governance_context_v2') return context();
    const command = governanceOriginalIntent.parse({
        format: 'family.plan-governance-intent.v2',
        source_url: source,
        command: args.p_command,
      }),
      c = command.command,
      e = ledger.get(c.operation_id);
    if (e && e.body !== governanceOriginalIdentity(c)) throw new Error('Changed original');
    if (name === 'execute_family_plan_governance_v2') {
      if (e?.status === 'cancelled') throw new Error('Cancelled');
      if (!e) {
        saves++;
        ledger.set(c.operation_id, { body: governanceOriginalIdentity(c), status: 'committed', ack: ack(command) });
      }
      if (loseSave) {
        loseSave = false;
        throw new Error('Lost save reply');
      }
      return ledger.get(c.operation_id)?.ack;
    }
    if (name === 'get_family_plan_governance_outcome_v2') {
      if (args.p_cancel && !e) {
        cancels++;
        ledger.set(c.operation_id, { body: governanceOriginalIdentity(c), status: 'cancelled', ack: null });
      }
      if (args.p_cancel && loseCancel) {
        loseCancel = false;
        throw new Error('Lost cancellation reply');
      }
      return out(command);
    }
    throw new Error('Unexpected legacy RPC ' + name);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createGovernanceOriginalHandler(repo, { qualified: true, source: () => source, rpc, auth })
  );
});
afterEach(() => {
  api.defaults.adapter = prior;
  cleanup();
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});
it('retains exact stamped original before dispatch and archives confirmed proof once', async () => {
  const original = p(),
    row = await retain(original);
  expect(row.schemaVersion).toBe(23);
  expect(isSupportedMutationFormat(row)).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
  expect((await (await engine(row)).retry()).status).toBe('committed');
  expect(saves).toBe(1);
  const j = await journal();
  expect(j.rows).toEqual([]);
  expect(j.entries[0].row).toEqual(row);
  expect(j.entries[0].state).toBe('committed');
  expect((await (await engine(row)).retry()).status).toBe('committed');
  expect(saves).toBe(1);
  expect((await journal()).entries).toHaveLength(1);
});
it('lost reply and new engine recover the original without another submission', async () => {
  const row = await retain();
  loseSave = true;
  await expect((await engine(row)).retry()).rejects.toThrow('Lost save reply');
  expect((await journal()).rows).toEqual([row]);
  expect((await (await engine(row)).check()).status).toBe('committed');
  expect(saves).toBe(1);
});
it('new sign-in can inspect committed work without changing its original sign-in', async () => {
  const row = await retain();
  loseSave = true;
  await expect((await engine(row)).retry()).rejects.toThrow();
  sid = crypto.randomUUID();
  expect((await (await engine(row)).check()).status).toBe('committed');
  expect((await journal()).entries[0].row).toEqual(row);
  expect(saves).toBe(1);
});
it('new sign-in cannot retry unknown work but can explicitly cancel it', async () => {
  const row = await retain();
  sid = crypto.randomUUID();
  await expect((await engine(row)).retry()).rejects.toThrow('earlier sign-in');
  expect(saves).toBe(0);
  expect((await (await engine(row)).cancel()).status).toBe('cancelled');
  expect((await journal()).entries[0].row).toEqual(row);
});
it('lost cancellation and archive-only cold recovery never dispatch an original', async () => {
  const row = await retain();
  loseCancel = true;
  await expect((await engine(row)).cancel()).rejects.toThrow('Lost cancellation reply');
  expect((await journal()).entries[0].state).toBe('pending');
  await offlineDb.mutationQueue.delete(row.id);
  useTripStore.setState({ trip: null });
  const task = await cold().inspect();
  expect(task?.intent).toBe('cancel-command');
  expect(await task?.retry()).toBe('cancelled');
  expect(saves).toBe(0);
  expect(cancels).toBe(1);
});
it('another selected layer can inspect the original private submission without rebinding it', async () => {
  const row = await retain();
  repo.setLayer(base.scope.trip_id, 'published');
  useTripStore.setState({ trip: null });
  const task = await cold().inspect();
  expect(task?.name).toBe('Original private draft submission');
  expect(await task?.check()).toBe('unknown');
  expect(await task?.retry()).toBe('committed');
  expect((await journal()).entries[0].row).toEqual(row);
});
it.each(['source', 'account', 'person', 'family', 'offline', 'disposed'] as const)(
  'changed %s preserves original without dispatch',
  async (kind) => {
    const row = await retain(),
      e = await engine(row);
    if (kind === 'source') source = 'https://another.example.test';
    if (kind === 'account') actor = { ...actor, userId: crypto.randomUUID() };
    if (kind === 'person') actor = { ...actor, personId: crypto.randomUUID() };
    if (kind === 'family') actor = { ...actor, familyId: crypto.randomUUID() };
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'disposed') disposed = true;
    if (['account', 'person', 'family'].includes(kind)) repo.acceptSession(actor);
    await expect(e.retry()).rejects.toThrow();
    expect(saves).toBe(0);
    expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
  }
);
it('changed row and unsupported legacy v1 stay retained', async () => {
  const row = await retain();
  await offlineDb.mutationQueue.update(row.id, { attempts: 9 });
  await expect((await engine(row)).retry()).rejects.toThrow('changed');
  expect(saves).toBe(0);
  const legacy = {
    ...row,
    schemaVersion: 2,
    url: `/trips/${base.scope.trip_id}/family/governance/commands`,
    body: { ...wire.submit_command, version: 1 },
  };
  await offlineDb.mutationQueue.put(legacy);
  expect(() => parseGovernanceOriginalRow(legacy)).toThrow();
  expect(await cold().inspect()).toBeNull();
  expect(await offlineDb.mutationQueue.get(row.id)).toEqual(legacy);
});
it('a persisted cancellation survives clearAll and refuses changed decision', async () => {
  const row = await retain(),
    owner = captureWriteSession();
  await saveGovernanceOriginalDecision(owner, await journal(), row, null);
  const before = (await journal()).meta;
  await expect(clearAll()).rejects.toThrow('retained');
  expect((await journal()).meta).toEqual(before);
  expect((await journal()).entries[0].row).toEqual(row);
  const changed = { ...row, body: { ...(row.body as object), unexpected: true } };
  await expect(saveGovernanceOriginalDecision(owner, await journal(), changed, null)).rejects.toThrow();
});
it('terminal governance records coexist losslessly with another archive domain', async () => {
  const row = await retain();
  await (await engine(row)).cancel();
  const before = (await journal()).entries;
  const j = await journal();
  await offlineDb.syncMeta.put(originalCommandMetadata(j.meta, 'transport_route', []));
  expect((await journal()).entries).toEqual(before);
  expect(originalCommandDomains((await journal()).meta)?.plan_governance).toHaveLength(1);
});
it('default handler refuses the candidate before Auth or SQL', async () => {
  const call = vi.fn(),
    handler = createGovernanceOriginalHandler(repo, { auth: call, rpc: call });
  await expect(
    handler({
      method: 'POST',
      pathname: governanceOriginalUrl(base.scope.trip_id) + '/context',
      query: new URLSearchParams(),
      body: {},
    })
  ).rejects.toMatchObject({ code: 'governance_original_closed' });
  expect(call).not.toHaveBeenCalled();
});
it('native port requires server admission by default, explicit candidate binds a full confirmation', async () => {
  const options = {
      source: () => source,
      disposed: () => disposed,
      hydrate: vi.fn(async () => {}),
      changeLayer: async () => {},
    },
    port = new GovernanceOriginalPort(repo, options);
  await expect(port.read(base.scope.trip_id)).rejects.toMatchObject({ code: 'governance_native_closed' });
  const candidate = new GovernanceOriginalPort(repo, { ...options, requireAdmission: false }),
    view = await candidate.read(base.scope.trip_id);
  await candidate.execute(
    base.scope.trip_id,
    { action: 'submit', target: base.target_id, observation: base.observation, parameters: base.parameters },
    view
  );
  expect(options.hydrate).toHaveBeenCalledOnce();
  expect(saves).toBe(1);
  expect((await journal()).entries).toHaveLength(1);
});
it('a confirmation from an earlier sign-in never retains or submits a new operation', async () => {
  const port = new GovernanceOriginalPort(repo, {
      source: () => source,
      disposed: () => false,
      hydrate: async () => {},
      changeLayer: async () => {},
      requireAdmission: false,
    }),
    view = await port.read(base.scope.trip_id);
  sid = crypto.randomUUID();
  await expect(
    port.execute(
      base.scope.trip_id,
      { action: 'submit', target: base.target_id, observation: base.observation, parameters: base.parameters },
      view
    )
  ).rejects.toThrow('sign-in');
  expect(saves).toBe(0);
  expect((await journal()).rows).toHaveLength(0);
});
it('actual recovery controls inspect and recover a cold lost reply', async () => {
  const row = await retain();
  loseSave = true;
  await expect((await engine(row)).retry()).rejects.toThrow();
  useTripStore.setState({ trip: null });
  const retry = vi.fn(async () => {});
  activateFamilyFrontend();
  render(
    <FamilyPlannerTaskRecovery
      problem={{ current: () => !disposed, retry }}
      recovery={{ ...cold(), export: async () => {} }}
    />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Check original governance result' }));
  await waitFor(() => expect(retry).toHaveBeenCalledOnce());
  expect(saves).toBe(1);
  expect((await journal()).entries[0].state).toBe('committed');
});
it('retired private session cannot complete an in-flight response', async () => {
  const row = await retain(),
    e = await engine(row);
  invalidateOfflineSession();
  await expect(e.check()).rejects.toThrow();
  expect(saves).toBe(0);
});

it('separate recovery engines serialize retry and cancellation without another original', async () => {
  const row = await retain(),
    a = await engine(row),
    b = await engine(row);
  const results = await Promise.all([a.retry(), b.cancel()]);
  expect(results[0].status).toBe(results[1].status);
  expect(saves + cancels).toBe(1);
  expect((await journal()).entries).toHaveLength(1);
  expect((await journal()).entries[0].row).toEqual(row);
});
it('cancellation persistence failure prevents the outbound cancellation', async () => {
  const row = await retain(),
    owner = captureWriteSession();
  const raw = await import('../../db/offlineDb');
  vi.spyOn(raw.currentOfflineDatabase().syncMeta, 'put').mockRejectedValueOnce(new Error('Journal unavailable'));
  await expect((await engine(row)).cancel()).rejects.toThrow('Journal unavailable');
  expect(cancels).toBe(0);
  expect(await offlineDb.mutationQueue.get(row.id)).toEqual(row);
  owner.assertCurrent();
});
