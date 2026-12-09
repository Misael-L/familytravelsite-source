import type { ExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { recoveryEnglish } from '../../../tests/helpers/recoveryText';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { expenseFxArchiveSnapshot, preserveExpenseFxDecision } from './expenseFxArchive';
import { ExpenseFxCommandSession } from './expenseFxCommandSession';
import { checkedExpenseFxCurrent } from './expenseFxCurrent';
import {
  expenseFxOriginalDomain,
  expenseFxQueue,
  parseRetainedExpenseFx,
  type RetainedExpenseFx,
} from './expenseFxOriginal';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { activateFamilyFrontend } from './runtime';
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
const records: Record<string, any> = process.env.FAMILY_FX_SESSION_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_SESSION_SQL_FIXTURE, 'utf8')).records
  : wire.records;
const dialects = ['save', 'delete', 'save-review', 'delete-review'] as const;
type Dialect = (typeof dialects)[number];
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  repo: Awaited<ReturnType<typeof familyImportFixture>>['repo'];
let original: RetainedExpenseFx,
  native: number,
  sid: string,
  active: boolean,
  access: any,
  final: any,
  current: any,
  prefix: string,
  unknown: boolean;
const call = vi.fn<ExpenseFxRpc>(),
  readCurrent = vi.fn(),
  publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn(),
  prepareCurrent = vi.fn(),
  beforeRetain = vi.fn();
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const domains = async () => originalCommandDomains(await offlineDb.syncMeta.get(KEY));
const need = <T>(v: T | null | undefined): T => {
  if (v == null) throw Error('missing fixture');
  return v;
};
async function select(dialect: Dialect, label = 'approved') {
  const del = dialect.startsWith('delete'),
    review = dialect.endsWith('review');
  prefix = review ? `${del ? 'delete' : 'save'}_${label}` : `direct_${dialect}`;
  original = parseRetainedExpenseFx({
    format: review
      ? del
        ? 'family.expense-fx-delete-review-intent.v1'
        : 'family.expense-fx-review-intent.v1'
      : del
        ? 'family.expense-fx-delete-intent.v1'
        : 'family.expense-fx-intent.v1',
    source_url: config.source,
    command: records[`${prefix}_${review ? 'review' : 'command'}`],
    ...(review ? { proposal: records[`${prefix}_detail`].payload } : {}),
  });
  access = structuredClone(records[`${prefix}_${review ? 'detail' : 'access'}`]);
  final = structuredClone(records[`${prefix}_outcome`]);
  current = structuredClone(records[`${prefix}_snapshot`]);
  const s = original.command.scope;
  sid = s.session_id;
  const owner = {
    format: 'family.native-owner.v1' as const,
    source: config.source,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27498,
  };
  if (fixture) await fixture.switchTo(owner);
  else fixture = await familyImportFixture(owner);
  repo = fixture.repo;
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
}
function result() {
  return {
    ...structuredClone(final),
    current_scope: { ...original.command.scope, session_id: sid },
    ...(unknown ? { status: 'unknown', acknowledgement: null } : {}),
  };
}
function snapshot() {
  return { ...structuredClone(current), scope: { ...original.command.scope, session_id: sid } };
}
async function handle(name: string, args: any) {
  if (name.includes('snapshot')) return snapshot();
  if (name.includes('outcome')) return result();
  if (name.includes('proposals')) return records[`${prefix}_list`];
  if (name.includes('context') || name.includes('proposal_v1')) return structuredClone(access);
  if (name.startsWith('save_') || name.startsWith('review_')) {
    expect(await row()).toBeDefined();
    unknown = false;
    return records[`${prefix}_ack`];
  }
  throw Error('unexpected RPC ' + name);
}
const engine = (
  options: {
    expected?: Awaited<ReturnType<typeof row>>;
    cold?: boolean;
    observed?: boolean;
    publication?: boolean;
    recoverAuthor?: () => Promise<RetainedExpenseFx>;
  } = {}
) =>
  new ExpenseFxCommandSession(
    repo,
    {
      source: () => config.source,
      disposed: () => !active,
      beforeRetain,
      prepareCurrent: options.publication === false ? undefined : prepareCurrent,
    },
    original,
    {
      call,
      auth: () => config.auth(),
      readCurrent,
      ...(options.expected ? { expected: options.expected } : {}),
      cold: options.cold,
      recoverAuthor: options.recoverAuthor,
      observed: options.observed ? access : undefined,
    }
  );
async function retain() {
  await expenseFxQueue.retain(captureWriteSession(), original, native);
  return need(await row());
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  for (const [key, value] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(key, value);
  config.source = 'http://127.0.0.1:58071';
  config.native = false;
  active = true;
  unknown = false;
  fixture = undefined as never;
  await select('save');
  call.mockReset().mockImplementation((name, args) => handle(name, args));
  config.auth
    .mockReset()
    .mockImplementation(async () => ({ user_id: original.command.scope.user_id, session_id: sid }));
  config.rpc.mockReset().mockImplementation(async (name, args) => ({ data: await call(name, args), error: null }));
  config.client = { rpc: config.rpc };
  readCurrent.mockReset().mockImplementation(async () => snapshot());
  publish.mockReset();
  complete.mockReset();
  discard.mockReset().mockResolvedValue(undefined);
  beforeRetain.mockReset().mockResolvedValue(undefined);
  prepareCurrent.mockReset().mockImplementation(async (_current, _outcome, guard) => {
    await guard.check();
    return { publish, complete, discard };
  });
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
it.each(dialects)(
  'submits exact %s bytes only after retaining, then publishes complete v3 before archival',
  async (dialect) => {
    await select(dialect);
    unknown = true;
    publish.mockImplementation(() => {
      expect(offlineDb.isOpen()).toBe(true);
    });
    const e = engine({ observed: true }),
      r = await e.submit();
    expect(r.status).toBe('committed');
    expect(await row()).toBeUndefined();
    expect(publish).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    const journal = (await domains())![expenseFxOriginalDomain(original)][0];
    expect(journal.row.body).toEqual(original);
    expect(journal.state).toBe('committed');
    const sends = call.mock.calls.filter(([n]) => n.startsWith('save_') || n.startsWith('review_'));
    expect(sends).toHaveLength(1);
    expect(sends[0][1]).toEqual({ p_command: original.command });
    expect(prepareCurrent.mock.calls[0][0].format).toBe('family.expense-snapshot.v3');
  }
);
it.each(dialects)('cold successor recovery of %s never resends the original', async (dialect) => {
  await select(dialect);
  const expected = await retain();
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  const e = engine({ expected, cold: true });
  expect((await e.reconcile()).status).toBe('committed');
  expect(call.mock.calls.every(([n]) => n.includes('outcome'))).toBe(true);
  expect(await row()).toBeUndefined();
  await expect(e.retry()).rejects.toThrow();
});
it.each(dialects)('unknown %s inspection stays retained until an explicit same-sign-in retry', async (dialect) => {
  await select(dialect);
  unknown = true;
  const expected = await retain(),
    e = engine({ expected });
  expect((await e.submit()).status).toBe('unknown');
  expect(publish).not.toHaveBeenCalled();
  expect(call.mock.calls.filter(([n]) => n.startsWith('save_') || n.startsWith('review_'))).toHaveLength(0);
  expect((await e.retry()).status).toBe('committed');
  expect(await row()).toBeUndefined();
});
it.each(dialects)('keeps %s acceptance recoverable when complete current publication fails', async (dialect) => {
  await select(dialect);
  unknown = true;
  prepareCurrent.mockRejectedValueOnce(Error('incomplete Trip'));
  const e = engine({ observed: true });
  await expect(e.submit()).rejects.toThrow();
  expect(await row()).toBeDefined();
  expect(complete).not.toHaveBeenCalled();
  const sends = call.mock.calls.filter(([n]) => n.startsWith('save_') || n.startsWith('review_')).length;
  expect((await e.reconcile()).status).toBe('committed');
  expect(await row()).toBeUndefined();
  expect(call.mock.calls.filter(([n]) => n.startsWith('save_') || n.startsWith('review_'))).toHaveLength(sends);
});
it.each(['closed', 'native', 'disposed', 'source', 'trip', 'session', 'body', 'other-work', 'import'] as const)(
  'refuses %s before dispatch',
  async (kind) => {
    unknown = true;
    const e = engine({ observed: true });
    if (kind === 'closed') access.admission.commands = false;
    if (kind === 'native') config.native = true;
    if (kind === 'disposed') active = false;
    if (kind === 'source') config.source = 'https://other.invalid';
    if (kind === 'trip') useTripStore.setState({ trip: null });
    if (kind === 'session') sid = crypto.randomUUID();
    if (kind === 'body') {
      const r = await retain();
      const bad = structuredClone(r);
      (bad.body as any).command.context.desired.name = 'Mutated';
      await offlineDb.mutationQueue.put(bad);
    }
    if (kind === 'other-work')
      await offlineDb.mutationQueue.add({
        id: crypto.randomUUID(),
        tripId: native,
        url: `/trips/${native}/todo`,
        body: {},
        status: 'pending',
        method: 'POST',
        attempts: 0,
        schemaVersion: 2,
        createdAt: 1,
      } as never);
    if (kind === 'import')
      await offlineDb.importFiles.add({ jobId: 'import', fileName: 'original', createdAt: 1 } as never);
    await expect(e.submit()).rejects.toThrow();
    expect(call.mock.calls.filter(([n]) => n.startsWith('save_') || n.startsWith('review_'))).toHaveLength(0);
  }
);
it.each([
  'v2',
  'old-collection',
  'wrong-money',
  'wrong-fx',
  'wrong-scope',
  'wrong-receipts',
  'missing-current',
] as const)('refuses %s current evidence and preserves the accepted original', async (kind) => {
  const expected = await retain();
  if (kind === 'v2') current.format = 'family.expense-snapshot.v2';
  if (kind === 'old-collection') current.collection_revision = '0';
  if (kind === 'wrong-money')
    current.entries.find((e: any) => e.state.id === (original.command as any).expense_id).state.name = 'Wrong';
  if (kind === 'wrong-fx')
    current.entries.find((e: any) => e.state.id === (original.command as any).expense_id).fx.recorded_at =
      '2020-01-01T00:00:00Z';
  if (kind === 'wrong-scope')
    readCurrent.mockImplementation(async () => ({
      ...snapshot(),
      scope: { ...snapshot().scope, session_id: crypto.randomUUID() },
    }));
  if (kind === 'wrong-receipts') {
    current.receipts = [];
    current.counts.receipts = 1;
  }
  if (kind === 'missing-current') {
    const id = (original.command as any).expense_id;
    current.entries = current.entries.filter((e: any) => e.state.id !== id);
    current.counts.expenses--;
    current.counts.fx_facts--;
    current.counts.payers--;
    current.counts.shares--;
  }
  await expect(engine({ expected }).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected);
  expect(publish).not.toHaveBeenCalled();
});
it.each(['prepare', 'publish', 'after-publish'] as const)(
  'discards staged publication and preserves original when context changes at %s',
  async (phase) => {
    const expected = await retain();
    if (phase === 'prepare')
      prepareCurrent.mockImplementation(async () => {
        invalidateOfflineSession();
        return { publish, complete, discard };
      });
    if (phase === 'publish')
      publish.mockImplementation(() => {
        active = false;
      });
    if (phase === 'after-publish') {
      let seen = false;
      config.auth.mockImplementation(async () => {
        if (publish.mock.calls.length && !seen) {
          seen = true;
          sid = crypto.randomUUID();
        }
        return { user_id: original.command.scope.user_id, session_id: sid };
      });
    }
    await expect(engine({ expected }).reconcile()).rejects.toThrow();
    expect(await row()).toEqual(expected);
    expect(discard).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
  }
);
it('cancellation is persisted before a successor RPC and is recoverable after a lost reply', async () => {
  await select('save-review', 'cancelled');
  unknown = false;
  const expected = await retain();
  sid = crypto.randomUUID();
  let first = true;
  call.mockImplementation(async (name, args) => {
    expect((await domains())!.expense_fx_reviews[0].state).toBe('pending');
    expect((args as any).p_cancel).toBe(true);
    if (first) {
      first = false;
      throw Error('lost reply');
    }
    return result();
  });
  const e = engine({ expected });
  await expect(e.reconcile(true)).rejects.toThrow();
  expect(await row()).toEqual(expected);
  expect((await e.reconcile(true)).status).toBe('cancelled');
  expect(await row()).toBeUndefined();
});
it('the same action coalesces and a competing cancellation cannot race a submission', async () => {
  unknown = true;
  const e = engine({ observed: true }),
    a = e.submit(),
    b = e.submit();
  expect(a).toBe(b);
  await expect(e.reconcile(true)).rejects.toThrow();
  await a;
});
it('missing complete-current staging never retires a confirmed original', async () => {
  const expected = await retain();
  await expect(engine({ expected, publication: false }).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected);
});
it.each(dialects)(
  'authenticated workspace observes, prepares and dispatches %s through the durable runtime',
  async (dialect) => {
    await select(dialect);
    unknown = true;
    const workspace = await createAuthenticatedExpenseFxWorkspace(repo, native, {
      source: () => config.source,
      disposed: () => !active,
      prepareCurrent,
    });
    let p: RetainedExpenseFx;
    if (dialect === 'save') {
      const c = (original as any).command;
      const a = await workspace.observe({
        expense_id: c.expense_id,
        desired: c.context.desired,
        selection: c.context.selection,
        file_ids: c.context.receipt_files.map((f: any) => f.file_id),
      });
      p = workspace.prepare(a, { operation_id: c.operation_id, publication: c.publication });
    } else if (dialect === 'delete') {
      const c = (original as any).command;
      const a = await workspace.deletion.observe(c.expense_id);
      p = workspace.deletion.prepare(a, { operation_id: c.operation_id, publication: c.publication });
    } else {
      const c = (original as any).command,
        review = dialect === 'delete-review' ? workspace.deletionReviews : workspace.reviews;
      const a = await review.detail(c.proposal_id);
      p = review.prepare(a, { operation_id: c.operation_id, accept: c.accept, note: c.note });
    }
    expect(p).toEqual(original);
    expect((await workspace.command(p, 'submit')).status).toBe('committed');
    expect(await row()).toBeUndefined();
  }
);
it.each(dialects)(
  'startup discovers %s without network writes and a successor only checks its result',
  async (dialect) => {
    await select(dialect);
    const expected = await retain();
    sid = crypto.randomUUID();
    useTripStore.setState({ trip: null });
    const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
      source: () => config.source,
      current: () => active,
      expenseFx: true,
      prepareFinancialFx: prepareCurrent,
    });
    const task = need(await recovery.inspect());
    expect(config.rpc).not.toHaveBeenCalled();
    expect(task.domain).toBe('expense');
    expect(recoveryEnglish(task.settlementMessage?.('cancelled'))).toContain('cancelled');
    expect(await task.retry()).toBe('committed');
    expect(await row()).toBeUndefined();
    expect(call.mock.calls.every(([n]) => n.includes('outcome') || n.includes('snapshot'))).toBe(true);
    expect((await domains())![expenseFxOriginalDomain(original)][0].row).toEqual(expected);
  }
);
it('read-only startup does not create authenticated FX clients or issue RPC calls', async () => {
  await retain();
  const release = installReadOnlySession();
  try {
    const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
      source: () => config.source,
      current: () => active,
      expenseFx: true,
      prepareFinancialFx: prepareCurrent,
    });
    expect(await recovery.inspect()).toBeNull();
    expect(config.rpc).not.toHaveBeenCalled();
  } finally {
    release();
  }
});

it('accepts a later complete v3 state after the saved expense was legitimately deleted', () => {
  const later = { ...structuredClone(records.direct_delete_snapshot), scope: original.command.scope };
  const c = checkedExpenseFxCurrent(later, records.direct_save_outcome, original, original.command.scope);
  expect(c.entries.some((e) => e.state.id === (original.command as { expense_id: string }).expense_id)).toBe(false);
});
it('a native host can inspect retained work while dispatch remains closed', async () => {
  const expected = await retain();
  config.native = true;
  expect((await engine({ expected }).reconcile()).status).toBe('committed');
  expect(call.mock.calls.every(([name]) => name.includes('outcome'))).toBe(true);
});
it('closed FX qualification refuses the workspace before Auth or RPC work', async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await expect(
    createAuthenticatedExpenseFxWorkspace(repo, native, {
      source: () => config.source,
      disposed: () => !active,
      prepareCurrent,
    })
  ).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
});
it.each(['save', 'delete'] as const)(
  'discovers an archived %s proposal and persists withdrawal before its request',
  async (dialect) => {
    await select(`${dialect}-review` as Dialect, 'withdrawn');
    const key = `${dialect}_withdrawn`,
      c = records[`${key}_author_command`];
    original = parseRetainedExpenseFx({
      format: dialect === 'save' ? 'family.expense-fx-intent.v1' : 'family.expense-fx-delete-intent.v1',
      source_url: config.source,
      command: c,
    });
    await fixture.switchTo({
      format: 'family.native-owner.v1',
      source: config.source,
      user_id: c.scope.user_id,
      person_id: c.scope.person_id,
      family_id: c.scope.family_id,
      native_user: 27498,
    });
    await repo.session();
    native = (await repo.views()).ids.register('trip', c.scope.trip_id);
    useTripStore.setState({ trip: null });
    sid = crypto.randomUUID();
    final = structuredClone(records[`${key}_author_outcome`]);
    current = structuredClone(records[`${key}_author_snapshot`]);
    unknown = false;
    const r = await retain(),
      owner = captureWriteSession();
    await preserveExpenseFxDecision(owner, await expenseFxArchiveSnapshot(owner), r, records[`${key}_author_proposed`]);
    const recovery = createPlannerCommandRecovery(repo, c.scope.trip_id, {
      source: () => config.source,
      current: () => active,
      expenseFx: true,
      prepareFinancialFx: prepareCurrent,
    });
    const task = need(await recovery.inspect());
    expect(await row()).toBeUndefined();
    call.mockImplementation(async (name, args) => {
      if (name.includes('snapshot')) return snapshot();
      expect((await domains())![expenseFxOriginalDomain(original)][0].state).toBe('pending');
      expect((args as { p_cancel: boolean }).p_cancel).toBe(true);
      return result();
    });
    const decision = await need(task.creation).prepare();
    expect(await decision.cancel()).toBe('cancelled');
    expect((await domains())![expenseFxOriginalDomain(original)][0].state).toBe('cancelled');
  }
);

it('refuses an initial native submission without retaining or sending a new command', async () => {
  config.native = true;
  unknown = true;
  await expect(engine({ observed: true }).submit()).rejects.toThrow();
  expect(await row()).toBeUndefined();
  expect(call).not.toHaveBeenCalled();
});
it('a concurrent Trip command prevents publication and keeps both originals', async () => {
  const expected = await retain(),
    id = crypto.randomUUID();
  prepareCurrent.mockImplementation(async () => {
    await offlineDb.mutationQueue.add({
      id,
      tripId: native,
      url: `/trips/${native}/todo`,
      body: {},
      status: 'pending',
      method: 'POST',
      attempts: 0,
      schemaVersion: 2,
      createdAt: 1,
    } as never);
    return { publish, complete, discard };
  });
  await expect(engine({ expected }).reconcile()).rejects.toThrow();
  expect(await row()).toEqual(expected);
  expect(await offlineDb.mutationQueue.get(id)).toBeDefined();
  expect(publish).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
});
it.each(['money', 'fx'] as const)(
  'a newer cohort cannot disguise changed %s bytes at the same independent revision',
  async (component) => {
    const expected = await retain(),
      entry = current.entries.find((e: any) => e.state.id === (original.command as { expense_id: string }).expense_id);
    current.collection_revision = (BigInt(current.collection_revision) + 1n).toString();
    if (component === 'money') entry.state.name = 'Other money bytes';
    else entry.fx.recorded_at = '2020-01-01T00:00:00Z';
    await expect(engine({ expected }).reconcile()).rejects.toThrow();
    expect(await row()).toEqual(expected);
    expect(publish).not.toHaveBeenCalled();
  }
);
it('a changed publication row is refused without normalizing or removing it', async () => {
  const expected = await retain();
  prepareCurrent.mockImplementation(async () => {
    await offlineDb.mutationQueue.update(expected.id, { lastError: 'Changed in another tab' });
    return { publish, complete, discard };
  });
  await expect(engine({ expected }).reconcile()).rejects.toThrow();
  expect((await row())?.lastError).toBe('Changed in another tab');
  expect(publish).not.toHaveBeenCalled();
});

it.each(['same-sign-in', 'successor'] as const)(
  'the actual FX recovery panel describes %s unknown inspection without implying an unauthorized retry',
  async (mode) => {
    const expected = await retain();
    unknown = true;
    if (mode === 'successor') sid = crypto.randomUUID();
    useTripStore.setState({ trip: null });
    const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
      source: () => config.source,
      current: () => active,
      expenseFx: true,
      prepareFinancialFx: prepareCurrent,
    });
    activateFamilyFrontend();
    render(
      createElement(FamilyPlannerTaskRecovery, { recovery, problem: { current: () => active, retry: async () => {} } })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Check original result: Expense in another currency' }));
    if (mode === 'successor') {
      await screen.findByText(
        'This sign-in can check or cancel the original request. Resubmitting it requires its original sign-in and qualified writes.'
      );
      expect(screen.queryByText(/Retry sends that same original command/)).not.toBeInTheDocument();
      expect(
        screen.getAllByRole('button', { name: 'Check original result: Expense in another currency' })
      ).toHaveLength(1);
      expect(
        screen.queryByRole('button', { name: 'Retry original request: Expense in another currency' })
      ).not.toBeInTheDocument();
    } else {
      await screen.findByText(/Retry sends that same original command/);
      expect(
        screen.getByRole('button', { name: 'Retry original request: Expense in another currency' })
      ).toBeInTheDocument();
    }
    expect(call.mock.calls.every(([name]) => name.includes('outcome'))).toBe(true);
    expect(await row()).toEqual(expected);
  }
);

async function bindAuthor() {
  const s = original.command.scope;
  await fixture.switchTo({
    format: 'family.native-owner.v1',
    source: config.source,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27498,
  });
  repo = fixture.repo;
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
}
it.each(['save', 'delete'] as const)(
  'adopts a successor author %s original before inspection without a save port',
  async (dialect) => {
    await select(dialect);
    prefix = `${dialect}_approved_author`;
    original = parseRetainedExpenseFx({
      format: dialect === 'save' ? 'family.expense-fx-intent.v1' : 'family.expense-fx-delete-intent.v1',
      source_url: config.source,
      command: records[`${prefix}_command`],
    });
    final = structuredClone(records[`${prefix}_outcome`]);
    current = structuredClone(records[`${prefix}_snapshot`]);
    await bindAuthor();
    sid = crypto.randomUUID();
    const bytes = structuredClone(original),
      recoverAuthor = vi.fn(async () => original);
    call.mockImplementation(async (name, args) => {
      expect(await row()).toBeDefined();
      return handle(name, args);
    });
    expect((await engine({ recoverAuthor }).reconcile()).status).toBe('committed');
    expect(recoverAuthor).toHaveBeenCalledOnce();
    const journal = (await domains())![expenseFxOriginalDomain(original)][0];
    expect(journal.row.body).toEqual(bytes);
    expect(journal.state).toBe('committed');
    expect(await row()).toBeUndefined();
    expect(call.mock.calls.every(([n]) => n.includes('outcome'))).toBe(true);
  }
);
it.each(['submit', 'retry'] as const)('server recovered originals refuse %s before Auth or I/O', async (kind) => {
  const before = config.auth.mock.calls.length;
  await expect(engine({ recoverAuthor: async () => original })[kind]()).rejects.toThrow();
  expect(config.auth).toHaveBeenCalledTimes(before);
  expect(call).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('a mismatched recovered original is refused before durable adoption or outcome I/O', async () => {
  const altered = structuredClone(original);
  altered.command.operation_id = crypto.randomUUID();
  await expect(engine({ recoverAuthor: async () => altered }).reconcile()).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('an author original remains recoverable when its first outcome reply is lost', async () => {
  await select('save');
  prefix = 'save_withdrawn_author';
  original = parseRetainedExpenseFx({
    format: 'family.expense-fx-intent.v1',
    source_url: config.source,
    command: records[`${prefix}_command`],
  });
  final = structuredClone(records[`${prefix}_outcome`]);
  current = structuredClone(records[`${prefix}_snapshot`]);
  await bindAuthor();
  sid = crypto.randomUUID();
  call.mockRejectedValueOnce(Error('lost author withdrawal reply'));
  await expect(engine({ recoverAuthor: async () => original }).reconcile(true)).rejects.toThrow();
  const retained = (await domains())!.expense_fx_commands[0];
  expect(retained.state).toBe('pending');
  expect(retained.row.body).toEqual(original);
  const resumed = engine();
  expect((await resumed.reconcile(true)).status).toBe('cancelled');
  expect((await domains())!.expense_fx_commands[0].state).toBe('cancelled');
  expect(call.mock.calls.every(([n]) => n.includes('outcome'))).toBe(true);
});
