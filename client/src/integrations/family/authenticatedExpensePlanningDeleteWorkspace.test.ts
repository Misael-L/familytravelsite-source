import { parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  prepareExpensePlanningDeleteReviewOriginal,
  type ExpensePlanningDeleteOutcome,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { prepareExpensePlanningDeleteOriginal } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningDeleteCommandSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { planningRemovalSnapshot } from '../../../tests/helpers/planningRemoval';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpensePlanningDeleteWorkspace as createWorkspace } from './authenticatedExpensePlanningDeleteWorkspace';
import { checkedExpensePlanningDeleteEntry, readExpensePlanningDeleteJournal } from './expensePlanningDeleteJournal';
import type { ExpensePlanningDeleteAnyOriginal } from './expensePlanningDeleteOriginal';
import { createPlannerPlanningRemovalFacade } from './plannerPlanningRemovalFacade';
import { createPlannerPlanningRemovalRecovery } from './plannerPlanningRemovalRecovery';
const transport = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => transport.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => transport.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => transport.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => transport.native }));
const r = wire.records,
  SOURCE = 'http://127.0.0.1:58071',
  id = (n: number) => 'fc301400-0000-4000-8000-' + n.toString(16).padStart(12, '0');
type Kind = 'direct' | 'propose' | 'approve' | 'reject' | 'withdraw';
let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined,
  p: ExpensePlanningDeleteAnyOriginal,
  scope: ExpenseScope,
  native: number,
  disposed: boolean,
  enabled: boolean,
  terminal: ExpensePlanningDeleteOutcome['status'],
  kind: Kind;
const publish = vi.fn(() => {}),
  complete = vi.fn(() => {}),
  discard = vi.fn(async () => {}),
  beforeRetain = vi.fn(async () => {});
const prepareCurrent = vi.fn<
  NonNullable<
    import('./expensePlanningDeleteWorkspaceOwner').ExpensePlanningDeleteWorkspaceEnvironment['prepareCurrent']
  >
>(async () => ({ publish, complete, discard }));
function proposal() {
  return structuredClone(
    kind === 'reject' ? r.reject_proposal : kind === 'withdraw' ? r.withdraw_proposal : r.proposal_detail
  );
}
function original(k: Kind): ExpensePlanningDeleteAnyOriginal {
  if (k === 'direct' || k === 'propose')
    return prepareExpensePlanningDeleteOriginal({
      source_url: SOURCE,
      operation_id: k === 'direct' ? r.planned_original.operation_id : r.proposal_original.operation_id,
      publication: k === 'direct' ? 'direct' : 'propose',
      context: (k === 'direct' ? r.planned_original : r.proposal_original).context as Parameters<
        typeof prepareExpensePlanningDeleteOriginal
      >[0]['context'],
    });
  const raw = k === 'approve' ? r.approve_original : k === 'reject' ? r.reject_original : r.withdraw_original;
  return prepareExpensePlanningDeleteReviewOriginal({
    source_url: SOURCE,
    operation_id: raw.operation_id,
    decision: k,
    note: raw.note,
    proposal: proposal() as Parameters<typeof prepareExpensePlanningDeleteReviewOriginal>[0]['proposal'],
  });
}
function ack() {
  return structuredClone(
    kind === 'direct'
      ? r.direct_ack
      : kind === 'propose'
        ? r.proposal_ack
        : kind === 'approve'
          ? r.approve_ack
          : kind === 'reject'
            ? r.reject_ack
            : r.withdraw_ack
  );
}
function response(): ExpensePlanningDeleteOutcome {
  const a = ack();
  return {
    format: 'family.expense-fx-delete-outcome.v2',
    current_scope: { ...scope },
    operation_id: p.command.operation_id,
    expense_id: a.expense_id,
    status: terminal,
    acknowledgement: ['committed', 'proposed'].includes(terminal)
      ? (a as ExpensePlanningDeleteOutcome['acknowledgement'])
      : null,
  };
}
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const entry = async () => {
  const rows = (await readExpensePlanningDeleteJournal(captureWriteSession())).entries;
  const row = rows.find((e) => e.id === p.command.operation_id);
  if (!row) throw Error('Entry required');
  return row;
};
const phase = async () => checkedExpensePlanningDeleteEntry(await entry()).phase;
function repo() {
  if (!fixture) throw Error('Fixture required');
  return fixture.repo;
}
const env = () => ({
  source: () => transport.source,
  disposed: () => disposed,
  canDispatch: () => enabled,
  beforeRetain,
  prepareCurrent,
});
const open = () => createWorkspace(repo(), env(), p.command.scope.trip_id);
async function cold() {
  currentOfflineDatabase().close();
  detachOfflineDatabase();
  await reopenForUser(301400);
  return open();
}
const saves = () =>
  transport.rpc.mock.calls.filter(([n]) =>
    ['save_family_expense_fx_delete_v2', 'review_family_expense_fx_delete_v2'].includes(n)
  );
async function setup(k: Kind = 'direct') {
  kind = k;
  p = original(k);
  scope = parseExpenseScope(p.command.scope);
  disposed = false;
  enabled = true;
  terminal = 'unknown';
  transport.source = SOURCE;
  transport.native = false;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: SOURCE,
    native_user: 301400,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
  });
  native = (await fixture.repo.views()).ids.register('trip', scope.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
  vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(
    async (id) => ({ id: String(id), family_id: scope.family_id }) as never
  );
  transport.auth.mockReset().mockImplementation(async () => ({ user_id: scope.user_id, session_id: scope.session_id }));
  transport.client = { rpc: transport.rpc };
  transport.rpc.mockReset().mockImplementation(async (name: string) => {
    let data: unknown;
    if (name === 'get_family_expense_fx_delete_context_v2')
      data = p.format === 'family.expense-fx-delete-intent.v2' ? p.command.context : r.planned_original.context;
    else if (name === 'get_family_expense_fx_delete_proposal_v2') data = { ...proposal(), current_scope: { ...scope } };
    else if (name === 'get_family_expense_fx_delete_proposals_v2')
      data = {
        format: 'family.expense-fx-delete-proposals.v2',
        current_scope: { ...scope },
        proposals: [{ ...proposal(), current_scope: { ...scope } }],
      };
    else if (['save_family_expense_fx_delete_v2', 'review_family_expense_fx_delete_v2'].includes(name)) {
      expect(await phase()).toBe('attempted');
      terminal = kind === 'propose' ? 'proposed' : 'committed';
      data = ack();
    } else if (name === 'get_family_expense_fx_delete_outcome_v2') data = response();
    else if (name === 'get_family_expense_snapshot_v3') data = planningRemovalSnapshot(p, response(), scope);
    else throw Error('Unexpected route ' + name);
    return { data: structuredClone(data), error: null };
  });
  return open();
}
async function prepare(work: Awaited<ReturnType<typeof open>>) {
  if (p.format === 'family.expense-fx-delete-intent.v2') {
    const c = await work.observe(p.command.expense_id);
    return work.prepareRemoval(c, { operation_id: p.command.operation_id, publication: p.command.publication });
  }
  const a = await work.proposal(p.command.proposal_id);
  return work.prepareReview(a, {
    operation_id: p.command.operation_id,
    decision: p.command.decision,
    note: p.command.note,
  });
}
beforeEach(() => {
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const mock of [publish, complete, discard, beforeRetain, prepareCurrent]) mock.mockClear();
  vi.stubEnv('VITE_SUPABASE_URL', SOURCE);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  for (const n of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION', 'local-journal-v2');
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (fixture) await fixture.close();
  fixture = undefined;
  useTripStore.setState({ trip: null });
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('opening performs no context, proposal, command, snapshot or outcome call', async () => {
  const w = await setup();
  expect(await w.entries()).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
});
for (const k of ['direct', 'propose', 'approve', 'reject', 'withdraw'] as Kind[]) {
  it(k + ' retains the observed exact v2 original before any send', async () => {
    const w = await setup(k),
      e = await prepare(w);
    expect(e.row.body).toEqual(p);
    expect(await phase()).toBe('prepared');
    expect(saves()).toHaveLength(0);
    expect(beforeRetain).toHaveBeenCalledOnce();
  });
  it(k + ' recovers a lost committed reply across cold reopening without resending', async () => {
    let w = await setup(k);
    const e = await prepare(w),
      call = transport.rpc.getMockImplementation();
    if (!call) throw Error('Transport required');
    transport.rpc.mockImplementation(async (name: string, ...args: unknown[]) => {
      const result = await call(name, ...args);
      if (name === 'save_family_expense_fx_delete_v2' || name === 'review_family_expense_fx_delete_v2')
        throw Error('Lost reply');
      return result;
    });
    await expect(w.submit(e)).rejects.toThrow();
    expect(await phase()).toBe('attempted');
    w = await cold();
    const done = await w.inspect(await entry());
    expect(done.state).toBe(k === 'propose' ? 'proposed' : 'committed');
    await expect(w.submit(done)).rejects.toThrow();
    expect(saves()).toHaveLength(1);
    expect(publish).not.toHaveBeenCalled();
  });
  it(k + ' publishes only through an explicit fresh complete-current barrier', async () => {
    const w = await setup(k),
      done = await w.submit(await prepare(w));
    expect(publish).not.toHaveBeenCalled();
    const confirmed = await w.confirm(done);
    expect(confirmed.entry).toEqual(done);
    expect(prepareCurrent).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    expect(discard).not.toHaveBeenCalled();
  });
}
it('rejects cloned or foreign observations before Auth or persistence', async () => {
  const w = await setup(),
    context = await w.observe(r.planned_original.expense_id);
  transport.auth.mockClear();
  const before = await snapshot();
  await expect(async () =>
    w.prepareRemoval(structuredClone(context), { operation_id: id(9), publication: 'direct' })
  ).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(transport.auth).not.toHaveBeenCalled();
});
it('rejects changed planning context instead of adopting it while preparing', async () => {
  const w = await setup(),
    context = await w.observe(r.planned_original.expense_id);
  transport.rpc.mockResolvedValueOnce({
    data: { ...context, planning: { ...context.planning, desired: { ...context.planning.desired, day_count: 9 } } },
    error: null,
  });
  await expect(
    w.prepareRemoval(context, { operation_id: p.command.operation_id, publication: 'direct' })
  ).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('rejects resolved or changed proposals before retaining a decision', async () => {
  const w = await setup('approve');
  if (p.format !== 'family.expense-fx-delete-review-intent.v2') throw Error('Review required');
  const a = await w.proposal(p.command.proposal_id);
  transport.rpc.mockResolvedValueOnce({
    data: { ...a, can_review: false, resolution: { decision: 'approved', review_id: id(8) } },
    error: null,
  });
  await expect(
    w.prepareReview(a, { operation_id: p.command.operation_id, decision: 'approve', note: p.command.note })
  ).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('fresh Auth session change prevents the attempt marker and request', async () => {
  const w = await setup(),
    e = await prepare(w),
    before = await snapshot();
  scope = { ...scope, session_id: id(8) };
  await expect(w.submit(e)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(saves()).toHaveLength(0);
});
it('a successor can inspect an old prepared original but cannot submit it', async () => {
  let w = await setup();
  const e = await prepare(w);
  scope = { ...scope, session_id: id(8) };
  w = await cold();
  expect(await w.inspect(e)).toEqual(e);
  await expect(w.submit(e)).rejects.toThrow();
  expect(saves()).toHaveLength(0);
});
it.each(['closed', 'disposed', 'selection', 'source', 'native', 'admission'] as const)(
  '%s blocks dispatch without deleting the original',
  async (change) => {
    const w = await setup(),
      e = await prepare(w),
      before = await snapshot();
    if (change === 'closed') w.close();
    else if (change === 'disposed') disposed = true;
    else if (change === 'selection') useTripStore.setState({ trip: { id: native + 1 } as never });
    else if (change === 'source') transport.source = 'https://other.invalid';
    else if (change === 'native') transport.native = true;
    else enabled = false;
    await expect(async () => w.submit(e)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
    expect(saves()).toHaveLength(0);
  }
);
it('read-only admission permits an observation but no durable preparation', async () => {
  const w = await setup();
  enabled = false;
  const c = await w.observe(r.planned_original.expense_id);
  await expect(w.prepareRemoval(c, { operation_id: id(8), publication: 'direct' })).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('offline prepared withdrawal works without Auth or a remote request', async () => {
  const w = await setup(),
    e = await prepare(w);
  transport.auth.mockClear();
  transport.rpc.mockClear();
  setForcedOffline(true);
  expect(checkedExpensePlanningDeleteEntry(await w.withdraw(e)).phase).toBe('withdrawn');
  expect(transport.auth).not.toHaveBeenCalled();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('withdrawal is unavailable after an uncertain send; unknown inspection keeps the original', async () => {
  const w = await setup(),
    e = await prepare(w);
  transport.rpc.mockRejectedValueOnce(Error('Lost before reply'));
  await expect(w.submit(e)).rejects.toThrow();
  const pending = await entry();
  await expect(w.withdraw(pending)).rejects.toThrow();
  expect(await w.inspect(pending)).toEqual(pending);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('a failed complete-current publication keeps terminal proof and invokes discard', async () => {
  const w = await setup(),
    done = await w.submit(await prepare(w)),
    before = await snapshot();
  publish.mockImplementationOnce(() => {
    throw Error('Cache interrupted');
  });
  await expect(w.confirm(done)).rejects.toThrow('Cache interrupted');
  expect(await snapshot()).toEqual(before);
  expect(discard).toHaveBeenCalledOnce();
  expect(complete).not.toHaveBeenCalled();
});
it('cannot confirm pending work or omit the complete publication port', async () => {
  const w = await setup(),
    e = await prepare(w);
  await expect(w.confirm(e)).rejects.toThrow();
  const unbound = await createWorkspace(repo(), { ...env(), prepareCurrent: undefined }, p.command.scope.trip_id);
  await expect(unbound.confirm(e)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
});
it('journal tampering during preparation of the current publication prevents publish', async () => {
  const w = await setup(),
    done = await w.submit(await prepare(w));
  prepareCurrent.mockImplementationOnce(async () => {
    const m = await offlineDb.syncMeta.get(KEY),
      domains = originalCommandDomains(m);
    if (!domains) throw Error('Journal required');
    const domain =
      p.format === 'family.expense-fx-delete-intent.v2'
        ? 'expense_planning_deletions'
        : 'expense_planning_delete_reviews';
    domains[domain][0].row_sha256 = '0'.repeat(64);
    await offlineDb.syncMeta.put(originalCommandMetadata(m, domain, domains[domain]));
    return { publish, complete, discard };
  });
  await expect(w.confirm(done)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
});
it('older pending work blocks retention without changing its bytes', async () => {
  const w = await setup(),
    old: OriginalCommandEntry = {
      id: id(7),
      row: { id: id(7) } as OriginalCommandEntry['row'],
      row_sha256: 'a'.repeat(64),
      state: 'pending',
      proof: null,
    };
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_commands', [old]));
  const before = await snapshot();
  await expect(prepare(w)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(saves()).toHaveLength(0);
});
it('workspace qualification is independently default off', async () => {
  await setup();
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION', '');
  await expect(open()).rejects.toThrow();
  expect(saves()).toHaveLength(0);
});
it('closing during a committed request leaves attempted work for a fresh workspace', async () => {
  const w = await setup(),
    e = await prepare(w),
    call = transport.rpc.getMockImplementation();
  if (!call) throw Error('Transport required');
  transport.rpc.mockImplementation(async (name: string, ...args: unknown[]) => {
    const result = await call(name, ...args);
    if (name === 'save_family_expense_fx_delete_v2') w.close();
    return result;
  });
  await expect(w.submit(e)).rejects.toThrow();
  expect(await phase()).toBe('attempted');
  const next = await open();
  expect((await next.inspect(await entry())).state).toBe('committed');
  expect(saves()).toHaveLength(1);
});
it('before-retain publication failure sends nothing and retains no incomplete row', async () => {
  const w = await setup();
  beforeRetain.mockRejectedValueOnce(Error('Publication moved'));
  await expect(prepare(w)).rejects.toThrow('Publication moved');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(saves()).toHaveLength(0);
});
it('a competing confirmation blocks after selection changes while current data is prepared', async () => {
  const w = await setup(),
    done = await w.submit(await prepare(w));
  prepareCurrent.mockImplementationOnce(async () => {
    useTripStore.setState({ trip: { id: native + 1 } as never });
    return { publish, complete, discard };
  });
  await expect(w.confirm(done)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
  expect((await entry()).state).toBe('committed');
});
it('simultaneous workspaces cannot send a prepared original twice', async () => {
  const w = await setup(),
    e = await prepare(w),
    other = await open();
  const result = await Promise.allSettled([w.submit(e), other.submit(e)]);
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(saves()).toHaveLength(1);
});
it('successful confirmation may retire its owner in complete without reporting a false failure', async () => {
  const w = await setup(),
    done = await w.submit(await prepare(w));
  prepareCurrent.mockImplementationOnce(async () => ({
    publish,
    discard,
    complete: () => {
      complete();
      disposed = true;
    },
  }));
  expect((await w.confirm(done)).entry).toEqual(done);
  expect(complete).toHaveBeenCalledOnce();
  expect(discard).not.toHaveBeenCalled();
});
it('cold recovery confirms with no ready Trip and retires only after its final fence', async () => {
  let active = true;
  const w = await setup(),
    done = await w.submit(await prepare(w));
  useTripStore.setState({ trip: null });
  const cold = await createWorkspace(
    repo(),
    {
      ...env(),
      recovery: { current: () => active },
      prepareCurrent: async () => ({
        publish,
        discard,
        complete: () => {
          complete();
          active = false;
        },
      }),
    },
    p.command.scope.trip_id
  );
  expect((await cold.confirm(done)).entry).toEqual(done);
  expect(active).toBe(false);
  expect(discard).not.toHaveBeenCalled();
});
it('recovery-only owners cannot prepare another removal or review even after an observation', async () => {
  const w = await setup();
  useTripStore.setState({ trip: null });
  const cold = await createWorkspace(repo(), { ...env(), recovery: { current: () => true } }, p.command.scope.trip_id),
    context = await cold.observe(r.planned_original.expense_id);
  await expect(async () =>
    cold.prepareRemoval(context, { operation_id: id(87), publication: 'direct' })
  ).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(saves()).toHaveLength(0);
  w.close();
});

function admitControls() {
  for (const k of ['VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION']) vi.stubEnv(k, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION', 'local-complete-v1');
  vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION', 'local-exact-v1');
  vi.stubEnv('VITE_FAMILY_COSTS_PLANNING_REMOVAL_QUALIFICATION', 'local-controls-v2');
}
it.each(['direct', 'propose', 'approve', 'reject', 'withdraw'] as const)(
  'planner facade %s waits for complete current publication after one durable dispatch',
  async (k) => {
    const workspace = await setup(k);
    admitControls();
    const controls = {
      read: async <T>(fn: () => Promise<T>) => fn(),
      submit: async <T extends { status: string }>(fn: () => Promise<T>) => fn(),
      check: () => {},
    };
    const facade = createPlannerPlanningRemovalFacade(workspace, controls);
    if (p.format === 'family.expense-fx-delete-intent.v2') {
      const context = await facade.observe(p.command.expense_id);
      expect(saves()).toHaveLength(0);
      await facade.remove(context, { operation_id: p.command.operation_id, publication: p.command.publication });
    } else {
      const proposal = await facade.proposal(p.command.proposal_id);
      await facade.review(proposal, {
        operation_id: p.command.operation_id,
        decision: p.command.decision,
        note: p.command.note,
      });
    }
    expect(saves()).toHaveLength(1);
    expect(publish).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
  }
);
it('shared cold recovery checks the retained original without replay and permits completion to retire its owner', async () => {
  const workspace = await setup();
  admitControls();
  const retained = await prepare(workspace);
  transport.rpc.mockImplementationOnce(async () => {
    throw Error('Interrupted before receipt');
  });
  await expect(workspace.submit(retained)).rejects.toThrow();
  terminal = 'committed';
  useTripStore.setState({ trip: null });
  complete.mockImplementationOnce(() => {
    disposed = true;
  });
  const inspector = createPlannerPlanningRemovalRecovery(repo(), scope.trip_id, {
    source: () => SOURCE,
    current: () => !disposed,
    preparePlanningRemoval: prepareCurrent,
  });
  const recovery = await inspector.inspect();
  if (!recovery) throw Error('Expected retained v2 recovery');
  const before = saves().length;
  expect(await recovery.check()).toBe('committed');
  expect(saves()).toHaveLength(before);
  expect(complete).toHaveBeenCalledOnce();
  expect(discard).not.toHaveBeenCalled();
});
it('shared unknown recovery checks repeatedly without submitting or publishing and stops on view retirement', async () => {
  const workspace = await setup();
  admitControls();
  await prepare(workspace);
  useTripStore.setState({ trip: null });
  const inspector = createPlannerPlanningRemovalRecovery(repo(), scope.trip_id, {
    source: () => SOURCE,
    current: () => !disposed,
    preparePlanningRemoval: prepareCurrent,
  });
  const recovery = await inspector.inspect();
  if (!recovery) throw Error('Expected retained v2 recovery');
  expect(await recovery.check()).toBe('unknown');
  expect(await recovery.retry()).toBe('unknown');
  expect(saves()).toHaveLength(0);
  expect(publish).not.toHaveBeenCalled();
  disposed = true;
  await expect(recovery.check()).rejects.toThrow();
});
