import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { syntheticExpenseFxCurrent } from '../../../tests/helpers/familyExpenseFx';
import { parseExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import {
  parseReceiptOriginal,
  parseReceiptReviewOriginal,
  type ReceiptContext,
  type ReceiptOutcome,
  type ReceiptProposal,
  type ReceiptReviewOutcome,
} from '@family/backend/lib/costs/receiptCommands';
import type { ReceiptRpc } from '@family/backend/supabase/receiptRpc';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/receiptCommandsSqlFixture.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { preserveReceiptDecision, receiptArchiveSnapshot } from './receiptArchive';
import { ReceiptCommandSession } from './receiptCommandSession';
import {
  assertReceiptCurrentPublication,
  projectReceiptExpenses,
  receiptFinancials,
} from './receiptCurrentPublication';
import { receiptQueue, type RetainedReceipt } from './receiptOriginal';
import { FamilyFrontendRepository, type FamilySession } from './repository';

const config = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', fxRead: vi.fn(), rpc: vi.fn(), client: {} }));
vi.mock('@family/backend/supabase/expenseFxRpc', async (imported) => ({ ...(await imported<object>()), expenseFxRpc: config.fxRead }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => auth() }));
let original: RetainedReceipt,
  context: ReceiptContext,
  detail: ReceiptProposal,
  repo: FamilyFrontendRepository,
  user: FamilySession,
  sid: string,
  native: number,
  active: boolean,
  stop: () => void,
  status: ReceiptOutcome['status'] | ReceiptReviewOutcome['status'];
const call = vi.fn<ReceiptRpc>(),
  publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn(),
  beforeRetain = vi.fn();
const prepareCurrent = vi.fn(), prepareFxCurrent = vi.fn();
const auth = async () => ({ user_id: user.userId, session_id: sid });
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const domains = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
const need = <T>(v: T | null | undefined): T => {
  if (v == null) throw Error('Missing fixture');
  return v;
};
function ack() {
  const p = original;
  if (p.format !== 'family.expense-receipt-intent.v1') return structuredClone(wire.review_ack);
  const c = p.command,
    changed = c.action === 'attach' ? c.observation.link === null : c.observation.link !== null;
  return {
    ...structuredClone(wire.ack),
    action: c.action,
    operation_id: c.operation_id,
    file_id: c.file_id,
    expense_id: c.expense_id,
    status,
    changed: status === 'committed' && changed,
    trip_revision_before: c.observation.trip_revision,
    trip_revision_after: status === 'committed' ? c.observation.trip_revision : null,
    expense_revision_before: c.observation.expense_revision,
    expense_revision_after:
      status === 'committed' ? String(BigInt(c.observation.expense_revision) + (changed ? 1n : 0n)) : null,
    receipt_state_sha256_after: status === 'committed' ? 'e'.repeat(64) : null,
    proposal_id: c.publication === 'propose' ? wire.proposal.proposal_id : null,
  };
}
function outcome() {
  if (original.format === 'family.expense-receipt-review-intent.v1')
    return {
      ...structuredClone(wire.review_outcome),
      status,
      current_scope: { ...original.command.scope, session_id: sid },
      acknowledgement: status === 'committed' ? ack() : null,
    };
  return {
    ...structuredClone(wire.outcome),
    operation_id: original.command.operation_id,
    expense_id: original.command.expense_id,
    current_scope: { ...original.command.scope, session_id: sid },
    status,
    acknowledgement:
      status === 'unknown' || (status === 'cancelled' && original.command.publication === 'direct') ? null : ack(),
  };
}
function snapshot() {
  const reviewing = original.format === 'family.expense-receipt-review-intent.v1';
  const c = original.format === 'family.expense-receipt-review-intent.v1' ? original.proposal.original : original.command;
  const e = structuredClone(wire.proposal.current_state.expense);
  e.total_minor = '1001';
  e.payers[0].amount_minor = '1001';
  e.shares[0].effective_minor = '1001';
  e.expense_revision = reviewing
    ? '8'
    : status === 'committed'
      ? need((ack() as ReturnType<typeof ack> & { expense_revision_after: string }).expense_revision_after)
      : c.observation.expense_revision;
  const linked = reviewing ? false : status === 'committed' ? c.action === 'attach' : c.observation.link !== null;
  return parseExpenseReceiptSnapshot({
    format: 'family.expense-snapshot.v2',
    scope: { ...original.command.scope, session_id: sid },
    trip_revision: c.observation.trip_revision,
    collection_revision: '90',
    trip_currency_code: 'USD',
    complete: true,
    admission: { commands: false, native_controls: false },
    counts: { expenses: 1, shares: 1, payers: 1, items: 0, item_participants: 0, receipts: linked ? 1 : 0 },
    entries: [{ state: e, created_at: '2026-01-01T00:00:00.000000Z' }],
    receipts: linked
      ? [{ expense_id: c.expense_id, file_id: c.file_id, attached_at: '2026-01-02T00:00:00.000000Z' }]
      : [],
  });
}
function files() {
  const id = need(repo.knownViews()).ids.register('file', context.file_id);
  return [
    {
      id,
      trip_id: native,
      filename: 'synthetic/receipt.pdf',
      original_name: 'receipt.pdf',
      mime_type: 'application/pdf',
      file_size: 32,
      url: `/api/family/files/${id}/open`,
    },
  ];
}
async function retain() {
  await receiptQueue.retain(captureWriteSession(), original, native);
  return need(await row());
}
function engine(
  options: { fx?: boolean; observed?: boolean; cold?: boolean; expected?: Awaited<ReturnType<typeof retain>>; refresh?: boolean } = {}
) {
  return new ReceiptCommandSession(
    repo,
    {
      source: () => config.source,
      disposed: () => !active,
      beforeRetain,
      expenseFx: options.fx,
      prepareFxCurrent: options.refresh === false ? undefined : prepareFxCurrent,
      ...(options.refresh === false ? {} : { prepareCurrent }),
    },
    original,
    {
      call,
      auth,
      cold: options.cold,
      expected: options.expected,
      ...(options.observed === false
        ? {}
        : { observed: original.format === 'family.expense-receipt-intent.v1' ? context : detail }),
    }
  );
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION', 'local-original-v1');
  config.source = 'http://127.0.0.1:58071';
  active = true;
  status = 'unknown';
  original = parseReceiptOriginal({
    format: 'family.expense-receipt-intent.v1',
    source_url: config.source,
    command: wire.original,
  });
  context = {
    ...structuredClone(wire.context),
    admission: { dispatch: true, native_controls: true },
  } as ReceiptContext;
  detail = {
    ...structuredClone(wire.proposal),
    native_controls: true,
    admission: { dispatch: true, native_controls: true },
  } as ReceiptProposal;
  const s = original.command.scope;
  sid = s.session_id;
  user = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic receipt',
      email: 'receipt@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ source: config.source, userId: user.userId, familyId: user.familyId, personId: user.personId })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
  publish.mockReset();
  complete.mockReset();
  discard.mockReset();
  beforeRetain.mockReset();
  config.fxRead.mockReset().mockImplementation(async () => syntheticExpenseFxCurrent(snapshot()));
  prepareFxCurrent.mockReset().mockImplementation(async (_current, guard) => { await guard.check(); return { publish, complete, discard }; });
  prepareCurrent.mockReset().mockImplementation(async (_s, _o, guard) => {
    await guard.check();
    return { publish, complete, discard };
  });
  call.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_receipt_link_context_v1') return context;
    if (name === 'get_family_receipt_link_proposal_v1') return detail;
    if (name === 'get_family_expense_snapshot_v2') return snapshot();
    if (name === 'save_family_receipt_link_command_v1') {
      status =
        original.format === 'family.expense-receipt-intent.v1' && original.command.publication === 'propose'
          ? 'proposed'
          : 'committed';
      return ack();
    }
    if (name === 'review_family_receipt_link_command_v1') {
      status = 'committed';
      return ack();
    }
    if ('p_cancel' in args && args.p_cancel && status === 'unknown') status = 'cancelled';
    return outcome();
  });
  config.rpc.mockReset().mockImplementation(async (n, a) => ({ data: await call(n, a), error: null }));
  config.client = { rpc: config.rpc };
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
it('retains before save, publishes complete v2 data and archives only after publication', async () => {
  call.mockImplementationOnce(async () => {
    expect(await row()).toBeDefined();
    return outcome();
  });
  publish.mockImplementation(() => {
    expect(complete).not.toHaveBeenCalled();
  });
  const result = await engine().submit();
  expect(result.status).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual([
    'get_family_receipt_link_outcome_v1',
    'get_family_receipt_link_context_v1',
    'save_family_receipt_link_command_v1',
    'get_family_expense_snapshot_v2',
  ]);
  expect(prepareCurrent.mock.calls[0][0].format).toBe('family.expense-snapshot.v2');
  expect(publish).toHaveBeenCalledOnce();
  expect(complete).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
  expect((await domains())?.receipt_commands[0].state).toBe('committed');
});
it('refuses closed admission before a fabricated row or dispatch', async () => {
  context.admission = { dispatch: false, native_controls: false };
  await expect(engine().submit()).rejects.toThrow('not admitted');
  expect(await row()).toBeUndefined();
  expect(call).not.toHaveBeenCalled();
});
it('an unknown original is inspected, then only an explicit same-sign-in retry can send it', async () => {
  const expected = await retain(),
    runtime = engine({ observed: false, expected });
  expect((await runtime.reconcile()).status).toBe('unknown');
  expect(await row()).toEqual(expected);
  expect(publish).not.toHaveBeenCalled();
  expect((await runtime.retry()).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_receipt_link_command_v1')).toHaveLength(1);
});
it('a plain second submit inspects retained work instead of repeating a save', async () => {
  const expected = await retain();
  expect((await engine({ expected }).submit()).status).toBe('unknown');
  expect(call.mock.calls.every((c) => c[0] === 'get_family_receipt_link_outcome_v1')).toBe(true);
});
it('a failed current read keeps the original until a later complete publication', async () => {
  call.mockImplementationOnce(async () => outcome());
  prepareCurrent.mockRejectedValueOnce(Error('Complete read failed'));
  await expect(engine().submit()).rejects.toThrow('Complete read failed');
  const expected = need(await row());
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  expect((await engine({ observed: false, expected }).reconcile()).status).toBe('committed');
  expect(call.mock.calls.filter((c) => c[0] === 'save_family_receipt_link_command_v1')).toHaveLength(1);
});
it('a failed publication discards its staged generation and keeps the original', async () => {
  publish.mockImplementationOnce(() => {
    throw Error('Publication failed');
  });
  await expect(engine().submit()).rejects.toThrow('Publication failed');
  expect(await row()).toBeDefined();
  expect(discard).toHaveBeenCalledOnce();
  expect(complete).not.toHaveBeenCalled();
});
it('refuses missing publication support after authoritative acceptance', async () => {
  await expect(engine({ refresh: false }).submit()).rejects.toThrow('Complete current Trip');
  expect(await row()).toBeDefined();
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
});
it('durable cancellation survives a lost reply and successor cold recovery', async () => {
  const expected = await retain();
  call.mockRejectedValueOnce(Error('Lost cancellation reply'));
  await expect(engine({ expected }).reconcile(true)).rejects.toThrow('Lost cancellation reply');
  expect((await domains())?.receipt_commands[0].state).toBe('pending');
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  expect((await engine({ expected, cold: true, observed: false }).reconcile(true)).status).toBe('cancelled');
  expect(await row()).toBeUndefined();
  expect((await domains())?.receipt_commands[0].state).toBe('cancelled');
  expect(call.mock.calls.every((c) => c[0] !== 'save_family_receipt_link_command_v1')).toBe(true);
});
it('a successor can inspect but cannot dispatch the predecessor original', async () => {
  const expected = await retain();
  sid = crypto.randomUUID();
  expect((await engine({ expected }).reconcile()).status).toBe('unknown');
  await expect(engine({ expected }).retry()).rejects.toThrow();
  expect(call.mock.calls.every((c) => c[0] === 'get_family_receipt_link_outcome_v1')).toBe(true);
});
it('restores independent reviewer acceptance without re-reviewing', async () => {
  original = parseReceiptReviewOriginal({
    format: 'family.expense-receipt-review-intent.v1',
    source_url: config.source,
    command: wire.review_original,
    proposal: detail,
  });
  const expected = await retain();
  status = 'committed';
  expect((await engine({ expected, observed: false }).reconcile()).status).toBe('committed');
  expect((await domains())?.receipt_reviews[0].state).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual([
    'get_family_receipt_link_review_outcome_v1',
    'get_family_expense_snapshot_v2',
  ]);
});
it('an unreceived reviewer cancellation never decides or withdraws its author proposal', async () => {
  original = parseReceiptReviewOriginal({
    format: 'family.expense-receipt-review-intent.v1',
    source_url: config.source,
    command: wire.review_original,
    proposal: detail,
  });
  const expected = await retain();
  expect((await engine({ expected }).reconcile(true)).status).toBe('cancelled');
  expect((await domains())?.receipt_reviews[0].state).toBe('cancelled');
  expect(call.mock.calls.map((c) => c[0])).toEqual([
    'get_family_receipt_link_review_outcome_v1',
    'get_family_expense_snapshot_v2',
  ]);
});
it('rejects a stale current context before a save and preserves the exact command', async () => {
  call
    .mockImplementationOnce(async () => outcome())
    .mockImplementationOnce(async () => ({
      ...context,
      observation: { ...context.observation, expense_revision: '99' },
    }));
  await expect(engine().submit()).rejects.toThrow();
  expect((await row())?.body).toEqual(original);
  expect(call.mock.calls.some((c) => c[0] === 'save_family_receipt_link_command_v1')).toBe(false);
});
it.each(['v1', 'missing-link', 'old-revision'] as const)(
  'refuses %s current data before any publication',
  async (mode) => {
    const expected = await retain();
    status = 'committed';
    const s = structuredClone(snapshot());
    if (mode === 'missing-link') {
      s.receipts = [];
      s.counts.receipts = 0;
    }
    if (mode === 'old-revision') s.entries[0].state.expense_revision = original.command.scope.version.toString();
    call
      .mockImplementationOnce(async () => outcome())
      .mockImplementationOnce(async () => (mode === 'v1' ? receiptFinancials(s) : s));
    await expect(engine({ expected }).reconcile()).rejects.toThrow();
    expect(await row()).toEqual(expected);
    expect(publish).not.toHaveBeenCalled();
  }
);
it.each(['source', 'person', 'session', 'trip', 'database'] as const)(
  'refuses stale receipt acceptance after %s drift',
  async (kind) => {
    const expected = await retain();
    call.mockImplementationOnce(async () => {
      if (kind === 'source') config.source = 'https://other.invalid';
      if (kind === 'person') user.personId = crypto.randomUUID();
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
      if (kind === 'database') invalidateOfflineSession();
      return outcome();
    });
    await expect(engine({ expected }).reconcile()).rejects.toThrow();
    expect(await row()).toEqual(expected);
    expect(publish).not.toHaveBeenCalled();
  }
);
it('publishes every receipt against current protected file metadata and rejects incomplete or foreign files', async () => {
  status = 'committed';
  const s = snapshot(),
    views = await repo.views(),
    f = files(),
    budgetItems = projectReceiptExpenses(s, views, f);
  const bundle = {
    familyExpenseSnapshot: s,
    files: f,
    budgetItems,
    trip: { id: native, currency: 'USD', family_calendar: { trip_revision: s.trip_revision } },
  };
  expect(assertReceiptCurrentPublication(s, bundle, views)).toEqual(s);
  expect(budgetItems[0].receipts).toHaveLength(1);
  expect(() => projectReceiptExpenses(s, views, [])).toThrow();
  expect(() => projectReceiptExpenses(s, views, [{ ...f[0], trip_id: native + 1 }])).toThrow();
  expect(() => projectReceiptExpenses(s, views, [{ ...f[0], url: 'https://external.invalid/receipt' }])).toThrow();
  expect(() => projectReceiptExpenses(s, views, [f[0], f[0]])).toThrow();
  expect(() =>
    assertReceiptCurrentPublication(
      s,
      { ...bundle, budgetItems: budgetItems.map((r) => ({ ...r, receipts: [] })) },
      views
    )
  ).toThrow();
});
it('a pending proposal withdrawal stays held even after receiving its proposed acknowledgement', async () => {
  const p = structuredClone(parseReceiptOriginal(original));
  p.command.publication = 'propose';
  original = parseReceiptOriginal(p);
  context = { ...context };
  const expected = await retain();
  status = 'proposed';
  await engine({ expected }).reconcile();
  const owner = captureWriteSession(),
    before = await receiptArchiveSnapshot(owner),
    entry = need(before.entries[0]);
  await preserveReceiptDecision(owner, before, entry.row, null);
  publish.mockClear();
  await expect(engine({ expected, observed: false }).reconcile()).rejects.toThrow('still pending');
  expect((await domains())?.receipt_commands[0].state).toBe('pending');
  expect(publish).not.toHaveBeenCalled();
});

it('dispatches only the captured reviewer original after current independent admission', async () => {
  original = parseReceiptReviewOriginal({
    format: 'family.expense-receipt-review-intent.v1',
    source_url: config.source,
    command: wire.review_original,
    proposal: detail,
  });
  expect((await engine().submit()).status).toBe('committed');
  expect(call.mock.calls.map((c) => c[0])).toEqual([
    'get_family_receipt_link_review_outcome_v1',
    'get_family_receipt_link_proposal_v1',
    'review_family_receipt_link_command_v1',
    'get_family_expense_snapshot_v2',
  ]);
  expect((await domains())?.receipt_reviews[0].state).toBe('committed');
});

it.each(['author', 'review'] as const)('old receipt %s inspects complete v3 without replaying its command', async (kind) => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  if (kind === 'review') original = parseReceiptReviewOriginal({ format: 'family.expense-receipt-review-intent.v1', source_url: config.source, command: wire.review_original, proposal: detail });
  status = 'committed';
  const expected = await retain(), before = structuredClone(expected), full = syntheticExpenseFxCurrent(snapshot());
  sid = crypto.randomUUID();
  const result = await engine({ fx: true, observed: false, expected, cold: true }).reconcile();
  expect(result.status).toBe('committed');
  expect(result.status !== 'none' && result.snapshot?.format).toBe('family.expense-snapshot.v3');
  expect(prepareFxCurrent.mock.calls[0][0].entries.map((e: any) => e.fx)).toEqual(full.entries.map(e => e.fx));
  expect(prepareCurrent).not.toHaveBeenCalled();
  expect(call.mock.calls.some(([n]) => ['get_family_expense_snapshot_v2', 'save_family_receipt_link_command_v1', 'review_family_receipt_link_command_v1'].includes(n))).toBe(false);
  expect(config.fxRead).toHaveBeenCalledExactlyOnceWith('get_family_expense_snapshot_v3', { p_trip_id: original.command.scope.trip_id });
  expect(await row()).toBeUndefined();
  const journal = await domains();
  expect((kind === 'review' ? journal!.receipt_reviews : journal!.receipt_commands)[0].row).toEqual(before);
});
it.each(['older-read', 'missing-fact', 'missing-publisher', 'staging-failed'] as const)('retains old receipt work on %s in an FX cohort', async (mode) => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1'); status = 'committed';
  const expected = await retain();
  if (mode === 'older-read') config.fxRead.mockResolvedValue(snapshot());
  if (mode === 'missing-fact') { const bad = structuredClone(syntheticExpenseFxCurrent(snapshot())) as any; delete bad.entries[0].fx; config.fxRead.mockResolvedValue(bad); }
  if (mode === 'staging-failed') prepareFxCurrent.mockRejectedValue(Error('Full v3 staging refused'));
  await expect(engine({ fx: true, observed: false, expected, refresh: mode !== 'missing-publisher' }).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected);
  expect(prepareCurrent).not.toHaveBeenCalled(); expect(publish).not.toHaveBeenCalled();
  expect(call.mock.calls.some(([n]) => n === 'get_family_expense_snapshot_v2')).toBe(false);
});

it.each(['author', 'review'] as const)('ordinary startup routes an old receipt %s to the full v3 publisher', async (kind) => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  if (kind === 'review') original = parseReceiptReviewOriginal({ format: 'family.expense-receipt-review-intent.v1', source_url: config.source, command: wire.review_original, proposal: detail });
  status = 'committed'; const expected = await retain();
  const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source, current: () => active, expenseCommands: true, receiptCommands: true, expenseFx: true,
    prepareFinancialReceipt: (s, g) => prepareCurrent(s, null, g), prepareFinancialFxCurrent: (s, g) => prepareFxCurrent(s, g),
  });
  const task = need(await recovery.inspect());
  expect(await task.check()).toBe('committed');
  expect(prepareFxCurrent.mock.calls[0][0].format).toBe('family.expense-snapshot.v3');
  expect(prepareCurrent).not.toHaveBeenCalled(); expect(await row()).toBeUndefined();
  const journal = await domains();
  expect((kind === 'review' ? journal!.receipt_reviews : journal!.receipt_commands)[0].row).toEqual(expected);
});
