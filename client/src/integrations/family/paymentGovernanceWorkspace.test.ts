import { parseSettlementSnapshot, type SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import payments from '../../../../family-backend/tests/paymentGovernanceSqlFixture.json';
import batches from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import settlements from '../../../../family-backend/tests/settlementGovernanceSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import type { PaymentFormInput } from './paymentFormContract';
import { PlannerBoundaryOwner } from './plannerBoundaryOwner';
import { PlannerCohortReads } from './plannerCohortReads';
import { createPlannerPaymentWorkspacePort, type PlannerPaymentWorkspace } from './plannerPaymentWorkspacePort';
import { projectSettlementExpenses } from './settlementProjection';
import { prepareFamilyCosts } from './settlementPublication';
const config = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => config.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => config.native }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined,
  reads: PlannerCohortReads,
  boundary: PlannerBoundaryOwner,
  port: ReturnType<typeof createPlannerPaymentWorkspacePort>,
  session: PlannerPaymentWorkspace | undefined,
  current: SettlementSnapshot,
  initial: SettlementSnapshot,
  live: boolean,
  sid: string,
  ack: any,
  command: any,
  template: any,
  input: PaymentFormInput,
  saved: any,
  mode: string,
  proposal: any,
  domain: 'payment' | 'settlement',
  action: string;
const load = vi.fn();
async function bundle() {
  const views = await fixture!.repo.views(),
    ids = views.ids,
    native = ids.register('trip', current.scope.trip_id),
    people = [
      ...new Set([
        current.scope.person_id,
        ...initial.expenses.entries.flatMap((e) => [...e.state.shares, ...e.state.payers].map((p) => p.person_id)),
        ...initial.payments.flatMap((p) => [p.from_person_id, p.to_person_id]),
        ...('desired' in template && template.desired
          ? [template.desired.from_person_id, template.desired.to_person_id]
          : []),
      ]),
    ],
    members = people.map((p, i) => ({ id: ids.register('person', p), username: 'Traveler ' + (i + 1) }));
  return {
    trip: {
      id: native,
      family_uuid: current.scope.trip_id,
      currency: current.currency?.currency_code ?? 'USD',
      family_calendar: { trip_revision: current.trip_revision },
    },
    places: [],
    days: [],
    assignments: {},
    dayNotes: {},
    packingItems: [],
    todoItems: [],
    reservations: [],
    files: [],
    tags: [],
    categories: [],
    members,
    familyBookingLifecycle: null,
    familyFileWorkspace: null,
    familyExpenseSnapshot: current.expenses,
    familyCosts: prepareFamilyCosts(current, views, members),
    budgetItems: projectSettlementExpenses(current.expenses, views, []),
  };
}
async function select(
  kind: 'payment' | 'settlement' = 'payment',
  decision: 'propose' | 'approve' | 'reject' | 'withdraw' | 'replace' | 'delete' | 'all' = 'propose'
) {
  domain = kind;
  action = decision;
  const r: any = kind === 'payment' ? payments.records : settlements.records;
  const author = ['propose', 'replace', 'delete', 'all'].includes(decision),
    key = decision === 'approve' ? 'review' : decision === 'propose' ? 'propose' : decision;
  template = structuredClone(r[key + '_command']);
  proposal = structuredClone(
    r[
      decision === 'withdraw'
        ? 'withdraw_proposal'
        : decision === 'replace'
          ? 'replace_proposal'
          : decision === 'delete'
            ? 'delete_proposal'
            : decision === 'all'
              ? 'all_proposal'
              : 'proposal'
    ]
  );
  ack = structuredClone(
    r[
      key === 'all'
        ? 'propose_ack'
        : key === 'replace'
          ? 'replace_proposal_ack'
          : key === 'delete'
            ? 'delete_proposal_ack'
            : key + '_ack'
    ]
  );
  if (decision === 'reject') {
    proposal.scope = template.scope;
    proposal.proposal_id = template.proposal_id;
    proposal.command_sha256 = template.command_sha256;
    proposal.original_business.trip_id = template.scope.trip_id;
    if (kind === 'payment') proposal.original_business.payment_id = ack.payment_id;
  }
  const s = template.scope,
    b = author ? template.context.business : proposal.original_business,
    o = b.observation;
  const raw: any = structuredClone(
    kind === 'settlement'
      ? settlements.cohorts[decision === 'all' ? 'after_quick' : 'before_quick'].snapshot
      : batches.cohorts.after_quick.snapshot
  );
  raw.scope = raw.expenses.scope = s;
  for (const entry of raw.expenses.entries) {
    entry.state.trip_id = s.trip_id;
    entry.fx.trip_id = s.trip_id;
  }
  for (const payment of raw.payments) payment.trip_id = s.trip_id;
  raw.trip_revision = raw.expenses.trip_revision = o.trip_revision;
  raw.expenses.collection_revision = o.expense_collection_revision;
  raw.payment_collection_revision = o.payment_collection_revision;
  if (kind === 'payment') {
    raw.expenses.entries = [];
    raw.expenses.receipts = [];
    raw.expenses.counts = Object.fromEntries(Object.keys(raw.expenses.counts).map((k) => [k, 0]));
    raw.payments = proposal.current_state ? [proposal.current_state] : [];
    raw.payment_count = raw.payments.length;
  }
  current = parseSettlementSnapshot(raw);
  initial = current;
  sid = s.session_id;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: config.source,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27517,
  });
  await fixture.repo.session();
  await fixture.repo.views();
  config.auth.mockImplementation(async () => ({ user_id: s.user_id, session_id: sid }));
  config.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_settlement_snapshot_v1') return { data: current, error: null };
    if (name === 'get_family_payment_proposal_context_v1' || name === 'get_family_settlement_proposal_context_v1')
      return { data: template.context, error: null };
    if (name === 'get_family_payment_proposals_v1' || name === 'get_family_settlement_proposals_v1') {
      const target = name.includes('_settlement_') ? 'settlement' : 'payment';
      return {
        data: {
          format: `family.${target}-proposals.v1`,
          scope: s,
          admission: { commands: false, native_controls: false },
          proposals:
            target === kind
              ? [
                  {
                    proposal_id: proposal.proposal_id,
                    command_sha256: proposal.command_sha256,
                    author_person_id: proposal.author_person_id,
                    can_review: proposal.can_review,
                    ...(kind === 'payment' ? { payment_id: b.payment_id, action: b.action } : { mode: b.mode }),
                  },
                ]
              : [],
        },
        error: null,
      };
    }
    if (name === 'get_family_payment_proposal_v1' || name === 'get_family_settlement_proposal_v1')
      return { data: proposal, error: null };
    if (name === 'get_family_payment_governance_outcome_v1' || name === 'get_family_settlement_governance_outcome_v1') {
      const p = args.p_command;
      expect(await offlineDb.mutationQueue.get(p.operation_id)).toBeDefined();
      return {
        data: {
          format: `family.${kind}-governance-outcome.v1`,
          current_scope: { ...s, session_id: sid },
          operation_id: p.operation_id,
          kind: p.kind,
          status:
            mode === 'cancelled'
              ? 'cancelled'
              : mode === 'superseded'
                ? 'superseded'
                : saved
                  ? p.kind === 'propose'
                    ? 'proposed'
                    : 'committed'
                  : 'unknown',
          acknowledgement: saved ?? null,
        },
        error: null,
      };
    }
    if (name === 'save_family_payment_governance_v1' || name === 'save_family_settlement_governance_v1') {
      command = args.p_command;
      expect(await offlineDb.mutationQueue.get(command.operation_id)).toBeDefined();
      saved = {
        ...ack,
        operation_id: command.operation_id,
        trip_id: s.trip_id,
        proposal_id: author ? proposal.proposal_id : command.proposal_id,
        kind: command.kind,
      };
      if (kind === 'payment') saved.payment_id = b.payment_id;
      else saved.mode = b.mode;
      if (saved.result) {
        const result = saved.result,
          updated: any = structuredClone(current);
        updated.trip_revision = updated.expenses.trip_revision = result.trip_revision_after;
        updated.payment_collection_revision = result.payment_collection_revision_after;
        if (kind === 'payment')
          updated.payments = result.state_after
            ? [...current.payments.filter((p) => p.id !== result.payment_id), result.state_after].sort((a, b) =>
                a.id.localeCompare(b.id)
              )
            : current.payments.filter((p) => p.id !== result.payment_id);
        else {
          updated.expenses.collection_revision = result.expense_collection_revision;
          updated.payments = [...current.payments, ...result.payments].sort((a, b) => a.id.localeCompare(b.id));
        }
        updated.payment_count = updated.payments.length;
        current = parseSettlementSnapshot(updated);
      }
      if (mode === 'lost') throw Error('Lost original governance reply');
      if (mode === 'partial-expenses') {
        const broken: any = structuredClone(current);
        broken.expenses.entries = [];
        broken.expenses.counts = Object.fromEntries(Object.keys(broken.expenses.counts).map((k) => [k, 0]));
        current = parseSettlementSnapshot(broken);
      }
      return { data: saved, error: null };
    }
    throw Error('Unexpected governance RPC ' + name);
  });
  port = createPlannerPaymentWorkspacePort(fixture.repo, {
    authoring: false,
    governance: true,
    source: () => config.source,
    disposed: () => !live,
    boundary: () => boundary,
    reads: () => reads,
  });
  boundary = new PlannerBoundaryOwner(fixture.repo, {} as never, { paymentWorkspace: port });
  load.mockImplementation(async (_trip, _signal, guard) => {
    await guard.check();
    if (saved && mode === 'refresh-failed') throw Error('Current planner unavailable');
    return bundle();
  });
  reads = new PlannerCohortReads(fixture.repo, {} as never, load as never, {
    boundary,
    expenseCommands: true,
    payments: true,
    source: () => config.source,
    disposed: () => !live,
    reset: () => {},
    tasks: () => {},
  });
  await reads.load(s.trip_id);
  input =
    kind === 'payment'
      ? { kind: 'payment', payment_id: b.payment_id, desired: b.desired }
      : { kind: 'settlement', mode: b.mode, selection: b.selection, metadata: b.metadata };
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  live = true;
  saved = undefined;
  command = undefined;
  mode = 'complete';
  config.source = 'http://127.0.0.1:58071';
  config.native = false;
  config.auth.mockReset();
  config.rpc.mockReset();
  config.client = { rpc: config.rpc };
  load.mockReset();
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
});
afterEach(async () => {
  session?.close();
  session = undefined;
  port?.reset();
  reads?.cancel();
  await fixture?.close();
  fixture = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await resetOfflineTestDatabase();
});
const saves = () =>
  config.rpc.mock.calls.filter(
    ([n]) => n === 'save_family_payment_governance_v1' || n === 'save_family_settlement_governance_v1'
  );
async function draft() {
  session = await port.open(initial.scope.trip_id);
  if (template.kind === 'propose') {
    const d = session.draft('propose');
    await d.prepare(input);
    return d;
  }
  const review = session.reviews(),
    rows = await review.list(),
    p = await review.select(rows[0]);
  await review.review(p, {
    action: action === 'withdraw' ? 'withdraw' : action === 'reject' ? 'reject' : 'approve',
    note: null,
  });
  return review;
}
it.each(
  (['payment', 'settlement'] as const).flatMap((kind) =>
    (['propose', 'approve', 'reject', 'withdraw'] as const).map((action) => ({ kind, action }))
  )
)('actual $kind $action retains before dispatch, publishes fully, then archives', async ({ kind, action }) => {
  await select(kind, action);
  const d = await draft();
  expect(saves()).toHaveLength(0);
  const result = await d.submit();
  expect(result.status).toBe(action === 'propose' ? 'proposed' : 'committed');
  expect(saves()).toHaveLength(1);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
  if (action !== 'approve') expect(current.payments).toEqual(initial.payments);
  const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
  expect(journal?.[kind === 'payment' ? 'payment_governance' : 'settlement_governance'][0]?.state).toBe(
    action === 'propose' ? 'proposed' : 'committed'
  );
});
it.each(['replace', 'delete'] as const)(
  'authors an exact payment %s proposal without changing the saved payment',
  async (action) => {
    await select('payment', action);
    const d = await draft();
    expect((await d.submit()).status).toBe('proposed');
    expect(current.payments).toEqual(initial.payments);
    expect(command.context.business.action).toBe(action);
  }
);
it('authors full settlement independently of direct controls', async () => {
  await select('settlement', 'all');
  session = await port.open(initial.scope.trip_id);
  expect(session.directAvailable).toBe(false);
  expect(() => session!.draft()).toThrow();
  const d = session.draft('propose');
  await d.prepare(input);
  expect((await d.submit()).status).toBe('proposed');
  expect(command.context.business.mode).toBe('all');
});
it.each(['lost', 'refresh-failed'] as const)(
  'recovers %s for the same retained decision with no second save',
  async (failure) => {
    await select('settlement', 'approve');
    mode = failure;
    const d = await draft();
    await expect(d.submit()).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    expect(useTripStore.getState().familyCosts?.snapshot).toEqual(initial);
    mode = 'complete';
    const task = await boundary.getProblem()?.taskRecovery?.inspect();
    if (!task) throw Error('Missing original decision recovery');
    expect(await task.check()).toBe('committed');
    expect(saves()).toHaveLength(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('refuses missing original expenses in the refreshed cohort and retains the decision', async () => {
  await select('settlement', 'approve');
  mode = 'partial-expenses';
  const d = await draft();
  await expect(d.submit()).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(initial);
});
it.each(['source', 'session', 'head', 'layer', 'closed', 'native', 'flag'] as const)(
  'refuses %s drift before proposal review or retention',
  async (drift) => {
    await select();
    session = await port.open(initial.scope.trip_id);
    const d = session.draft('propose');
    if (drift === 'source') config.source = 'http://127.0.0.1:58072';
    if (drift === 'session') sid = crypto.randomUUID();
    if (drift === 'head') useTripStore.setState({ familyCosts: { ...useTripStore.getState().familyCosts! } });
    if (drift === 'layer') fixture!.repo.setLayer(initial.scope.trip_id, 'myDraft');
    if (drift === 'closed') session.close();
    if (drift === 'native') config.native = true;
    if (drift === 'flag') vi.stubEnv('VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION', '');
    await expect(d.prepare(input)).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it.each(['trip_revision', 'expense_collection_revision', 'payment_collection_revision'] as const)(
  'refuses stale proposal %s',
  async (clock) => {
    await select('settlement');
    template.context.business.observation[clock] = clock === 'trip_revision' ? 999 : '999';
    session = await port.open(initial.scope.trip_id);
    await expect(session.draft('propose').prepare(input)).rejects.toThrow();
    expect(saves()).toHaveLength(0);
  }
);
it('refuses unresolved imports before retaining a proposal decision', async () => {
  await select('payment', 'approve');
  const d = await draft();
  await offlineDb.importFiles.put({
    jobId: 'other',
    fileName: 'saved.pdf',
    createdAt: 1,
    blob: new Blob(['original']),
  });
  await expect(d.submit()).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(saves()).toHaveLength(0);
});
it.each(['cancelled', 'superseded'] as const)(
  'retires a known %s original outcome without dispatch',
  async (status) => {
    await select('payment', 'approve');
    mode = status;
    const d = await draft();
    expect((await d.submit()).status).toBe(status);
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);

it('does not infer governance from direct or complete-read admission', async () => {
  await select();
  vi.stubEnv('VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION', 'local-exact-v1');
  const direct = createPlannerPaymentWorkspacePort(fixture!.repo, {
    authoring: true,
    governance: false,
    source: () => config.source,
    disposed: () => !live,
    boundary: () => boundary,
    reads: () => reads,
  });
  const view = await direct.open(initial.scope.trip_id);
  try {
    expect(view.proposalsAvailable).toBe(false);
    expect(() => view.reviews()).toThrow();
    expect(() => view.draft('propose')).toThrow();
  } finally {
    view.close();
    direct.reset();
  }
  expect(saves()).toHaveLength(0);
});
