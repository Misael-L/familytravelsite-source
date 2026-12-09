import { parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { RemovalCopyAck, createRemovalCopyClient } from '@family/backend/lib/costs/removalCopy';
import type {
  RemovalCopyRecoveryOutcome,
  createRemovalCopyCancellationClient,
} from '@family/backend/lib/costs/removalCopyCancellation';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireLocalOriginalLock, acquireQueueLock } from '../../sync/queueLock';
import { costsQualificationEnabled } from './completeCostsProfile';
import { creationAffects } from './creationIntentQueue';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity } from './packingBagDependencyContract';
import {
  checkedRemovalCopyEntry,
  markRemovalCopyAttempted,
  markRemovalCopyCancellationPending,
  preserveRemovalCopyOutcome,
  readRemovalCopyJournal,
  retainRemovalCopy,
  withdrawPreparedRemovalCopy,
} from './removalCopyJournal';
import {
  assertRemovalCopyOwner,
  parseRemovalCopyOriginal,
  removalCopyFailure,
  type RemovalCopyOriginal,
} from './removalCopyOriginal';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
/** Explicit candidate or local rehearsal; existing production and native controls stay closed. */
export const removalCopyQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION === 'local-journal-v2'
  );
type Client = Pick<ReturnType<typeof createRemovalCopyClient>, 'save'> &
  ReturnType<typeof createRemovalCopyCancellationClient>;
type Environment = {
  /** Bind the enclosing repository, source, actor, Trip mapping and screen lifetime. */
  assertCurrent(): void;
  canDispatch(): boolean;
  /** Explicit host qualification; old journal callers do not gain retry. */
  canRetry?(): boolean;
  /** Current scope cannot be inferred from the retained original or an old screen. */
  currentScope(): ExpenseScope;
  /** Live authenticated scope/header fence, independently supplied by the qualified host. */
  fence(): Promise<void>;
  /** Current admission and settled file/reference checks before any write request. */
  beforeSend(): Promise<void>;
};
async function assertNoPendingCopyWork(
  owner: OriginalStayOwner,
  scope: ExpenseScope,
  native: number,
  operation: string,
  check: () => void
) {
  const before = await readRemovalCopyJournal(owner),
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
    throw removalCopyFailure();
}
function createRecoveryFlight(check: () => void) {
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) {
      if (flight.key !== key) throw removalCopyFailure();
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
  const state = await readRemovalCopyJournal(owner);
  check();
  return state.entries.filter((e) => {
    const p = checkedRemovalCopyEntry(e).original;
    if (p.command.scope.trip_id !== scope.trip_id) return false;
    if (e.row.tripId !== native) throw removalCopyFailure();
    return true;
  });
}
function bindCopyOwner(owner: OriginalStayOwner, scope: ExpenseScope, native: number, check: () => void) {
  const bind = (p: RemovalCopyOriginal, sameSession = false) => {
    check();
    assertRemovalCopyOwner(owner, p, native);
    if (!same(sameSession ? p.command.scope : { ...p.command.scope, session_id: scope.session_id }, scope))
      throw removalCopyFailure();
  };
  return bind;
}
function assertRecoveryOnline(check: () => void) {
  check();
  if (isEffectivelyOffline()) throw removalCopyFailure();
}
function committedOutcome(scope: ExpenseScope, ack: RemovalCopyAck): RemovalCopyRecoveryOutcome {
  return {
    format: 'family.trip-planning-copy-outcome.v4',
    operation_id: ack.operation_id,
    current_scope: scope,
    status: 'committed',
    acknowledgement: ack,
    cancellation: null,
  };
}
/** Explicit journal orchestration. No default transport, UI admission, automatic
 * resend, optimistic cache mutation or reinterpretation of an old original. */
export function createRemovalCopyRecovery(
  owner: OriginalStayOwner,
  scopeValue: ExpenseScope,
  native: number,
  client: Client,
  env: Environment
) {
  const scope = Object.freeze(parseExpenseScope(scopeValue)),
    nativeSurface = isNativeApp();
  const check = () => {
    owner.assertCurrent();
    env.assertCurrent();
    if (
      nativeSurface ||
      isNativeApp() !== nativeSurface ||
      !removalCopyQualificationEnabled() ||
      !same(parseExpenseScope(env.currentScope()), scope)
    )
      throw removalCopyFailure();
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
    if (!env.canDispatch()) throw removalCopyFailure();
  };
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readRemovalCopyJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected) || entry.row.tripId !== native) throw removalCopyFailure();
    bind(checkedRemovalCopyEntry(entry).original);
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
    checkedRemovalCopyEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw removalCopyFailure();
        let { entry } = await exact(expected);
        const checked = checkedRemovalCopyEntry(entry);
        if (kind === 'withdraw') return await withdrawPreparedRemovalCopy(owner, entry);
        assertRecoveryOnline(check);
        await fence();
        if (checked.phase === 'withdrawn') throw removalCopyFailure();
        if (kind === 'submit' || kind === 'retry') {
          if (kind === 'submit' ? checked.phase !== 'prepared' : checked.phase !== 'attempted' || !env.canRetry?.())
            throw removalCopyFailure();
          bind(checked.original, true);
          await beforeSend(entry.id);
          if (kind === 'retry') {
            const existing = await client.inspect(checked.original);
            await fence();
            await exact(entry);
            if (existing.status !== 'unknown') {
              const done = await preserveRemovalCopyOutcome(owner, entry, existing, scope);
              await fence();
              return done;
            }
          } else entry = await markRemovalCopyAttempted(owner, entry, scope);
          await beforeSend(entry.id);
          await exact(entry);
          const ack = await client.save(checked.original);
          await fence();
          const done = await preserveRemovalCopyOutcome(owner, entry, committedOutcome(scope, ack), scope);
          await fence();
          return done;
        }
        if (kind === 'cancel') {
          await beforeSend(entry.id);
          if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
            entry = await markRemovalCopyCancellationPending(owner, entry);
          await beforeSend(entry.id);
        }
        await exact(entry);
        await fence();
        const outcome = await (kind === 'cancel' ? client.cancel(checked.original) : client.inspect(checked.original));
        await fence();
        const done = await preserveRemovalCopyOutcome(owner, entry, outcome, scope);
        await fence();
        return done;
      } finally {
        release?.();
      }
    });
  };
  return {
    entries: () => readCopyRecoveryEntries(owner, scope, native, check),
    retain(raw: RemovalCopyOriginal) {
      const p = parseRemovalCopyOriginal(raw);
      bind(p, true);
      return run('retain:' + dependencyIdentity(p, true), async () => {
        const release = await acquireLocalOriginalLock(owner);
        try {
          check();
          if (!release) throw removalCopyFailure();
          bind(p, true);
          return await retainRemovalCopy(owner, p, native);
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
