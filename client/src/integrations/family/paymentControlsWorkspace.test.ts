import { parseSettlementSnapshot, type SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import payments from '../../../../family-backend/tests/paymentCommandsSqlFixture.json';
import batches from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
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
  mode: string;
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
async function select(kind: 'create' | 'replace' | 'delete' | 'high' | 'manual' | 'quick' | 'all' = 'create') {
  const batch = kind === 'quick' || kind === 'all',
    records = batch ? batches.records : payments.records;
  template = structuredClone((records as any)[kind + '_command']);
  ack = structuredClone((records as any)[kind + '_ack']);
  const c = template.context,
    s = c.scope;
  if (batch)
    current = parseSettlementSnapshot(
      batches.cohorts[kind === 'quick' ? 'funded_and_planned' : 'after_quick'].snapshot
    );
  else {
    const raw = structuredClone(batches.cohorts.after_quick.snapshot) as any;
    raw.scope = raw.expenses.scope = s;
    raw.trip_revision = raw.expenses.trip_revision = c.observation.trip_revision;
    raw.expenses.entries = [];
    raw.expenses.receipts = [];
    raw.expenses.counts = Object.fromEntries(Object.keys(raw.expenses.counts).map((k) => [k, 0]));
    raw.expenses.collection_revision = c.observation.expense_collection_revision;
    raw.payment_collection_revision = c.observation.payment_collection_revision;
    raw.expenses.trip_currency_code = 'USD';
    raw.currency = { currency_code: 'USD', minor_unit: 2 };
    raw.payments = ack.state_before ? [ack.state_before] : [];
    raw.payment_count = raw.payments.length;
    current = parseSettlementSnapshot(raw);
  }
  initial = current;
  sid = s.session_id;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: config.source,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27512,
  });
  await fixture.repo.session();
  await fixture.repo.views();
  config.auth.mockImplementation(async () => ({ user_id: s.user_id, session_id: sid }));
  config.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_payment_context_v1' || name === 'get_family_settlement_batch_context_v1')
      return { data: template.context, error: null };
    if (name === 'get_family_payment_outcome_v1' || name === 'get_family_settlement_batch_outcome_v1') {
      const p = args.p_command;
      expect(await offlineDb.mutationQueue.get(p.operation_id)).toBeDefined();
      return {
        data: {
          format: batch ? 'family.settlement-batch-outcome.v1' : 'family.payment-outcome.v1',
          operation_id: p.operation_id,
          current_scope: { ...s, session_id: sid },
          status: mode === 'cancelled' ? 'cancelled' : saved ? 'committed' : 'unknown',
          acknowledgement: saved ?? null,
          ...(!batch ? { payment_id: p.payment_id } : {}),
        },
        error: null,
      };
    }
    if (name === 'save_family_payment_command_v1' || name === 'save_family_settlement_batch_v1') {
      command = args.p_command;
      expect(await offlineDb.mutationQueue.get(command.operation_id)).toBeDefined();
      saved = { ...ack, operation_id: command.operation_id };
      const updated: any = structuredClone(current);
      updated.trip_revision = updated.expenses.trip_revision = ack.trip_revision_after;
      updated.payment_collection_revision = ack.payment_collection_revision_after;
      if (batch) {
        updated.expenses.collection_revision = ack.expense_collection_revision;
        updated.payments = [...current.payments, ...ack.payments].sort((a, b) => a.id.localeCompare(b.id));
      } else
        updated.payments = ack.state_after
          ? [...current.payments.filter((p) => p.id !== ack.payment_id), ack.state_after].sort((a, b) =>
              a.id.localeCompare(b.id)
            )
          : current.payments.filter((p) => p.id !== ack.payment_id);
      updated.payment_count = updated.payments.length;
      current = parseSettlementSnapshot(updated);
      if (mode === 'lost') throw Error('Lost payment acceptance');
      if (mode === 'partial-expenses') {
        const broken: any = structuredClone(current);
        broken.expenses.entries = [];
        broken.expenses.counts = Object.fromEntries(Object.keys(broken.expenses.counts).map((k) => [k, 0]));
        current = parseSettlementSnapshot(broken);
      }
      return { data: saved, error: null };
    }
    if (name === 'get_family_settlement_snapshot_v1') return { data: current, error: null };
    throw Error('Unexpected payment RPC ' + name);
  });
  port = createPlannerPaymentWorkspacePort(fixture.repo, {
    source: () => config.source,
    disposed: () => !live,
    boundary: () => boundary,
    reads: () => reads,
  });
  boundary = new PlannerBoundaryOwner(fixture.repo, {} as never, { paymentWorkspace: port });
  load.mockImplementation(async (_trip, _signal, guard) => {
    await guard.check();
    if (saved && mode === 'refresh-failed') throw Error('Current Trip unavailable');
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
  input = batch
    ? {
        kind: 'settlement',
        mode: template.context.mode,
        selection: template.context.selection,
        metadata: template.context.metadata,
      }
    : { kind: 'payment', payment_id: template.payment_id, desired: template.desired };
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
    VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION: 'local-exact-v1',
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
    ([n]) => n === 'save_family_payment_command_v1' || n === 'save_family_settlement_batch_v1'
  );
it.each(['create', 'replace', 'delete', 'high', 'manual', 'quick', 'all'] as const)(
  'actual workspace %s retains before dispatch and publishes the complete head before archival',
  async (kind) => {
    await select(kind);
    session = await port.open(initial.scope.trip_id);
    const draft = session.draft(),
      prepared = await draft.prepare(input);
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    const result = await draft.submit();
    expect(result.status).toBe('committed');
    expect(saves()).toHaveLength(1);
    expect(command).toEqual(prepared.command);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
    expect(boundary.getProblem()).toBeNull();
    expect(boundary.get()).not.toBeNull();
    const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect(journal).not.toBeNull();
    expect(
      journal![kind === 'quick' || kind === 'all' ? 'settlement_batches' : 'payment_commands'][0].row.body
    ).toEqual(prepared);
    expect(journal![kind === 'quick' || kind === 'all' ? 'settlement_batches' : 'payment_commands'][0].state).toBe(
      'committed'
    );
  }
);
it.each(['lost', 'refresh-failed'] as const)(
  'retains %s originals for current-cohort recovery without a second save',
  async (failure) => {
    await select('quick');
    mode = failure;
    session = await port.open(initial.scope.trip_id);
    const draft = session.draft();
    await draft.prepare(input);
    await expect(draft.submit()).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    expect(saves()).toHaveLength(1);
    expect(useTripStore.getState().familyCosts?.snapshot).toEqual(initial);
    mode = 'complete';
    const task = await boundary.getProblem()?.taskRecovery?.inspect();
    expect(task).toBeTruthy();
    expect(await task!.check()).toBe('committed');
    expect(saves()).toHaveLength(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
  }
);
it('refuses missing original expenses at the same expense revision after a payment', async () => {
  await select('quick');
  mode = 'partial-expenses';
  session = await port.open(initial.scope.trip_id);
  const draft = session.draft();
  await draft.prepare(input);
  await expect(draft.submit()).rejects.toThrow();
  expect(saves()).toHaveLength(1);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(initial);
});
it('does not retain or send while a local import remains unresolved', async () => {
  await select();
  session = await port.open(initial.scope.trip_id);
  const draft = session.draft();
  await draft.prepare(input);
  await offlineDb.importFiles.put({
    jobId: 'other',
    fileName: 'original.pdf',
    createdAt: 1,
    blob: new Blob(['original']),
  });
  await expect(draft.submit()).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(saves()).toHaveLength(0);
});
it.each(['source', 'session', 'head', 'layer', 'closed', 'native', 'flag'] as const)(
  'refuses %s changes before review/retention',
  async (kind) => {
    await select();
    session = await port.open(initial.scope.trip_id);
    const draft = session.draft();
    if (kind === 'source') config.source = 'http://127.0.0.1:58072';
    if (kind === 'session') sid = crypto.randomUUID();
    if (kind === 'head') useTripStore.setState({ familyCosts: { ...useTripStore.getState().familyCosts! } });
    if (kind === 'layer') fixture!.repo.setLayer(initial.scope.trip_id, 'myDraft');
    if (kind === 'closed') session.close();
    if (kind === 'native') config.native = true;
    if (kind === 'flag') vi.stubEnv('VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION', '');
    await expect(draft.prepare(input)).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it.each(['trip', 'expense', 'payment'] as const)(
  'refuses a stale %s observation instead of rebasing the form',
  async (kind) => {
    await select();
    session = await port.open(initial.scope.trip_id);
    if (kind === 'trip') template.context.observation.trip_revision++;
    if (kind === 'expense') template.context.observation.expense_collection_revision = '999';
    if (kind === 'payment') template.context.observation.payment_collection_revision = '999';
    await expect(session.draft().prepare(input)).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);

it('a cancellation observed before dispatch refreshes and retires the original without sending it', async () => {
  await select();
  mode = 'cancelled';
  session = await port.open(initial.scope.trip_id);
  const draft = session.draft();
  await draft.prepare(input);
  expect((await draft.submit()).status).toBe('cancelled');
  expect(draft.state()).toBe('complete');
  expect(saves()).toHaveLength(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(boundary.getProblem()).toBeNull();
  expect(boundary.get()).not.toBeNull();
});
