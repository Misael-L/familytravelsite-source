import { parseExpenseOriginal, type ExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import {
  parseExpenseContext,
  type ExpenseContext,
  type ExpenseOutcome,
  type ExpenseReceipt,
} from '@family/backend/lib/costs/expenseContract';
import { parseExpenseSnapshot, type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseSqlFixture.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  originalCommandPending,
} from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { prepareRetainedWorkExport } from '../../sync/retainedRecovery';
import { checkedExpenseResult, expenseOriginalUrl } from './expenseCommandOriginal';
import { ExpenseCommandSession, type ExpenseCommandEnvironment } from './expenseCommandSession';
import { createExpenseOriginalMutation } from './expenseOriginalMutation';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import {
  handleFamilyTripResourceMutation,
  type TripResourceMutationOperations,
  type TripResourceMutationState,
} from './tripResourceMutations';
const env = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071' }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => env.source }));
let original: ExpenseOriginal,
  observed: ExpenseContext,
  snapshot: ExpenseSnapshot,
  receipt: ExpenseReceipt,
  repo: FamilyFrontendRepository,
  user: FamilySession,
  sid: string,
  current: boolean,
  status: ExpenseOutcome['status'],
  stop: () => void;
const save = vi.fn(),
  outcome = vi.fn(),
  contextRead = vi.fn(),
  read = vi.fn(),
  publish = vi.fn(),
  complete = vi.fn(),
  discard = vi.fn();
const auth = async () => ({ user_id: user.userId, session_id: sid });
function required<T>(value: T | null | undefined): T {
  if (value == null) throw Error('Missing test observation');
  return value;
}
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const refresh = vi.fn<NonNullable<ExpenseCommandEnvironment['prepareCurrent']>>();
const currentOutcome = (): ExpenseOutcome => ({
  format: 'family.expense-outcome.v1',
  current_scope: { ...original.command.scope, session_id: sid },
  expense_id: original.command.expense_id,
  operation_id: original.command.operation_id,
  status,
  acknowledgement:
    status === 'unknown' || (status === 'cancelled' && receipt.proposal_id === null)
      ? null
      : { ...receipt, status: status as ExpenseReceipt['status'] },
});
function create(
  options: { observed?: boolean; refresh?: boolean; expected?: Awaited<ReturnType<typeof row>> } = {}
) {
  return new ExpenseCommandSession(
    repo,
    {
      source: () => env.source,
      disposed: () => !current,
      ...(options.refresh === false ? {} : { prepareCurrent: refresh }),
    },
    original,
    {
      commands: { save, outcome, context: contextRead },
      readCurrent: read,
      auth,
      ...(options.observed === false ? {} : { observed }),
      ...(options.expected ? { expected: options.expected } : {}),
    }
  );
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  env.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  original = parseExpenseOriginal({
    format: 'family.expense-intent.v1',
    source_url: env.source,
    command: wire.records.original,
  });
  const c = original.command;
  sid = c.scope.session_id;
  current = true;
  status = 'unknown';
  // Explicit modeled transport admission. SQL255/256 gates and hosted grants remain closed.
  observed = parseExpenseContext({
    format: 'family.expense-command-context.v1',
    scope: c.scope,
    expense_id: c.expense_id,
    state: null,
    targets: c.targets,
    observation: c.observation,
    authority: { direct: true, propose: true },
    admission: { dispatch: true, native_controls: true },
  });
  receipt = structuredClone(wire.records.receipt) as ExpenseReceipt;
  snapshot = parseExpenseSnapshot({
    format: 'family.expense-snapshot.v1',
    scope: c.scope,
    trip_revision: receipt.trip_revision_after,
    collection_revision: '17',
    trip_currency_code: 'USD',
    counts: { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0 },
    entries: [],
    complete: true,
    admission: { commands: false, native_controls: false },
  });
  user = {
    userId: c.scope.user_id,
    familyId: c.scope.family_id,
    personId: c.scope.person_id,
    user: {
      username: 'Synthetic expense',
      email: 'expense@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ source: env.source, userId: user.userId, personId: user.personId, familyId: user.familyId })
  );
  await repo.session();
  useTripStore.setState({
    trip: { id: (await repo.views()).ids.register('trip', c.scope.trip_id) } as never,
  });
  save.mockReset().mockImplementation(async () => {
    status = original.command.publication === 'direct' ? 'committed' : 'proposed';
    return structuredClone(receipt);
  });
  contextRead.mockReset().mockImplementation(async () => structuredClone(observed));
  outcome.mockReset().mockImplementation(async (_c, cancel) => {
    if (cancel && (status === 'unknown' || status === 'proposed')) status = 'cancelled';
    return currentOutcome();
  });
  read.mockReset().mockImplementation(async () => ({
    ...structuredClone(snapshot),
    scope: { ...snapshot.scope, session_id: sid },
  }));
  publish.mockReset();
  complete.mockReset();
  discard.mockReset();
  refresh.mockReset().mockImplementation(async (_s, _r, g) => {
    await g.check();
    return { publish, complete, discard };
  });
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
it('coalesces one explicit submit, retains before dispatch and acknowledges after complete guarded publication', async () => {
  save.mockImplementationOnce(async (command) => {
    expect((await row())?.body).toEqual(original);
    expect(command).toEqual(original.command);
    status = 'committed';
    return receipt;
  });
  refresh.mockImplementationOnce(async (_s, _o, g) => {
    expect(await row()).toBeDefined();
    await g.check();
    return { publish, complete, discard };
  });
  const s = create(),
    [a, b] = await Promise.all([s.submit(), s.submit()]);
  expect(a).toBe(b);
  expect(a.status).toBe('committed');
  expect(save).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(await row()).toBeUndefined();
});
it('retains exact original through offline database reopen and generic flush; a plain second submit only inspects', async () => {
  setForcedOffline(true);
  await expect(create().submit()).rejects.toThrow('Reconnect');
  const before = await row();
  expect(before?.body).toEqual(original);
  expect(before?.url).toBe(expenseOriginalUrl(original));
  offlineDb.close();
  await offlineDb.open();
  setForcedOffline(false);
  await mutationQueue.flush();
  expect(save).not.toHaveBeenCalled();
  expect(await row()).toEqual(before);
  const recovered = create({ observed: false, expected: before });
  expect((await recovered.submit()).status).toBe('unknown');
  expect(save).not.toHaveBeenCalled();
  expect((await recovered.retry()).status).toBe('committed');
  expect(save).toHaveBeenCalledTimes(1);
});
it('a lost committed reply recovers without another save', async () => {
  save.mockImplementationOnce(async () => {
    status = 'committed';
    throw new Error('Lost reply');
  });
  const s = create();
  await expect(s.submit()).rejects.toThrow('Lost reply');
  expect(await row()).toBeDefined();
  expect((await s.reconcile()).status).toBe('committed');
  expect(save).toHaveBeenCalledTimes(1);
  expect(await row()).toBeUndefined();
});
it('a lost unknown reply stays unknown until an explicit retry', async () => {
  save.mockRejectedValueOnce(new Error('Unknown attempt'));
  const s = create();
  await expect(s.submit()).rejects.toThrow('Unknown attempt');
  expect((await s.reconcile()).status).toBe('unknown');
  expect((await s.submit()).status).toBe('unknown');
  expect(save).toHaveBeenCalledTimes(1);
  expect((await s.retry()).status).toBe('committed');
  expect(save).toHaveBeenCalledTimes(2);
});
it.each(['dispatch', 'native_controls'] as const)(
  'closed %s admission refuses before retaining or authenticated command calls',
  async (gate) => {
    observed.admission[gate] = false;
    await expect(create().submit()).rejects.toThrow('not qualified');
    expect(await row()).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
    expect(outcome).not.toHaveBeenCalled();
    expect(contextRead).not.toHaveBeenCalled();
  }
);
it('denied publication authority refuses before queue retention', async () => {
  observed.authority.direct = false;
  await expect(create().submit()).rejects.toMatchObject({ status: 403 });
  expect(await row()).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
});
it('a later observation cannot rebase a retained original', async () => {
  setForcedOffline(true);
  await expect(create().submit()).rejects.toThrow();
  setForcedOffline(false);
  const before = await row();
  observed.observation.trip_revision++;
  await expect(create({ observed: false, expected: before }).retry()).rejects.toThrow(
    'later expense observation'
  );
  expect(await row()).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});
it('successor sign-in may inspect/cancel but cannot retry the predecessor original', async () => {
  setForcedOffline(true);
  await expect(create().submit()).rejects.toThrow();
  setForcedOffline(false);
  sid = crypto.randomUUID();
  const s = create({ observed: false });
  expect((await s.reconcile()).status).toBe('unknown');
  await expect(s.retry()).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  expect((await s.reconcile(true)).status).toBe('cancelled');
  expect(await row()).toBeUndefined();
});
it('a cancellation which discovers a commit refreshes that commit instead of undoing it', async () => {
  save.mockImplementationOnce(async () => {
    status = 'committed';
    throw Error('Lost');
  });
  const s = create();
  await expect(s.submit()).rejects.toThrow();
  expect((await s.reconcile(true)).status).toBe('committed');
  expect(save).toHaveBeenCalledTimes(1);
  expect(await row()).toBeUndefined();
});
function propose() {
  original = parseExpenseOriginal({ ...original, command: { ...original.command, publication: 'propose' } });
  receipt = {
    ...receipt,
    status: 'proposed',
    changed: false,
    trip_revision_after: null,
    expense_revision_after: null,
    expense_sha256_after: null,
    proposal_id: crypto.randomUUID(),
  };
}
it('accepted proposal refreshes published data while retaining its distinct original pending review', async () => {
  propose();
  const s = create();
  const result = await s.submit();
  expect(result.status).toBe('proposed');
  if (!('outcome' in result)) throw Error('Expected proposal result');
  expect(result.outcome?.acknowledgement?.changed).toBe(false);
  expect(await row()).toBeUndefined();
  const journal = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  expect(originalCommandDomains(journal)?.expense_commands[0]?.row.body).toEqual(original);
  expect(originalCommandPending(journal)).toBe(false);
  expect(publish).toHaveBeenCalledOnce();
  expect((await s.reconcile()).status).toBe('proposed');
  expect(save).toHaveBeenCalledOnce();
});
it('recovers an archived proposal after database reopen and successor sign-in without resubmission', async () => {
  propose();
  await create().submit();
  const before = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  offlineDb.close();
  await offlineDb.open();
  sid = crypto.randomUUID();
  expect((await create({ observed: false }).reconcile()).status).toBe('proposed');
  expect(await row()).toBeUndefined();
  expect(save).toHaveBeenCalledOnce();
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(before);
});
it('recovers a lost withdrawal from its durable armed journal without automatically cancelling again', async () => {
  propose();
  await create().submit();
  outcome.mockImplementationOnce(async (_c, cancel) => {
    expect(cancel).toBe(true);
    status = 'cancelled';
    throw Error('Lost withdrawal');
  });
  await expect(create({ observed: false }).reconcile(true)).rejects.toThrow('Lost withdrawal');
  expect(originalCommandPending(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))).toBe(true);
  const s = create({ observed: false });
  expect((await s.reconcile()).status).toBe('cancelled');
  expect(outcome.mock.calls[outcome.mock.calls.length - 1]?.[1]).toBe(false);
  expect(save).toHaveBeenCalledOnce();
  expect(
    originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))?.expense_commands[0]
      ?.state
  ).toBe('cancelled');
});
it('an inconclusive withdrawal check keeps its cancellation decision armed and cannot retry a save', async () => {
  propose();
  const s = create();
  await s.submit();
  outcome.mockRejectedValueOnce(Error('Not received'));
  await expect(s.reconcile(true)).rejects.toThrow('Not received');
  publish.mockClear();
  read.mockClear();
  await expect(s.reconcile()).rejects.toThrow('awaiting withdrawal');
  expect(originalCommandPending(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))).toBe(true);
  await expect(s.retry()).rejects.toThrow('awaiting withdrawal');
  expect(publish).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledOnce();
});
it('a known accepted original cannot regress to an unknown server outcome or replay its old save', async () => {
  await create().submit();
  const before = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  status = 'unknown';
  await expect(create({ observed: false }).retry()).rejects.toThrow();
  expect(save).toHaveBeenCalledOnce();
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(before);
});
it('refuses a changed proposal identity before refreshing or publishing archived work', async () => {
  propose();
  await create().submit();
  const before = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  receipt.proposal_id = crypto.randomUUID();
  publish.mockClear();
  read.mockClear();
  await expect(create({ observed: false }).reconcile()).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(before);
});
it('corrupted journal proof is refused before authenticated calls and remains preserved', async () => {
  await create().submit();
  const meta = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  if (!meta) throw Error('Missing archive');
  const domains = originalCommandDomains(meta);
  if (!domains) throw Error('Missing domains');
  domains.expense_commands[0].row_sha256 = '0'.repeat(64);
  const changed = {
    ...meta,
    familyBookingCreationArchive: {
      ...(meta.familyBookingCreationArchive as object),
      expense_commands: domains.expense_commands,
    },
  };
  await offlineDb.syncMeta.put(changed);
  outcome.mockClear();
  await expect(create({ observed: false }).reconcile()).rejects.toThrow();
  expect(outcome).not.toHaveBeenCalled();
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(changed);
});
it('journal persistence failure after publication retains the queued original and discards preparation', async () => {
  const fail = () => {
    throw Error('Archive failed');
  };
  offlineDb.syncMeta.hook('creating', fail);
  try {
    await expect(create().submit()).rejects.toThrow('Archive failed');
  } finally {
    offlineDb.syncMeta.hook('creating').unsubscribe(fail);
  }
  expect((await row())?.body).toEqual(original);
  expect(discard).toHaveBeenCalledOnce();
  expect(complete).not.toHaveBeenCalled();
  expect((await create({ observed: false }).reconcile()).status).toBe('committed');
  expect(save).toHaveBeenCalledOnce();
});
it.each(['committed', 'rejected', 'cancelled'] as const)(
  'a proposed original resolves as %s through outcome without re-submission',
  async (next) => {
    propose();
    const s = create();
    await s.submit();
    status = next;
    if (next === 'committed')
      receipt = { ...wire.records.receipt, proposal_id: receipt.proposal_id } as ExpenseReceipt;
    expect((await s.reconcile()).status).toBe(next);
    expect(save).toHaveBeenCalledOnce();
    expect(await row()).toBeUndefined();
  }
);
it('withdrawing a proposed original preserves published state and clears only the confirmed queued original', async () => {
  propose();
  const s = create();
  await s.submit();
  expect((await s.reconcile(true)).status).toBe('cancelled');
  expect(save).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
});
it.each(['source', 'session', 'family', 'person', 'trip', 'layer', 'logout', 'dispose'] as const)(
  'retains original on %s drift during successful dispatch',
  async (kind) => {
    save.mockImplementationOnce(async () => {
      status = 'committed';
      if (kind === 'source') env.source = 'https://other.invalid';
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'family') user.familyId = crypto.randomUUID();
      if (kind === 'person') user.personId = crypto.randomUUID();
      if (kind === 'trip') useTripStore.setState({ trip: { id: 999 } as never });
      if (kind === 'layer') repo.setLayer(original.command.scope.trip_id, 'myDraft');
      if (kind === 'logout') invalidateOfflineSession();
      if (kind === 'dispose') current = false;
      return receipt;
    });
    await expect(create().submit()).rejects.toThrow();
    expect((await row())?.body).toEqual(original);
    expect(publish).not.toHaveBeenCalled();
  }
);
it('an old-owner failed response cannot affect the current view or retire its queued original', async () => {
  save.mockImplementationOnce(async () => {
    sid = crypto.randomUUID();
    throw Error('Old network error');
  });
  await expect(create().submit()).rejects.not.toThrow('Old network error');
  expect(await row()).toBeDefined();
  expect(publish).not.toHaveBeenCalled();
});
it.each([
  'wrong_scope',
  'stale',
  'incomplete',
  'unsupported',
  'read_error',
  'missing_refresh',
  'prepare_error',
  'disposed_prepare',
  'foreign_row',
] as const)('preserves confirmed original after %s refresh refusal', async (kind) => {
  if (kind === 'wrong_scope')
    read.mockResolvedValue({ ...snapshot, scope: { ...snapshot.scope, family_id: crypto.randomUUID() } });
  if (kind === 'stale') {
    receipt.trip_revision_after = receipt.trip_revision_before + 1;
    read.mockResolvedValue({ ...snapshot, trip_revision: receipt.trip_revision_before });
  }
  if (kind === 'incomplete') read.mockResolvedValue({ ...snapshot, complete: false });
  if (kind === 'unsupported') refresh.mockRejectedValue(Error('Unsupported exact-money display'));
  if (kind === 'read_error') read.mockRejectedValue(Error('Read failed'));
  if (kind === 'prepare_error') refresh.mockRejectedValue(Error('Prepare failed'));
  if (kind === 'disposed_prepare')
    refresh.mockImplementationOnce(async () => {
      current = false;
      return { publish, complete, discard };
    });
  if (kind === 'foreign_row')
    refresh.mockImplementationOnce(async () => {
      await offlineDb.mutationQueue.add({
        id: 'other',
        tripId: required(useTripStore.getState().trip).id,
        url: '/trips/x/day',
        method: 'POST',
        body: {},
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: 1,
      });
      return { publish, complete, discard };
    });
  const s = create({ refresh: kind !== 'missing_refresh' });
  await expect(s.submit()).rejects.toThrow();
  expect((await row())?.body).toEqual(original);
  expect(complete).not.toHaveBeenCalled();
});
it('failed publication retains its original; a fresh runtime can complete the accepted result without saving again', async () => {
  publish.mockImplementationOnce(() => {
    throw Error('Publication failed');
  });
  await expect(create().submit()).rejects.toThrow('Publication failed');
  expect(discard).toHaveBeenCalledOnce();
  const expected = await row();
  expect((await create({ observed: false, expected }).reconcile()).status).toBe('committed');
  expect(save).toHaveBeenCalledOnce();
});
it.each(['body', 'metadata', 'removed'] as const)(
  'does not acknowledge a %s queue-row change',
  async (kind) => {
    refresh.mockImplementationOnce(async () => {
      if (kind === 'body')
        await offlineDb.mutationQueue.update(original.command.operation_id, { body: { wrong: true } });
      if (kind === 'metadata')
        await offlineDb.mutationQueue.update(original.command.operation_id, { attempts: 9 });
      if (kind === 'removed') await offlineDb.mutationQueue.delete(original.command.operation_id);
      return { publish, complete, discard };
    });
    await expect(create().submit()).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();
    if (kind !== 'removed') expect(await row()).toBeDefined();
  }
);
it.each(['source', 'default', 'read_only'] as const)('no command calls on %s build/session', async (kind) => {
  let release = () => {};
  if (kind === 'source') env.source = 'https://hosted.invalid';
  if (kind === 'default') vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  if (kind === 'read_only') release = installReadOnlySession();
  try {
    await expect(Promise.resolve().then(() => create().submit())).rejects.toThrow();
  } finally {
    release();
  }
  expect(save).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('rejects another action while one submission owns the flight', async () => {
  let release!: () => void;
  const go = new Promise<void>((r) => (release = r));
  save.mockImplementationOnce(async () => {
    await go;
    status = 'committed';
    return receipt;
  });
  const s = create(),
    first = s.submit();
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  await expect(s.reconcile()).rejects.toThrow('Wait');
  release();
  await first;
});
it('refuses read-guard exemptions based on mismatched receipt/operation/publication', () => {
  status = 'committed';
  const o = currentOutcome();
  expect(() => checkedExpenseResult({ ...o, operation_id: crypto.randomUUID() }, original)).toThrow();
  expect(() =>
    checkedExpenseResult(
      { ...o, acknowledgement: { ...receipt, proposal_id: crypto.randomUUID() } },
      original
    )
  ).toThrow();
});
it('generic retained export preserves complete exact originals without dispatch or deletion', async () => {
  setForcedOffline(true);
  await expect(create().submit()).rejects.toThrow();
  const before = await row();
  const exported = await prepareRetainedWorkExport();
  expect(exported).toBeDefined();
  expect(await row()).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});
it('actual mutation adapter consumes only a complete exact envelope; it never enters numeric writer/staging', async () => {
  const id = (kind: string, value: unknown) =>
    required(repo.knownViews()).ids.uuid(kind as never, String(value));
  const s = {
    repo,
    tripId: original.command.scope.trip_id,
    suffix: 'budget',
    m: 'POST',
    b: { family_expense_original: original, family_expense_action: 'submit' },
    c: { trip: {} },
    views: await repo.views(),
    id,
    ref: () => null,
  } as unknown as TripResourceMutationState;
  const legacy = vi.fn(() => {
    throw Error('Legacy forbidden');
  });
  const expenseOriginal = createExpenseOriginalMutation(
    repo,
    { source: () => env.source, disposed: () => !current, prepareCurrent: refresh },
    () => ({ commands: { context: contextRead, save, outcome }, readCurrent: read, auth, observed })
  );
  const ops = {
    expenses: { listTripExpenses: legacy, upsertTripExpense: legacy, deleteTripExpense: legacy },
    staged: legacy,
    expenseOriginal,
  } as unknown as TripResourceMutationOperations;
  expect(((await handleFamilyTripResourceMutation(s, ops)) as { status: string }).status).toBe('committed');
  expect(legacy).not.toHaveBeenCalled();
  await expect(
    handleFamilyTripResourceMutation(
      { ...s, b: { total_price: 12.34 } },
      { ...ops, expenseOriginal: undefined }
    )
  ).rejects.toThrow('qualified original');
  expect(legacy).not.toHaveBeenCalled();
});
it.each(['extra', 'missing', 'foreign', 'route', 'method'] as const)(
  'adapter refuses %s envelope before command calls',
  async (kind) => {
    const s = {
      repo,
      tripId: original.command.scope.trip_id,
      m: 'POST',
      b: { family_expense_original: original, family_expense_action: 'submit' },
      id: () => crypto.randomUUID(),
    } as unknown as TripResourceMutationState;
    if (kind === 'extra') s.b.total_price = 1;
    if (kind === 'missing') delete s.b.family_expense_action;
    if (kind === 'foreign')
      s.b.family_expense_original = {
        ...original,
        command: { ...original.command, scope: { ...original.command.scope, trip_id: crypto.randomUUID() } },
      };
    if (kind === 'method') Object.assign(s, { m: 'PUT' });
    const adapter = createExpenseOriginalMutation(
      repo,
      { source: () => env.source, disposed: () => !current },
      () => ({ commands: { context: contextRead, save, outcome }, readCurrent: read, auth, observed })
    );
    await expect(
      adapter(s, (kind === 'route' ? ['budget/x', 'x'] : ['budget']) as RegExpMatchArray)
    ).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
  }
);

it('preserves money above Number precision and exact recorded rate through offline retention', async () => {
  original = parseExpenseOriginal({
    ...original,
    command: {
      ...original.command,
      desired: {
        ...required(original.command.desired),
        total: '90071992547409.93',
        exchange_rate: '1.00000001',
        payers: required(original.command.desired).payers.map((p) => ({ ...p, amount: '90071992547409.93' })),
      },
    },
  });
  setForcedOffline(true);
  await expect(create().submit()).rejects.toThrow();
  const body = (await row())?.body as ExpenseOriginal;
  expect(body.command.desired?.total).toBe('90071992547409.93');
  expect(body.command.desired?.exchange_rate).toBe('1.00000001');
  expect(body).toEqual(original);
  expect(contextRead).not.toHaveBeenCalled();
});
it('keeps malformed/stuck expense protocol rows untouched by generic sync', async () => {
  const malformed = {
    id: 'malformed-expense',
    tripId: required(useTripStore.getState().trip).id,
    url: expenseOriginalUrl(original),
    method: 'POST',
    body: { unsupported: true },
    status: 'syncing',
    attempts: 3,
    createdAt: 1,
    syncingSince: 0,
  };
  await offlineDb.mutationQueue.add(malformed as never);
  await mutationQueue.flush();
  expect(await offlineDb.mutationQueue.get(malformed.id)).toEqual(malformed);
  expect(save).not.toHaveBeenCalled();
});
it('rejects a stale independent expense revision even when the Trip revision is unchanged', async () => {
  const state = structuredClone(wire.records.ticket_context.state);
  state.trip_id = original.command.scope.trip_id;
  state.id = original.command.expense_id;
  read.mockResolvedValue({
    ...snapshot,
    entries: [{ created_at: '2026-12-05T12:00:00.000000Z', state }],
    counts: {
      expenses: 1,
      shares: state.shares.length,
      payers: state.payers.length,
      items: state.items.length,
      item_participants: state.items.reduce((n, i) => n + i.person_ids.length, 0),
    },
  });
  receipt.expense_revision_after = String(BigInt(state.expense_revision) + 1n);
  await expect(create().submit()).rejects.toThrow('predates');
  expect(await row()).toBeDefined();
  expect(publish).not.toHaveBeenCalled();
});
it('refuses a cross-tab write without a queue lock before dispatch', async () => {
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(create().submit()).rejects.toThrow('cross-tab');
  expect(save).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
});

it('receipt/proposal facts are immutable across asynchronous publication callbacks', async () => {
  refresh.mockImplementationOnce(async (_s, result) => {
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.acknowledgement)).toBe(true);
    Object.assign(result, { status: 'cancelled' });
    return { publish, complete, discard };
  });
  await expect(create().submit()).rejects.toThrow();
  expect(await row()).toBeDefined();
  expect(publish).not.toHaveBeenCalled();
});

it('passes the original operation fence into SDK dispatch before asynchronous transport work', async () => {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>((r) => (enter = r)),
    go = new Promise<void>((r) => (release = r)),
    dispatch = vi.fn();
  save.mockImplementationOnce(async () => {
    const guarded = captureFamilyOperation();
    enter();
    await go;
    return guarded.perform(() => {
      dispatch();
      status = 'committed';
      return receipt;
    });
  });
  const pending = create().submit();
  await entered;
  env.source = 'https://other.invalid';
  release();
  await expect(pending).rejects.toThrow();
  expect(dispatch).not.toHaveBeenCalled();
  expect((await row())?.body).toEqual(original);
});

it('confirmed-result refresh still requires a connection and exclusive cross-tab ownership', async () => {
  const s = create();
  await s.submit();
  expect(read).toHaveBeenCalledTimes(1);
  setForcedOffline(true);
  await expect(s.reconcile()).rejects.toThrow('Reconnect');
  expect(read).toHaveBeenCalledTimes(1);
  setForcedOffline(false);
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(s.reconcile()).rejects.toThrow('cross-tab');
  expect(read).toHaveBeenCalledTimes(1);
  installTestLocks();
  expect((await s.reconcile()).status).toBe('committed');
  expect(read).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenCalledTimes(1);
});

it.each(['initial', 'confirmed'] as const)(
  'keeps exclusive queue ownership through %s asynchronous publication',
  async (kind) => {
    const s = create();
    if (kind === 'confirmed') await s.submit();
    let entered!: () => void, release!: () => void;
    const wait = new Promise<void>((r) => (entered = r)),
      go = new Promise<void>((r) => (release = r));
    refresh.mockImplementationOnce(async (_s, _o, g) => {
      entered();
      await go;
      await g.check();
      return { publish, complete, discard };
    });
    const pending = kind === 'initial' ? s.submit() : s.reconcile();
    await wait;
    let acquired = false;
    const competitor = navigator.locks.request(
      `trek-mutation-flush:${offlineDb.name}`,
      { mode: 'exclusive' },
      () => {
        acquired = true;
      }
    );
    await Promise.resolve();
    expect(acquired).toBe(false);
    release();
    await pending;
    await competitor;
    expect(acquired).toBe(true);
  }
);

it('keeps a complete receipt-aware current read for legacy money recovery instead of dropping receipt evidence', async () => {
  const receiptSnapshot = { ...snapshot, format: 'family.expense-snapshot.v2' as const, counts: { ...snapshot.counts, receipts: 0 }, receipts: [] };
  read.mockResolvedValue(receiptSnapshot);
  const receiptPrepare = vi.fn(async (_current, guard) => { await guard.check(); return { publish, complete, discard }; });
  const runtime = new ExpenseCommandSession(repo, { source: () => env.source, disposed: () => !current, prepareCurrent: refresh, prepareReceiptCurrent: receiptPrepare }, original, {
    commands: { save, outcome, context: contextRead }, readCurrent: read, auth, observed,
  });
  expect((await runtime.submit()).status).toBe('committed');
  expect(receiptPrepare.mock.calls[0][0]).toEqual(receiptSnapshot); expect(refresh).not.toHaveBeenCalled(); expect(await row()).toBeUndefined();
});
