import {activateFamilyFrontend} from './runtime';
import type { ExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import payments from '../../../../family-backend/tests/paymentCommandsSqlFixture.json';
import paymentGov from '../../../../family-backend/tests/paymentGovernanceSqlFixture.json';
import batches from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import batchGov from '../../../../family-backend/tests/settlementGovernanceSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { checkedPaymentCurrent, paymentObservation } from './paymentCurrent';
import {
  checkedPaymentResult,
  parseRetainedPayment,
  paymentOriginalDomain,
  paymentOriginalQueue,
  type RetainedPayment,
} from './paymentOriginal';
import { PaymentRecoverySession } from './paymentRecoverySession';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
const config = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as any,
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => config.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => config.native }));
type Case = { name: string; original: RetainedPayment; outcome: ReturnType<typeof checkedPaymentResult> };
function cases(): Case[] {
  const result: Case[] = [];
  for (const [name, fixture, format, key] of [
    ['payment', payments, 'family.payment-original.v1', 'create'],
    ['payment-delete', payments, 'family.payment-original.v1', 'delete'],
    ['payment-replace', payments, 'family.payment-original.v1', 'replace'],
    ['batch', batches, 'family.settlement-batch-original.v1', 'quick'],
    ['batch-all', batches, 'family.settlement-batch-original.v1', 'all'],
    ['batch-multi', batches, 'family.settlement-batch-original.v1', 'multi'],
    ['batch-noop', batches, 'family.settlement-batch-original.v1', 'noop'],
  ] as const) {
    const r: any = fixture.records,
      original = parseRetainedPayment({ format, source_url: config.source, command: r[key + '_command'] });
    result.push({
      name,
      original,
      outcome: checkedPaymentResult(
        {
          ...r.successor_outcome,
          operation_id: original.command.operation_id,
          current_scope: original.command.scope,
          ...(original.format === 'family.payment-original.v1' ? { payment_id: original.command.payment_id } : {}),
          acknowledgement: r[key + '_ack'],
        },
        original
      ),
    });
  }
  for (const [name, fixture, format] of [
    ['payment', paymentGov, 'family.payment-governance-original.v1'],
    ['settlement', batchGov, 'family.settlement-governance-original.v1'],
  ] as const)
    for (const kind of ['propose', 'review', 'withdraw', 'superseded']) {
      const r: any = fixture.records,
        original = parseRetainedPayment({
          format,
          source_url: config.source,
          command: r[kind + '_command'],
          proposal: kind === 'propose' ? null : kind === 'withdraw' ? r.withdraw_proposal : r.proposal,
        });
      const raw =
        kind === 'superseded'
          ? r.superseded_outcome
          : {
              ...r.unknown_outcome,
              current_scope: original.command.scope,
              operation_id: original.command.operation_id,
              kind,
              status: kind === 'propose' ? 'proposed' : 'committed',
              acknowledgement: r[kind + '_ack'],
            };
      result.push({ name: name + '-' + kind, original, outcome: checkedPaymentResult(raw, original) });
    }
  return result;
}
const all = cases(),
  main = all.filter((c) => ['payment', 'batch', 'payment-propose', 'settlement-review'].includes(c.name));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  repo: Awaited<ReturnType<typeof familyImportFixture>>['repo'],
  original: RetainedPayment,
  native: number,
  sid: string,
  active: boolean,
  unknown: boolean,
  cancelled: boolean,
  outcome: Case['outcome'];
const call = vi.fn<ExpenseFxRpc>(),
  readCurrent = vi.fn(),
  publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn(),
  prepareCurrent = vi.fn();
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const need = <T>(v: T | undefined | null): T => {
  if (v == null) throw Error('missing fixture');
  return v;
};
function result() {
  return checkedPaymentResult(
    {
      ...structuredClone(outcome),
      current_scope: { ...original.command.scope, session_id: sid },
      ...(unknown
        ? { status: 'unknown', acknowledgement: null }
        : cancelled
          ? { status: 'cancelled', acknowledgement: null }
          : {}),
    },
    original
  );
}
/** Synthetic complete read model built from the strict, previously service-qualified wire shapes and receipts. */
function snapshot(): any {
  const s: any = structuredClone(batches.cohorts.after_quick.snapshot),
    observation = paymentObservation(original),
    a: any = outcome.acknowledgement,
    effect = a && ['family.payment-ack.v1', 'family.settlement-batch-ack.v1'].includes(a.format) ? a : a?.result,
    scope = { ...original.command.scope, session_id: sid };
  s.scope = s.expenses.scope = scope;
  s.trip_revision = s.expenses.trip_revision = Math.max(observation.trip_revision, effect?.trip_revision_after ?? 0);
  s.expenses.entries = [];
  s.expenses.receipts = [];
  s.expenses.counts = Object.fromEntries(Object.keys(s.expenses.counts).map((k) => [k, 0]));
  s.expenses.collection_revision = effect?.expense_collection_revision ?? observation.expense_collection_revision;
  s.payment_collection_revision = effect?.payment_collection_revision_after ?? observation.payment_collection_revision;
  s.payments =
    effect?.format === 'family.payment-ack.v1'
      ? effect.state_after
        ? [effect.state_after]
        : []
      : (effect?.payments ?? []);
  s.payment_count = s.payments.length;
  return structuredClone(s);
}
async function select(c: Case) {
  original = parseRetainedPayment(c.original);
  outcome = c.outcome;
  sid = original.command.scope.session_id;
  const s = original.command.scope,
    owner = {
      format: 'family.native-owner.v1' as const,
      source: config.source,
      user_id: s.user_id,
      person_id: s.person_id,
      family_id: s.family_id,
      native_user: 27501,
    };
  if (fixture) await fixture.switchTo(owner);
  else fixture = await familyImportFixture(owner);
  repo = fixture.repo;
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native } as never });
}
async function retain() {
  await paymentOriginalQueue.retain(captureWriteSession(), original, native);
  return need(await row());
}
const engine = async (publication = true) =>
  new PaymentRecoverySession(
    repo,
    { source: () => config.source, disposed: () => !active, prepareCurrent: publication ? prepareCurrent : undefined },
    original,
    { call, auth: () => config.auth(), expected: need(await row()), readCurrent }
  );
async function handle(name: string, args: any) {
  if (name === 'get_family_settlement_snapshot_v1') return snapshot();
  if (name.includes('outcome')) {
    if (args.p_cancel) {
      expect(await offlineDb.syncMeta.get(KEY)).toBeDefined();
      unknown = false;
      cancelled = true;
    }
    return result();
  }
  if (name.startsWith('save_')) {
    expect((await row())?.body).toEqual(original);
    expect(args.p_command).toEqual(original.command);
    unknown = false;
    return outcome.acknowledgement;
  }
  throw Error('unexpected RPC ' + name);
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  for (const [k, v] of Object.entries({
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(k, v);
  config.source = 'http://127.0.0.1:58071';
  config.native = false;
  fixture = undefined as never;
  active = true;
  unknown = cancelled = false;
  await select(all[0]);
  config.auth
    .mockReset()
    .mockImplementation(async () => ({ user_id: original.command.scope.user_id, session_id: sid }));
  call.mockReset().mockImplementation((name, args) => handle(name, args));
  config.rpc.mockReset().mockImplementation(async (name, args) => ({ data: await call(name, args), error: null }));
  config.client = { rpc: config.rpc };
  readCurrent.mockReset().mockImplementation(async () => snapshot());
  publish.mockReset();
  complete.mockReset();
  discard.mockReset();
  prepareCurrent.mockReset().mockImplementation(async (_current, _outcome, guard) => {
    await guard.check();
    const live = await row(),
      archived = originalCommandDomains(await offlineDb.syncMeta.get(KEY));
    expect(
      live?.body ??
        archived?.[paymentOriginalDomain(original)].find((e) => e.id === original.command.operation_id)?.row.body
    ).toEqual(original);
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
it.each(all)('cold inspection recovers $name only after complete-current publication', async (c) => {
  await select(c);
  const saved = await retain();
  offlineDb.close();
  await offlineDb.open();
  const session = await engine();
  expect(call).not.toHaveBeenCalled();

  const r = await session.reconcile();
  expect(r.status).toBe(c.outcome.status);
  expect(r.snapshot).toEqual(snapshot());
  expect(await row()).toBeUndefined();
  expect(publish).toHaveBeenCalledTimes(1);
  expect(complete).toHaveBeenCalledTimes(1);
  const e = need(originalCommandDomains(await offlineDb.syncMeta.get(KEY)))[paymentOriginalDomain(original)][0];
  expect(e.row).toEqual(saved);
  expect(call.mock.calls.every(([n]) => n.includes('outcome'))).toBe(true);
});
it.each(main)('startup discovers $name without RPC and a successor checks without resending', async (c) => {
  await select(c);
  await retain();
  sid = crypto.randomUUID();
  useTripStore.setState({ trip: null });
  const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source,
    current: () => active,
    payments: true,
    prepareFinancialPayment: prepareCurrent,
  });
  const task = need(await recovery.inspect());
  expect(config.rpc).not.toHaveBeenCalled();
  expect(task.domain).toBe('payment');
  expect(await task.retry()).toBe(c.outcome.status);
  expect(await row()).toBeUndefined();
  expect(call.mock.calls.every(([n]) => n.includes('outcome') || n.includes('snapshot'))).toBe(true);
});
it.each(main)(
  'unknown $name is never sent by inspection; explicit same-sign-in retry sends the exact original once',
  async (c) => {
    await select(c);
    const saved = await retain();
    unknown = true;
    const session = await engine();
    expect((await session.reconcile()).status).toBe('unknown');
    expect(readCurrent).not.toHaveBeenCalled();
    expect(await row()).toEqual(saved);
    expect((await session.retry()).status).toBe(c.outcome.status);
    expect(call.mock.calls.filter(([n]) => n.startsWith('save_'))).toHaveLength(1);
  }
);
it.each(main)('successor cannot retry $name but can durably cancel its unknown request', async (c) => {
  await select(c);
  const saved = await retain();
  unknown = true;
  sid = crypto.randomUUID();
  const session = await engine();
  await expect(session.retry()).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  expect((await session.reconcile(true)).status).toBe('cancelled');
  expect(await row()).toBeUndefined();
  const e = need(originalCommandDomains(await offlineDb.syncMeta.get(KEY)))[paymentOriginalDomain(original)][0];
  expect(e.row).toEqual(saved);
});
it.each(main)('$name recovery remains available when new writes close', async (c) => {
  await select(c);
  await retain();
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  vi.stubEnv('VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION', '');
  const session = await engine();
  await expect(session.retry()).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  expect((await session.reconcile()).status).toBe(c.outcome.status);
});
it.each(['read', 'prepare', 'publish', 'async-publish', 'after-publish', 'missing-publication'] as const)(
  'failed %s keeps a confirmed payment recoverable',
  async (kind) => {
    const saved = await retain(),
      session = await engine(kind !== 'missing-publication');
    if (kind === 'read') readCurrent.mockRejectedValueOnce(Error('read failed'));
    if (kind === 'prepare') prepareCurrent.mockRejectedValueOnce(Error('prepare failed'));
    if (kind === 'publish')
      publish.mockImplementationOnce(() => {
        throw Error('publish failed');
      });
    if (kind === 'async-publish') publish.mockReturnValueOnce(Promise.resolve());
    if (kind === 'after-publish')
      publish.mockImplementationOnce(() => {
        active = false;
      });
    await expect(session.reconcile()).rejects.toThrow();
    expect(await row()).toEqual(saved);
    expect(complete).not.toHaveBeenCalled();
  }
);
it('lost cancellation reply keeps its intent across reload and repeats cancellation, never payment save', async () => {
  const saved = await retain();
  unknown = true;
  const session = await engine();
  call.mockImplementationOnce(async (name, args) => {
    await handle(name, args);
    throw Error('lost response');
  });
  await expect(session.reconcile(true)).rejects.toThrow();
  expect(await row()).toEqual(saved);
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source,
    current: () => active,
    payments: true,
    prepareFinancialPayment: prepareCurrent,
  });
  const task = need(await recovery.inspect());
  expect(task.intent).toBe('cancel-command');
  expect(await task.retry()).toBe('cancelled');
  expect(call.mock.calls.filter(([n]) => n.startsWith('save_'))).toHaveLength(0);
});
it.each(['trip', 'expense', 'payment', 'scope', 'missing-effect', 'changed-effect'] as const)(
  'refuses a stale or inconsistent %s current cohort',
  async (kind) => {
    if (kind === 'expense') await select(need(all.find((c) => c.name === 'batch')));
    await retain();
    const bad = snapshot();
    if (kind === 'trip') bad.trip_revision = bad.expenses.trip_revision = 0;
    if (kind === 'expense') bad.expenses.collection_revision = '0';
    if (kind === 'payment') bad.payment_collection_revision = '0';
    if (kind === 'scope') bad.scope = bad.expenses.scope = { ...bad.scope, session_id: crypto.randomUUID() };
    if (kind === 'missing-effect') {
      bad.payments = [];
      bad.payment_count = 0;
    }
    if (kind === 'changed-effect') bad.payments[0].note = 'Wrong same-revision value';
    readCurrent.mockResolvedValue(bad);
    await expect((await engine()).reconcile()).rejects.toThrow();
    expect(await row()).toBeDefined();
    expect(publish).not.toHaveBeenCalled();
  }
);
it('accepts later legitimate deletion and correction after the acknowledged collection', () => {
  const p: any = snapshot();
  p.payment_collection_revision = String(BigInt(p.payment_collection_revision) + 1n);
  p.trip_revision = ++p.expenses.trip_revision;
  p.payments[0].note = 'Later correction';
  p.payments[0].revision = String(BigInt(p.payments[0].revision) + 1n);
  expect(checkedPaymentCurrent(p, result(), original, original.command.scope)).toEqual(p);
  p.payments = [];
  p.payment_count = 0;
  expect(checkedPaymentCurrent(p, result(), original, original.command.scope)).toEqual(p);
});
it.each(['source', 'disposed', 'layer', 'surface', 'sign-in', 'row', 'foreign-work', 'import', 'revision'] as const)(
  'refuses changed %s recovery ownership before publication',
  async (kind) => {
    const saved = await retain(),
      session = await engine();
    readCurrent.mockImplementationOnce(async () => {
      if (kind === 'source') config.source = 'https://other.invalid';
      if (kind === 'disposed') active = false;
      if (kind === 'layer') repo.setLayer(original.command.scope.trip_id, 'myDraft');
      if (kind === 'surface') config.native = true;
      if (kind === 'sign-in') sid = crypto.randomUUID();
      if (kind === 'revision') repo.invalidate(original.command.scope.trip_id);
      if (kind === 'row') await offlineDb.mutationQueue.update(saved.id, { lastError: 'Changed row' });
      if (kind === 'foreign-work')
        await offlineDb.mutationQueue.add({ ...saved, id: crypto.randomUUID(), url: saved.url + '/other' });
      if (kind === 'import')
        await offlineDb.importFiles.put({
          jobId: 'other',
          fileName: 'original.pdf',
          createdAt: 1,
          blob: new Blob(['original']),
        });
      return snapshot();
    });
    await expect(session.reconcile()).rejects.toThrow();
    expect(await row()).toBeDefined();
    expect(publish).not.toHaveBeenCalled();
  }
);
it('coalesces the same inspection and refuses a competing cancellation', async () => {
  await retain();
  const session = await engine();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  call.mockImplementationOnce(async (n, a) => {
    await gate;
    return handle(n, a);
  });
  const a = session.reconcile(),
    b = session.reconcile();
  expect(a).toBe(b);
  await expect(session.reconcile(true)).rejects.toThrow();
  release();
  await a;
  expect(call.mock.calls).toHaveLength(1);
});
it('read-only or closed recovery startup never creates authenticated clients', async () => {
  await retain();
  const env = {
    source: () => config.source,
    current: () => active,
    payments: true,
    prepareFinancialPayment: prepareCurrent,
  };
  const release = installReadOnlySession();
  try {
    expect(await createPlannerCommandRecovery(repo, original.command.scope.trip_id, env).inspect()).toBeNull();
  } finally {
    release();
  }
  vi.stubEnv('VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION', '');
  await createPlannerCommandRecovery(repo, original.command.scope.trip_id, env).inspect();
  expect(config.rpc).not.toHaveBeenCalled();
});
it('a native recovery host inspects but cannot redispatch', async () => {
  await retain();
  config.native = true;
  const session = await engine();
  await expect(session.retry()).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  expect((await session.reconcile()).status).toBe('committed');
});
it('renders payment proposal recovery copy instead of the expense-specific result', async () => {
  await select(need(all.find((c) => c.name === 'payment-propose')));
  await retain();
  const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source,
    current: () => active,
    payments: true,
    prepareFinancialPayment: prepareCurrent,
  });
  const problem = {
    trip: original.command.scope.trip_id,
    message: 'Original work needs attention',
    current: () => active,
    retry: vi.fn(),
    taskRecovery: recovery,
  };
  activateFamilyFrontend();
  render(createElement(FamilyPlannerTaskRecovery, { problem, recovery }));
  const button = await screen.findByRole('button', { name: 'Check original result: Payment' });
  fireEvent.click(button);
  await waitFor(() =>
    expect(screen.getByText('Proposal saved for review: Payment. Current balances have been refreshed.')).toBeTruthy()
  );
  expect(screen.queryByText('The expense proposal is saved for review. Loading the current Trip…')).toBeNull();
});
it('failed retirement after publication rolls back the journal and keeps the original recoverable', async () => {
  const saved = await retain(),
    session = await engine();
  vi.spyOn(offlineDb.mutationQueue, 'delete').mockRejectedValueOnce(Error('disk full'));
  await expect(session.reconcile()).rejects.toThrow('disk full');
  expect(publish).toHaveBeenCalledTimes(1);
  expect(discard).toHaveBeenCalledTimes(1);
  expect(complete).not.toHaveBeenCalled();
  expect(await row()).toEqual(saved);
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
});
it('a lost dispatch response is recovered after reopen without another save', async () => {
  await retain();
  unknown = true;
  const session = await engine();
  call.mockImplementation(async (name, args) => {
    const v = await handle(name, args);
    if (name.startsWith('save_')) throw Error('lost save reply');
    return v;
  });
  await expect(session.retry()).rejects.toThrow('lost save reply');
  expect(await row()).toBeDefined();
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source,
    current: () => active,
    payments: true,
    prepareFinancialPayment: prepareCurrent,
  });
  const task = need(await recovery.inspect());
  expect(await task.check()).toBe('committed');
  expect(call.mock.calls.filter(([n]) => n.startsWith('save_'))).toHaveLength(1);
  expect(await row()).toBeUndefined();
});
it.each(['batch', 'settlement-review'])(
  'matches the service-qualified %s current effects before publication',
  async (name) => {
    const c = need(all.find((v) => v.name === name));
    await select(c);
    const current: any = structuredClone(
      name === 'batch' ? batches.cohorts.after_quick.snapshot : batchGov.cohorts.after_quick.snapshot
    );
    current.scope = current.expenses.scope = original.command.scope;
    expect(checkedPaymentCurrent(current, result(), original, original.command.scope)).toEqual(current);
  }
);
it('two recovery hosts serialize the original and dispatch it once', async () => {
  await retain();
  unknown = true;
  const first = await engine(),
    second = await engine();
  const results = await Promise.all([first.retry(), second.retry()]);
  expect(results.map((v) => v.status)).toEqual(['committed', 'committed']);
  expect(call.mock.calls.filter(([n]) => n.startsWith('save_'))).toHaveLength(1);
  expect(await row()).toBeUndefined();
  expect(need(originalCommandDomains(await offlineDb.syncMeta.get(KEY))).payment_commands).toHaveLength(1);
});
it('a later collection cannot present an older individual payment revision', async () => {
  await select(need(all.find((v) => v.name === 'payment-replace')));
  await retain();
  const stale = snapshot();
  stale.payment_collection_revision = String(BigInt(stale.payment_collection_revision) + 1n);
  stale.payments = [structuredClone(payments.records.create_ack.state_after)];
  readCurrent.mockResolvedValue(stale);
  await expect((await engine()).reconcile()).rejects.toThrow();
  expect(await row()).toBeDefined();
});
it('an incomplete settle-all result cannot retire the original', async () => {
  await select(need(all.find((v) => v.name === 'batch-multi')));
  await retain();
  const partial = snapshot();
  expect(partial.payments.length).toBeGreaterThan(1);
  partial.payments.pop();
  partial.payment_count = partial.payments.length;
  readCurrent.mockResolvedValue(partial);
  await expect((await engine()).reconcile()).rejects.toThrow();
  expect(await row()).toBeDefined();
});
it.each(['payment', 'payment-propose'])(
  'late cancellation of a completed %s request preserves its committed or proposed result',
  async (name) => {
    const c = need(all.find((v) => v.name === name));
    await select(c);
    await retain();
    call.mockImplementation(async (n, a) => {
      if (n.includes('outcome')) {
        expect('p_cancel' in a && a.p_cancel).toBe(true);
        return result();
      }
      return handle(n, a);
    });
    expect((await (await engine()).reconcile(true)).status).toBe(c.outcome.status);
    const entry = need(originalCommandDomains(await offlineDb.syncMeta.get(KEY)))[paymentOriginalDomain(original)][0];
    expect(entry.state).toBe(c.outcome.status);
    expect(call.mock.calls.filter(([n]) => n.startsWith('save_'))).toHaveLength(0);
  }
);
it('an expired recovery view cannot open its old cancellation decision', async () => {
  await retain();
  const recovery = createPlannerCommandRecovery(repo, original.command.scope.trip_id, {
    source: () => config.source,
    current: () => active,
    payments: true,
    prepareFinancialPayment: prepareCurrent,
  });
  const task = need(await recovery.inspect());
  active = false;
  await expect(need(task.creation).prepare()).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  expect(await row()).toBeDefined();
});
