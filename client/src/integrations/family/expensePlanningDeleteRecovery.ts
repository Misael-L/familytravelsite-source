import { parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { createExpensePlanningDeleteCommandClient } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireLocalOriginalLock, acquireQueueLock } from '../../sync/queueLock';
import { costsQualificationEnabled } from './completeCostsProfile';
import { creationAffects } from './creationIntentQueue';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import {
  checkedExpensePlanningDeleteEntry,
  markExpensePlanningDeleteAttempted,
  markExpensePlanningDeleteCancellationPending,
  preserveExpensePlanningDeleteOutcome,
  readExpensePlanningDeleteJournal,
  retainExpensePlanningDelete,
  withdrawPreparedExpensePlanningDelete,
} from './expensePlanningDeleteJournal';
import {
  assertExpensePlanningDeleteOwner,
  expensePlanningDeleteFailure,
  parseRetainedExpensePlanningDelete,
  type ExpensePlanningDeleteAnyOriginal,
} from './expensePlanningDeleteOriginal';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity } from './packingBagDependencyContract';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
/** Explicit candidate or local rehearsal; existing production and native controls stay closed. */
export const expensePlanningDeleteQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION === 'local-journal-v2'
  );
type Client = ReturnType<typeof createExpensePlanningDeleteCommandClient>;
type Environment = {
  /** Bind the enclosing repository, source, actor, Trip mapping and screen lifetime. */
  assertCurrent(): void;
  canDispatch(): boolean;
  /** Live authenticated scope/header fence, independently supplied by the qualified host. */
  fence(): Promise<void>;
  /** Current admission and settled file/reference checks before any write request. */
  beforeSend(): Promise<void>;
};
/** Explicit journal orchestration. No default transport, UI admission, resend of
 * attempted work, optimistic cache mutation or reinterpretation of an old original. */
export function createExpensePlanningDeleteRecovery(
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
    if (nativeSurface || isNativeApp() !== nativeSurface || !expensePlanningDeleteQualificationEnabled())
      throw expensePlanningDeleteFailure();
  };
  check();
  const bind = (p: ExpensePlanningDeleteAnyOriginal, sameSession = false) => {
    check();
    assertExpensePlanningDeleteOwner(owner, p, native);
    if (!same(sameSession ? p.command.scope : { ...p.command.scope, session_id: scope.session_id }, scope))
      throw expensePlanningDeleteFailure();
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw expensePlanningDeleteFailure();
  };
  const fence = async () => {
    check();
    await env.fence();
    check();
  };
  const dispatch = () => {
    online();
    if (!env.canDispatch()) throw expensePlanningDeleteFailure();
  };
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readExpensePlanningDeleteJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected) || entry.row.tripId !== native) throw expensePlanningDeleteFailure();
    bind(checkedExpensePlanningDeleteEntry(entry).original);
    return { before, entry };
  };
  const pending = async (operation: string) => {
    const before = await readExpensePlanningDeleteJournal(owner),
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
      throw expensePlanningDeleteFailure();
  };
  const beforeSend = async (operation: string) => {
    dispatch();
    await fence();
    await pending(operation);
    await env.beforeSend();
    dispatch();
    await fence();
  };
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) {
      if (flight.key !== key) throw expensePlanningDeleteFailure();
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
  const action = (kind: 'submit' | 'inspect' | 'cancel' | 'withdraw', raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedExpensePlanningDeleteEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw expensePlanningDeleteFailure();
        let { entry } = await exact(expected);
        const checked = checkedExpensePlanningDeleteEntry(entry);
        if (kind === 'withdraw') return await withdrawPreparedExpensePlanningDelete(owner, entry);
        online();
        await fence();
        if (checked.phase === 'withdrawn') throw expensePlanningDeleteFailure();
        if (kind === 'submit') {
          if (checked.phase !== 'prepared') throw expensePlanningDeleteFailure();
          bind(checked.original, true);
          await beforeSend(entry.id);
          entry = await markExpensePlanningDeleteAttempted(owner, entry, scope);
          await beforeSend(entry.id);
          await exact(entry);
          const p = checked.original,
            ack =
              p.format === 'family.expense-fx-delete-review-intent.v2' ? await client.review(p) : await client.save(p);
          await fence();
          const outcome = {
            format: 'family.expense-fx-delete-outcome.v2',
            operation_id: entry.id,
            expense_id: ack.expense_id,
            current_scope: scope,
            status: ack.format === 'family.expense-fx-delete-ack.v2' ? ack.status : 'committed',
            acknowledgement: ack,
          };
          const done = await preserveExpensePlanningDeleteOutcome(owner, entry, outcome, scope);
          await fence();
          return done;
        }
        if (kind === 'cancel') {
          await beforeSend(entry.id);
          if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
            entry = await markExpensePlanningDeleteCancellationPending(owner, entry);
          await beforeSend(entry.id);
        }
        await exact(entry);
        await fence();
        const outcome = await client.outcome(checked.original, kind === 'cancel');
        await fence();
        const done = await preserveExpensePlanningDeleteOutcome(owner, entry, outcome, scope);
        await fence();
        return done;
      } finally {
        release?.();
      }
    });
  };
  return {
    async entries() {
      check();
      const state = await readExpensePlanningDeleteJournal(owner);
      check();
      return state.entries.filter((e) => {
        const p = checkedExpensePlanningDeleteEntry(e).original;
        if (p.command.scope.trip_id !== scope.trip_id) return false;
        if (e.row.tripId !== native) throw expensePlanningDeleteFailure();
        return true;
      });
    },
    retain(raw: ExpensePlanningDeleteAnyOriginal) {
      const p = parseRetainedExpensePlanningDelete(raw);
      bind(p, true);
      return run('retain:' + dependencyIdentity(p, true), async () => {
        const release = await acquireLocalOriginalLock(owner);
        try {
          check();
          if (!release) throw expensePlanningDeleteFailure();
          bind(p, true);
          return await retainExpensePlanningDelete(owner, p, native);
        } finally {
          release?.();
        }
      });
    },
    submit: (e: OriginalCommandEntry) => action('submit', e),
    inspect: (e: OriginalCommandEntry) => action('inspect', e),
    cancel: (e: OriginalCommandEntry) => action('cancel', e),
    withdraw: (e: OriginalCommandEntry) => action('withdraw', e),
  };
}
