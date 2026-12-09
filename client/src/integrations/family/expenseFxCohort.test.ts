import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import withReceipt from '../../../../family-backend/tests/expenseFxPublicationSqlFixture.json';
import actual from '../../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import settlementWire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { exactTripCapture } from '../../../tests/helpers/familyCompleteTripV5';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { recoveryEnglish } from '../../../tests/helpers/recoveryText';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { projectCompleteTrip } from './completeTripProjection';
import { deriveCompleteTripV5, serializeCompleteTripV5 } from './completeTripV5';
import { createFamilyExpenseFxReader } from './expenseFxRead';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { createFamilyPlannerCohort } from './plannerCohort';
import { createPlannerBundle } from './plannerCohortBundle';
import { afterPlannerSave } from './plannerRealtimeHold';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import type { FamilyHandler } from './transport';
const sdk = vi.hoisted(() => ({
  rpc: vi.fn(),
  complete: vi.fn(),
  tasks: vi.fn(),
  packing: vi.fn(),
  files: vi.fn(),
  source: 'http://127.0.0.1:58071',
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('@family/backend/supabase/stayRpc', async (imported) => ({
  ...(await imported<object>()),
  stayAuthIdentity: async () => ({
    user_id: fixture.data.expenses.scope.user_id,
    session_id: fixture.data.expenses.scope.session_id,
  }),
}));
vi.mock('./fileCommandView', () => ({ createFileCommandReader: () => sdk.files }));
vi.mock('./completePlannerRead', () => ({ createCompletePlannerReader: () => ({ read: sdk.complete }) }));
vi.mock('./plannerTasks', async (imported) => ({
  ...(await imported<object>()),
  createPlannerTaskReader: () => ({ read: sdk.tasks }),
}));
vi.mock('./plannerPacking', async (imported) => ({
  ...(await imported<object>()),
  createPlannerPackingReader: () => ({ read: sdk.packing }),
}));
let sourceFixture: Awaited<ReturnType<typeof familyImportFixture>>;
let added: any = null;
let linkedReceipts: any[] = [];
let fixture: ReturnType<typeof exactTripCapture>,
  repo: FamilyFrontendRepository,
  app: ReturnType<typeof vi.fn<FamilyHandler>>;
const read = () =>
  createPlannerBundle(repo, {} as never, app, () => false, {
    source: () => sdk.source,
    completePlanner: true,
    expenseCommands: true,
    receiptCommands: true,
    expenseBundles: true,
    fileCommands: true,
    expenseFx: true,
  })(fixture.scope.trip_id);
beforeEach(async () => {
  await resetOfflineTestDatabase();
  installTestLocks();
  setAuthed(true);
  sdk.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  fixture = exactTripCapture();
  const scope = fixture.scope;
  added = null;
  linkedReceipts = [];
  sourceFixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: sdk.source,
    user_id: fixture.data.expenses.scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
    native_user: 27497,
  });
  const actor: FamilySession = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: {
      username: 'Synthetic bundle',
      email: 'bundle@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ source: sdk.source, userId: actor.userId, familyId: actor.familyId, personId: actor.personId })
  );
  await repo.session();
  const projected = await projectCompleteTrip(await serializeCompleteTripV5(fixture), () => {}),
    data = deriveCompleteTripV5(fixture.data);
  const actualViews = await repo.views();
  for (const member of data.companions.members) actualViews.ids.register('person', member.person_id);
  vi.spyOn(repo, 'tripHeader').mockResolvedValue(fixture.data.header as never);
  vi.spyOn(repo, 'categories').mockResolvedValue({ categories: projected.bundle.categories } as never);
  const fence = async () => {};
  sdk.complete.mockReset().mockResolvedValue({
    planner: { ...fixture.data.core.planner, state: projected.state },
    booking: { packet: data.booking, reservations: projected.bundle.reservations, fence },
    stays: { accommodations: projected.accommodations, generation: 'synthetic' },
    fence,
  });
  sdk.tasks.mockReset().mockResolvedValue({ packet: data.tasks, items: projected.bundle.todoItems, fence });
  sdk.packing.mockReset().mockResolvedValue({
    packet: data.packing,
    items: projected.bundle.packingItems,
    projection: projected.packing,
    categoryPacket: fixture.data.packing_categories_v2,
    fence,
  });
  sdk.files.mockReset().mockResolvedValue({
    files: projected.bundle.files.map((f) => ({ ...f, reservation_title: f.reservation_title ?? null })),
    view: { trip_revision: fixture.data.expenses.trip_revision },
    workspace: null,
    fence,
  });
  sdk.rpc.mockReset().mockImplementation(async () => ({ data: fxSnapshot(), error: null }));
  app = vi.fn<FamilyHandler>(async (request) => {
    if (request.pathname.endsWith('/budget')) throw Error('Legacy numeric budget request forbidden');
    if (request.pathname.endsWith('/files'))
      return {
        files: projected.bundle.files.map((f) => ({ ...f, reservation_title: f.reservation_title ?? null })),
      };
    if (request.pathname.endsWith('/members')) return { members: projected.bundle.members };
    if (request.pathname === '/tags') return { tags: projected.bundle.tags };
    throw Error('Unexpected ancillary request ' + request.pathname);
  });
});
afterEach(async () => {
  await sourceFixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
it('uses the actual complete bundle join with one exact snapshot and no legacy budget read', async () => {
  const result = await read();
  expect(result.familyExpenseSnapshot).toEqual(fxSnapshot());
  expect(result.budgetItems[0].family_fx).toEqual(fxSnapshot().entries[0].fx);
  expect(result.budgetItems[0].total_price).toBe(-0.03);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_snapshot_v3', {
    p_trip_id: fixture.scope.trip_id,
  });
  expect(app.mock.calls.some((c) => c[0].pathname.endsWith('/budget'))).toBe(false);
});
it.each(['revision', 'currency'] as const)(
  'refuses a mismatched %s across independently read planner/expense modules',
  async (field) => {
    const financial = structuredClone(fxSnapshot());
    if (field === 'revision') financial.trip_revision++;
    else financial.trip_currency_code = 'EUR';
    sdk.rpc.mockResolvedValueOnce({ data: financial, error: null });
    await expect(read()).rejects.toMatchObject({ code: 'planner_bundle_changed' });
  }
);
it('refuses closed qualification before any bundle request', async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  expect(() => read()).toThrow();
  expect(sdk.complete).not.toHaveBeenCalled();
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('installs the typed expense workspace through the real complete cohort and revokes it on release', async () => {
  const cohort = createFamilyPlannerCohort(repo, {
    completePlanner: true,
    expenseCommands: true,
    receiptCommands: true,
    expenseBundles: true,
    fileCommands: true,
    expenseFx: true,
    application: app,
    source: () => sdk.source,
    reportError: () => {},
  });
  const release = cohort.install();
  try {
    await cohort.loadTrip(fixture.scope.trip_id);
    const owner = currentPlannerBoundaryOwner();
    expect(owner?.expenseWorkspace).toBe(cohort.expenseWorkspace);
    if (!owner?.expenseWorkspace) throw Error('Complete financial workspace is missing');
    const workspace = await owner.expenseWorkspace.open(fixture.scope.trip_id);
    expect(workspace.current()).toBe(true);
    release();
    expect(workspace.current()).toBe(false);
    await expect(
      workspace.observe({
        expense_id: crypto.randomUUID(),
        currency_code: 'USD',
        reservation_id: null,
      })
    ).rejects.toThrow();
    expect(currentPlannerBoundaryOwner()).toBeNull();
  } finally {
    release();
  }
});
it.each([
  [false, false],
  [true, false],
  [false, true],
])(
  'keeps the typed workspace absent without paired command=%s / complete=%s qualification',
  (expenseCommands, completePlanner) => {
    const cohort = createFamilyPlannerCohort(repo, {
      expenseCommands,
      completePlanner,
      application: app,
      reportError: () => {},
    });
    expect(cohort.expenseWorkspace).toBeUndefined();
    cohort.dispose();
  }
);

function fxSnapshot() {
  const base = fixture.data.expenses;
  const initial = parseExpenseFxSnapshot({
    ...base,
    format: 'family.expense-snapshot.v3',
    receipts: [],
    counts: { ...base.counts, receipts: 0, fx_facts: base.counts.expenses },
    entries: base.entries.map((e) => ({
      ...e,
      fx: {
        format: 'family.expense-fx-fact.v1',
        expense_id: e.state.id,
        trip_id: base.scope.trip_id,
        revision: '1',
        source: { currency_code: e.state.currency_code, minor_unit: e.state.currency_minor_unit },
        rate: e.state.exchange_rate,
        direction: 'target_per_source',
        target: { currency_code: e.state.currency_code, minor_unit: e.state.currency_minor_unit },
        provenance: { kind: 'identity' },
        recorded_at: '2026-12-05T00:00:00.000000Z',
        recorded_by_person_id: base.scope.person_id,
      },
    })),
  });
  if (!added) return initial;
  const entries = [...initial.entries, added].sort(
    (a, b) => a.state.sort_order - b.state.sort_order || a.state.id.localeCompare(b.state.id)
  );
  return parseExpenseFxSnapshot({
    ...initial,
    entries,
    receipts: linkedReceipts,
    collection_revision: (BigInt(initial.collection_revision) + 1n).toString(),
    counts: {
      ...initial.counts,
      receipts: linkedReceipts.length,
      expenses: entries.length,
      fx_facts: entries.length,
      shares: entries.reduce((n, e) => n + e.state.shares.length, 0),
      payers: entries.reduce((n, e) => n + e.state.payers.length, 0),
      items: entries.reduce((n, e) => n + e.state.items.length, 0),
      item_participants: entries.reduce((n, e) => n + e.state.items.reduce((c, i) => c + i.person_ids.length, 0), 0),
    },
  });
}
it('publishes v3 facts into both the selected Trip and its typed FX workspace', async () => {
  const cohort = createFamilyPlannerCohort(repo, {
    completePlanner: true,
    expenseCommands: true,
    receiptCommands: true,
    expenseBundles: true,
    fileCommands: true,
    expenseFx: true,
    application: app,
    source: () => sdk.source,
    reportError: () => {},
  });
  const release = cohort.install();
  try {
    await cohort.loadTrip(fixture.scope.trip_id);
    expect(useTripStore.getState().budgetItems.map((e) => e.family_fx)).toEqual(fxSnapshot().entries.map((e) => e.fx));
    const workspace = await currentPlannerBoundaryOwner()!.expenseWorkspace!.open(fixture.scope.trip_id);
    expect(workspace.fx).not.toBeNull();
    workspace.close();
  } finally {
    release();
  }
});
it('a v2 response never falls back to an older financial read', async () => {
  sdk.rpc.mockResolvedValue({ data: { ...fxSnapshot(), format: 'family.expense-snapshot.v2' }, error: null });
  await expect(read()).rejects.toThrow();
  expect(sdk.rpc.mock.calls.every(([name]) => name === 'get_family_expense_snapshot_v3')).toBe(true);
});

it.each([
  'complete',
  'staging-failed',
  'source-changed',
  'incoherent-cohort',
  'form-save',
  'form-propose',
  'form-lost',
  'form-registered',
  'form-live-update',
  'form-live-lost',
  'form-invalidated',
  'exact-complete',
  'exact-staging-failed',
  'exact-incoherent-cohort',
  'exact-form-save',
  'exact-form-propose',
  'exact-form-lost',
  'exact-payments-missing',
] as const)('actual selected-Trip FX publication: %s', async (variant) => {
  const exact = variant.startsWith('exact-'),
    mode = exact ? variant.slice(6) : variant;
  if (exact) {
    vi.stubEnv('VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION', 'local-original-v1');
    vi.stubEnv('VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION', 'local-complete-v1');
  }
  const record = mode === 'form-registered' ? withReceipt.records : actual.records;
  const base = fixture.data.expenses,
    wire = record.direct_save_command,
    expense = crypto.randomUUID();
  const map = new Map<string, string>(
    Object.entries(wire.scope)
      .filter(([k]) => k.endsWith('_id'))
      .map(([k, v]) => [v as string, base.scope[k as 'trip_id']])
  );
  map.set(wire.expense_id, expense);
  map.set(actual.records.save_approved_author_proposed.expense_id, expense);
  if (mode === 'form-registered') map.set(wire.context.receipt_files[0].file_id, crypto.randomUUID());
  const share = wire.context.desired.shares[0].person_id;
  map.set(share, base.entries[0].state.shares[0].person_id);
  const rewrite = (value: any): any => {
    if (typeof value === 'string') return map.get(value) ?? value;
    if (Array.isArray(value)) {
      const a = value.map(rewrite);
      return a.every((x) => typeof x === 'string')
        ? a.sort()
        : a.every((x) => x && typeof x === 'object' && 'person_id' in x)
          ? a.sort((a, b) => a.person_id.localeCompare(b.person_id))
          : a;
    }
    return value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]))
      : value;
  };
  const access = rewrite(record.direct_save_access);
  access.payload.money.observation.trip_revision = base.trip_revision;
  let command: any;
  let savedAck: any;
  let afterSaveReads = 0;
  sdk.rpc.mockImplementation(async (name: string, args: any) => {
    if (name === 'get_family_expense_snapshot_v3' || name === 'get_family_settlement_snapshot_v1') {
      const current = fxSnapshot();
      if (added && ++afterSaveReads > 1 && mode === 'incoherent-cohort') current.trip_revision++;
      if (name === 'get_family_settlement_snapshot_v1') {
        const sample = settlementWire.cohorts.after_quick.snapshot;
        const payments =
          added && mode === 'payments-missing'
            ? []
            : sample.payments.map((p) => ({ ...p, trip_id: current.scope.trip_id }));
        return {
          data: parseSettlementSnapshot({
            ...sample,
            scope: current.scope,
            trip_revision: current.trip_revision,
            currency: { currency_code: current.trip_currency_code!, minor_unit: 2 },
            expenses: current,
            payments,
            payment_count: payments.length,
          }),
          error: null,
        };
      }
      return { data: current, error: null };
    }
    if (name === 'get_family_expense_fx_context_v1') {
      if (mode === 'form-live-update' || mode === 'form-live-lost')
        afterPlannerSave(base.scope.trip_id, () => repo.invalidate(base.scope.trip_id));
      if (mode === 'form-invalidated') repo.invalidate(base.scope.trip_id);
      return { data: access, error: null };
    }
    if (name === 'get_family_expense_fx_outcome_v1')
      return {
        data: {
          format: 'family.expense-fx-outcome.v1',
          operation_id: args.p_command.operation_id,
          expense_id: expense,
          current_scope: base.scope,
          status: savedAck ? savedAck.status : 'unknown',
          acknowledgement: savedAck ?? null,
        },
        error: null,
      };
    if (name === 'save_family_expense_fx_command_v1') {
      command = args.p_command;
      expect(await offlineDb.mutationQueue.get(command.operation_id)).toBeDefined();
      const ack = rewrite(
        mode === 'form-propose' ? actual.records.save_approved_author_proposed.acknowledgement : record.direct_save_ack
      );
      ack.operation_id = command.operation_id;
      if (mode !== 'form-propose') {
        ack.trip_revision_after = base.trip_revision;
        ack.collection_revision_after = (BigInt(base.collection_revision) + 1n).toString();
        added = { state: ack.state_after.expense, fx: ack.state_after.fx, created_at: '2026-12-05T00:00:00.000000Z' };
        linkedReceipts = ack.state_after.receipts;
      }
      savedAck = ack;
      if (mode === 'form-lost' || mode === 'form-live-lost') throw Error('Lost selected FX acceptance');
      if (mode === 'staging-failed') sdk.files.mockRejectedValue(Error('Complete current Files unavailable'));
      if (mode === 'source-changed') sdk.source = 'http://127.0.0.1:58072';
      return { data: ack, error: null };
    }
    throw Error('Unexpected FX caller ' + name);
  });
  if (mode === 'form-registered') {
    const before = await sdk.files(),
      fileId = map.get(wire.context.receipt_files[0].file_id)!;
    const views = await repo.views(),
      nativeFile = views.ids.register('file', fileId),
      nativeTrip = views.ids.register('trip', base.scope.trip_id);
    before.files.push({
      ...before.files[0],
      id: nativeFile,
      trip_id: nativeTrip,
      filename: 'receipt.pdf',
      original_name: 'Receipt',
      mime_type: 'application/pdf',
      file_size: 12,
      url: `/api/family/files/${nativeFile}/open`,
    });
    sdk.files.mockResolvedValue(before);
  }
  const cohort = createFamilyPlannerCohort(repo, {
      completePlanner: true,
      expenseCommands: true,
      receiptCommands: true,
      expenseBundles: true,
      fileCommands: true,
      expenseFx: true,
      payments: exact,
      application: app,
      source: () => sdk.source,
      reportError: () => {},
    }),
    release = cohort.install();
  try {
    await cohort.loadTrip(fixture.scope.trip_id);
    const owner = currentPlannerBoundaryOwner()!,
      before = owner.get();
    const filesBefore = await sdk.files();
    const paymentsBefore = useTripStore.getState().familyCosts?.snapshot.payments;
    const ws = await owner.expenseWorkspace!.open(fixture.scope.trip_id);
    if (!ws.fx) throw Error('FX facade missing');
    if (mode.startsWith('form-')) {
      const form = ws.fx.newForm(),
        input = {
          expense_id: expense,
          desired: access.payload.desired,
          selection: access.payload.selection,
          publication: mode === 'form-propose' ? ('propose' as const) : ('direct' as const),
          file_ids: access.payload.receipt_files.map((f: any) => f.file_id),
          files: [],
        };
      const pending = form.submit(input);
      expect(form.submit(input)).toBe(pending);
      if (mode === 'form-invalidated') {
        await expect(pending).rejects.toMatchObject({ code: 'planner_local_work' });
        expect(sdk.rpc.mock.calls.some(([n]) => n === 'save_family_expense_fx_command_v1')).toBe(false);
        expect(await offlineDb.mutationQueue.count()).toBe(0);
        expect(owner.get()).toBeNull();
        return;
      }
      if (mode === 'form-lost' || mode === 'form-live-lost') {
        await expect(pending).rejects.toThrow('Lost selected FX acceptance');
        expect(form.state()).toBe('held');
        expect(form.submit(input)).toBe(pending);
        const recovery = owner.getProblem()?.taskRecovery;
        if (!recovery) throw Error('FX form recovery missing');
        const task = await recovery.inspect();
        expect(await task!.check()).toBe('committed');
      } else expect((await pending).status).toBe(mode === 'form-propose' ? 'proposed' : 'committed');
      expect(owner.getProblem()).toBeNull();
      expect(await offlineDb.mutationQueue.get(command.operation_id)).toBeUndefined();
      const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
      expect(journal!.expense_fx_commands[0].row.body).toMatchObject({
        format: 'family.expense-fx-intent.v1',
        command: {
          operation_id: command.operation_id,
          publication: input.publication,
          context: { desired: input.desired, selection: input.selection },
        },
      });
      expect(journal!.expense_fx_commands[0].state).toBe(mode === 'form-propose' ? 'proposed' : 'committed');
      const row = useTripStore.getState().budgetItems.find((e) => e.family_fx?.expense_id === expense);
      if (mode === 'form-propose') expect(row).toBeUndefined();
      else expect(row?.family_fx?.direction).toBe('target_per_source');
      if (mode === 'form-registered') expect(row?.receipts).toHaveLength(1);
      if (exact) expect(useTripStore.getState().familyCosts?.snapshot.payments).toEqual(paymentsBefore);
      expect(sdk.rpc.mock.calls.filter(([n]) => n === 'save_family_expense_fx_command_v1')).toHaveLength(1);
      return;
    }
    const a = await ws.fx.observe({
      expense_id: expense,
      desired: access.payload.desired,
      selection: access.payload.selection,
      file_ids: [],
    });
    const p = ws.fx.prepare(a, { publication: 'direct' });
    if (mode !== 'complete') {
      await expect(ws.fx.command(p, 'submit')).rejects.toThrow();
      expect((await offlineDb.mutationQueue.get(p.command.operation_id))?.body).toEqual(p);
      expect(useTripStore.getState().budgetItems.some((e) => e.family_fx?.expense_id === expense)).toBe(false);
      expect(sdk.rpc.mock.calls.filter(([n]) => n === 'save_family_expense_fx_command_v1')).toHaveLength(1);
      if (mode === 'staging-failed') {
        ws.close();
        sdk.files.mockResolvedValue(filesBefore);
        await expect(cohort.loadTrip(fixture.scope.trip_id)).rejects.toMatchObject({ code: 'planner_local_work' });
        const recovery = currentPlannerBoundaryOwner()!.getProblem()?.taskRecovery;
        if (!recovery) throw Error('Retained FX startup recovery is missing');
        const task = await recovery.inspect();
        expect(recoveryEnglish(task?.name)).toBe('Original request · Expense in another currency');
        expect(await task!.check()).toBe('committed');
        expect(currentPlannerBoundaryOwner()!.getProblem()).toBeNull();
        expect(useTripStore.getState().budgetItems.some((e) => e.family_fx?.expense_id === expense)).toBe(true);
        expect(await offlineDb.mutationQueue.get(p.command.operation_id)).toBeUndefined();
        expect(sdk.rpc.mock.calls.filter(([n]) => n === 'save_family_expense_fx_command_v1')).toHaveLength(1);
      }
      return;
    }
    expect((await ws.fx.command(p, 'submit')).status).toBe('committed');
    if (exact) {
      expect(useTripStore.getState().familyCosts?.snapshot.payments).toEqual(paymentsBefore);
      expect(useTripStore.getState().budgetItems.every((r) => typeof r.total_price === 'string')).toBe(true);
    }
    expect(owner.get()).not.toBe(before);
    expect(owner.getProblem()).toBeNull();
    expect(
      useTripStore.getState().budgetItems.find((e) => e.family_fx?.expense_id === expense)?.family_fx?.direction
    ).toBe('target_per_source');
    expect(await offlineDb.mutationQueue.get(command.operation_id)).toBeUndefined();
    const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    expect(journal!.expense_fx_commands[0].row.body).toEqual(p);
  } finally {
    release();
  }
});

it.each(['source', 'session', 'selected-trip', 'aborted'] as const)(
  'v3 reader refuses a changed %s before publishing any snapshot',
  async (mode) => {
    const controller = new AbortController();
    sdk.rpc.mockImplementationOnce(async () => {
      const current = fxSnapshot();
      if (mode === 'source') sdk.source = 'http://127.0.0.1:58072';
      if (mode === 'session') fixture.data.expenses.scope.session_id = crypto.randomUUID();
      if (mode === 'selected-trip') useTripStore.setState({ trip: { id: 999 } as never });
      if (mode === 'aborted') controller.abort();
      return { data: current, error: null };
    });
    await expect(
      createFamilyExpenseFxReader(repo, { source: () => sdk.source })(fixture.scope.trip_id, controller.signal)
    ).rejects.toThrow();
    expect(sdk.rpc.mock.calls.every(([name]) => name === 'get_family_expense_snapshot_v3')).toBe(true);
  }
);

it.each(['direct', 'propose', 'lost-reply', 'refresh-failed', 'missing-payments', 'stale-head'] as const)(
  'exact expense removal through the owned form and complete publisher: %s',
  async (mode) => {
    vi.stubEnv('VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION', 'local-original-v1');
    vi.stubEnv('VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION', 'local-complete-v1');
    vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION', 'local-exact-v1');
    const rawInitial = fxSnapshot(),
      firstFile = (await sdk.files()).files[0],
      fileId = fixture.data.companions.files[0].id,
      initial = parseExpenseFxSnapshot({
        ...rawInitial,
        receipts: [
          { expense_id: rawInitial.entries[0].state.id, file_id: fileId, attached_at: '2026-01-01T00:00:00.000000Z' },
        ],
        counts: { ...rawInitial.counts, receipts: 1 },
      }),
      entry = initial.entries[0];
    expect((await repo.views()).ids.register('file', fileId)).toBe(firstFile.id);
    let current = initial,
      saved: any = null;
    const access = structuredClone(actual.records.direct_delete_access) as any;
    access.payload.money = {
      ...access.payload.money,
      scope: initial.scope,
      state: entry.state,
      expense_id: entry.state.id,
      targets: { currency_code: entry.state.currency_code, reservation_id: entry.state.reservation_id },
      observation: {
        ...access.payload.money.observation,
        trip_revision: initial.trip_revision,
        expense_revision: entry.state.expense_revision,
        currency_minor_unit: entry.state.currency_minor_unit,
      },
    };
    access.payload.fx_state = entry.fx;
    access.payload.receipts = initial.receipts;
    const paymentRows = settlementWire.cohorts.after_quick.snapshot.payments.map((p) => ({
      ...p,
      trip_id: initial.scope.trip_id,
    }));
    const completeFinancial = () => {
      const rows = saved && mode === 'missing-payments' ? [] : paymentRows;
      return parseSettlementSnapshot({
        ...settlementWire.cohorts.after_quick.snapshot,
        scope: current.scope,
        trip_revision: current.trip_revision,
        currency: { currency_code: current.trip_currency_code!, minor_unit: 2 },
        expenses: current,
        payments: rows,
        payment_count: rows.length,
      });
    };
    sdk.rpc.mockImplementation(async (name: string, args: any) => {
      if (name === 'get_family_settlement_snapshot_v1') return { data: completeFinancial(), error: null };
      if (name === 'get_family_expense_snapshot_v3') return { data: current, error: null };
      if (name === 'get_family_expense_fx_delete_context_v1') return { data: access, error: null };
      if (name === 'get_family_expense_fx_delete_outcome_v1')
        return {
          data: {
            format: 'family.expense-fx-delete-outcome.v1',
            current_scope: initial.scope,
            operation_id: args.p_command.operation_id,
            expense_id: entry.state.id,
            status: saved?.status ?? 'unknown',
            acknowledgement: saved,
          },
          error: null,
        };
      if (name === 'save_family_expense_fx_delete_v1') {
        const p = args.p_command;
        expect(await offlineDb.mutationQueue.get(p.operation_id)).toBeDefined();
        const proposal = p.publication === 'propose';
        saved = {
          ...actual.records.direct_delete_ack,
          operation_id: p.operation_id,
          expense_id: entry.state.id,
          trip_id: initial.scope.trip_id,
          publication: p.publication,
          status: proposal ? 'proposed' : 'committed',
          proposal_id: proposal ? crypto.randomUUID() : null,
          changed: !proposal,
          money_changed: !proposal,
          fx_changed: !proposal,
          receipts_changed: !proposal,
          state_after: proposal ? null : { expense: null, fx: null, receipts: [] },
          trip_revision_after: proposal ? null : initial.trip_revision,
          collection_revision_after: proposal ? null : (BigInt(initial.collection_revision) + 1n).toString(),
        };
        if (!proposal) {
          const entries = initial.entries.filter((e) => e.state.id !== entry.state.id);
          current = parseExpenseFxSnapshot({
            ...initial,
            entries,
            receipts: [],
            collection_revision: saved.collection_revision_after,
            counts: {
              ...initial.counts,
              receipts: 0,
              expenses: entries.length,
              fx_facts: entries.length,
              shares: entries.reduce((n, e) => n + e.state.shares.length, 0),
              payers: entries.reduce((n, e) => n + e.state.payers.length, 0),
              items: entries.reduce((n, e) => n + e.state.items.length, 0),
              item_participants: entries.reduce(
                (n, e) => n + e.state.items.reduce((c, i) => c + i.person_ids.length, 0),
                0
              ),
            },
          });
        }
        if (mode === 'lost-reply') throw Error('Lost original removal reply');
        if (mode === 'refresh-failed') sdk.files.mockRejectedValue(Error('Current Files unavailable'));
        return { data: saved, error: null };
      }
      throw Error('Unexpected removal RPC ' + name);
    });
    const cohort = createFamilyPlannerCohort(repo, {
        completePlanner: true,
        expenseCommands: true,
        receiptCommands: true,
        expenseBundles: true,
        fileCommands: true,
        expenseFx: true,
        payments: true,
        application: app,
        source: () => sdk.source,
        reportError: () => {},
      }),
      release = cohort.install();
    try {
      await cohort.loadTrip(initial.scope.trip_id);
      const owner = currentPlannerBoundaryOwner()!,
        head = useTripStore.getState().familyCosts!,
        files = await sdk.files(),
        publishedFiles = useTripStore.getState().files,
        ws = await owner.expenseWorkspace!.open(initial.scope.trip_id);
      if (!ws.fx) throw Error('FX port missing');
      const draft = ws.fx.deleteForm({ snapshot: head.snapshot.expenses, expense_id: entry.state.id });
      if (mode === 'stale-head') {
        useTripStore.setState({ familyCosts: { ...head } });
        await expect(draft.review('direct')).rejects.toThrow();
        expect(sdk.rpc.mock.calls.some(([n]) => n === 'save_family_expense_fx_delete_v1')).toBe(false);
        return;
      }
      await draft.review(mode === 'propose' ? 'propose' : 'direct');
      expect(sdk.rpc.mock.calls.some(([n]) => n === 'save_family_expense_fx_delete_v1')).toBe(false);
      if (['lost-reply', 'refresh-failed', 'missing-payments'].includes(mode)) {
        await expect(draft.submit()).rejects.toThrow();
        expect(await offlineDb.mutationQueue.count()).toBe(1);
        expect(useTripStore.getState().familyCosts).toBe(head);
        if (mode !== 'missing-payments') {
          sdk.files.mockResolvedValue(files);
          ws.close();
          await expect(cohort.loadTrip(initial.scope.trip_id)).rejects.toMatchObject({ code: 'planner_local_work' });
          const recovery = currentPlannerBoundaryOwner()!.getProblem()?.taskRecovery;
          if (!recovery) throw Error('Missing retained removal recovery');
          const task = await recovery.inspect();
          if (!task) throw Error('Missing original removal task');
          expect(await task.check()).toBe('committed');
          expect(useTripStore.getState().familyCosts?.snapshot.payments).toEqual(head.snapshot.payments);
          expect(await offlineDb.mutationQueue.count()).toBe(0);
        }
      } else {
        expect((await draft.submit()).status).toBe(mode === 'propose' ? 'proposed' : 'committed');
        expect(
          useTripStore.getState().familyCosts?.snapshot.expenses.entries.some((e) => e.state.id === entry.state.id)
        ).toBe(mode === 'propose');
        expect(useTripStore.getState().familyCosts?.snapshot.expenses.receipts).toHaveLength(
          mode === 'propose' ? 1 : 0
        );
        expect(useTripStore.getState().familyCosts?.snapshot.payments).toEqual(head.snapshot.payments);
        expect(useTripStore.getState().files).toEqual(publishedFiles);
        expect(await offlineDb.mutationQueue.count()).toBe(0);
      }
      expect(sdk.rpc.mock.calls.filter(([n]) => n === 'save_family_expense_fx_delete_v1')).toHaveLength(1);
      const journal = originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
      if (mode === 'missing-payments') expect(journal?.expense_fx_deletions ?? []).toHaveLength(0);
      else expect(journal?.expense_fx_deletions[0]?.state).toBe(mode === 'propose' ? 'proposed' : 'committed');
    } finally {
      release();
    }
  }
);
