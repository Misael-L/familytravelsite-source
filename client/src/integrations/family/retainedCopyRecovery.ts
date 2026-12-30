import { parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireLocalOriginalLock, acquireQueueLock } from '../../sync/queueLock';
import { creationAffects } from './creationIntentQueue';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity } from './packingBagDependencyContract';
import type { createRetainedCopyJournal } from './retainedCopyJournal';
import type { CopyAck, CopyOriginal, CopyOutcome, RetainedCopyProtocol } from './retainedCopyProtocol';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
export type RetainedCopyRecoveryEnvironment = {
  assertCurrent(): void;
  canDispatch(): boolean;
  canRetry?(): boolean;
  currentScope(): ExpenseScope;
  fence(): Promise<void>;
  beforeSend(): Promise<void>;
};
export type RetainedCopyClient<O, A, R> = {
  save(original: O): Promise<A>;
  inspect(original: O): Promise<R>;
  cancel(original: O): Promise<R>;
};
export function createRetainedCopyRecovery<O extends CopyOriginal, A extends CopyAck, R extends CopyOutcome<A>>(
  owner: OriginalStayOwner,
  scopeValue: ExpenseScope,
  native: number,
  client: RetainedCopyClient<O, A, R>,
  env: RetainedCopyRecoveryEnvironment,
  protocol: RetainedCopyProtocol<O, A, R>,
  journal: ReturnType<typeof createRetainedCopyJournal<O, A, R>>,
  qualified: () => boolean
) {
  const { assertOwner: assertOwner, parseOriginal: parseOriginal, failure: failure } = protocol;
  const {
    checked: checkedEntry,
    markAttempted: markAttempted,
    markCancellationPending: markCancellationPending,
    preserveOutcome: preserveOutcome,
    read: readJournal,
    retain: retainOriginal,
    withdraw: withdrawPrepared,
  } = journal;
  async function assertNoPendingCopyWork(
    owner: OriginalStayOwner,
    scope: ExpenseScope,
    native: number,
    operation: string,
    check: () => void
  ) {
    const before = await readJournal(owner),
      domains = originalCommandDomains(before.meta),
      terminal = await owner.db.syncMeta.get(CREATION_TERMINAL_ARCHIVE_KEY),
      packing = await owner.db.syncMeta.get(PACKING_TERMINAL_ARCHIVE_KEY);
    check();
    if (
      !domains ||
      before.imports ||
      before.rows.some((r) => r.id !== operation && creationAffects(r, scope.trip_id, native)) ||
      Object.values(domains)
        .flat()
        .some((e) => e.id !== operation && e.state === 'pending') ||
      creationTerminalBlocks(terminal, scope.trip_id, operation) ||
      hasPendingPackingTerminal(packing, scope.trip_id)
    )
      throw failure();
  }
  function createRecoveryFlight(check: () => void) {
    let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
    const run = (key: string, work: () => Promise<OriginalCommandEntry>) => {
      check();
      if (flight) {
        if (flight.key !== key) throw failure();
        return flight.promise;
      }
      const promise = work();
      flight = { key, promise };
      const clear = () => {
        if (flight?.promise === promise) flight = undefined;
      };
      void promise.then(clear, clear);
      return promise;
    };
    return run;
  }
  async function readCopyRecoveryEntries(
    owner: OriginalStayOwner,
    scope: ExpenseScope,
    native: number,
    check: () => void
  ) {
    check();
    const state = await readJournal(owner);
    check();
    return state.entries.filter((e) => {
      const p = checkedEntry(e).original;
      if (p.command.scope.trip_id !== scope.trip_id) return false;
      if (e.row.tripId !== native) throw failure();
      return true;
    });
  }
  function bindCopyOwner(owner: OriginalStayOwner, scope: ExpenseScope, native: number, check: () => void) {
    const bind = (p: O, sameSession = false) => {
      check();
      assertOwner(owner, p, native);
      if (!same(sameSession ? p.command.scope : { ...p.command.scope, session_id: scope.session_id }, scope))
        throw failure();
    };
    return bind;
  }
  function assertRecoveryOnline(check: () => void) {
    check();
    if (isEffectivelyOffline()) throw failure();
  }
  function committedOutcome(scope: ExpenseScope, ack: A) {
    return {
      format: protocol.outcomeFormat,
      operation_id: ack.operation_id,
      current_scope: scope,
      status: 'committed',
      acknowledgement: ack,
      cancellation: null,
    };
  }

  const scope = Object.freeze(parseExpenseScope(scopeValue)),
    nativeSurface = isNativeApp();
  const check = () => {
    owner.assertCurrent();
    env.assertCurrent();
    if (
      nativeSurface ||
      isNativeApp() !== nativeSurface ||
      !qualified() ||
      !same(parseExpenseScope(env.currentScope()), scope)
    )
      throw failure();
  };
  check();
  const bind = bindCopyOwner(owner, scope, native, check);
  const fence = async () => {
    check();
    await env.fence();
    check();
  };
  const dispatch = () => {
    assertRecoveryOnline(check);
    if (!env.canDispatch()) throw failure();
  };
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected) || entry.row.tripId !== native) throw failure();
    bind(checkedEntry(entry).original);
    return { before, entry };
  };
  const beforeSend = async (operation: string) => {
    dispatch();
    await fence();
    await assertNoPendingCopyWork(owner, scope, native, operation, check);
    await env.beforeSend();
    dispatch();
    await fence();
  };
  const run = createRecoveryFlight(check);
  const action = (kind: 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw', raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw failure();
        let { entry } = await exact(expected);
        const checked = checkedEntry(entry);
        if (kind === 'withdraw') return await withdrawPrepared(owner, entry);
        assertRecoveryOnline(check);
        await fence();
        if (checked.phase === 'withdrawn') throw failure();
        if (kind === 'submit' || kind === 'retry') {
          if (kind === 'submit' ? checked.phase !== 'prepared' : checked.phase !== 'attempted' || !env.canRetry?.())
            throw failure();
          bind(checked.original, true);
          await beforeSend(entry.id);
          if (kind === 'retry') {
            const existing = await client.inspect(checked.original);
            await fence();
            await exact(entry);
            if (existing.status !== 'unknown') {
              const done = await preserveOutcome(owner, entry, existing, scope);
              await fence();
              return done;
            }
          } else entry = await markAttempted(owner, entry, scope);
          await beforeSend(entry.id);
          await exact(entry);
          const ack = await client.save(checked.original);
          await fence();
          const done = await preserveOutcome(owner, entry, committedOutcome(scope, ack), scope);
          await fence();
          return done;
        }
        if (kind === 'cancel') {
          await beforeSend(entry.id);
          if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
            entry = await markCancellationPending(owner, entry);
          await beforeSend(entry.id);
        }
        await exact(entry);
        await fence();
        const outcome = await (kind === 'cancel' ? client.cancel(checked.original) : client.inspect(checked.original));
        await fence();
        const done = await preserveOutcome(owner, entry, outcome, scope);
        await fence();
        return done;
      } finally {
        release?.();
      }
    });
  };
  return {
    entries: () => readCopyRecoveryEntries(owner, scope, native, check),
    retain(raw: O) {
      const p = parseOriginal(raw);
      bind(p, true);
      return run('retain:' + dependencyIdentity(p, true), async () => {
        const release = await acquireLocalOriginalLock(owner);
        try {
          check();
          if (!release) throw failure();
          bind(p, true);
          return await retainOriginal(owner, p, native);
        } finally {
          release?.();
        }
      });
    },
    submit: (e: OriginalCommandEntry) => action('submit', e),
    retry: (e: OriginalCommandEntry) => action('retry', e),
    inspect: (e: OriginalCommandEntry) => action('inspect', e),
    cancel: (e: OriginalCommandEntry) => action('cancel', e),
    withdraw: (e: OriginalCommandEntry) => action('withdraw', e),
  };
}
