import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxDeleteContext, ExpenseFxDeleteOriginal } from '@family/backend/lib/costs/expenseFxDelete';
import type { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { costsExpenseDeletionQualified } from './costsExpenseDeletionQualification';
import { checkedExpenseEditBaseline, type ExpenseEditBaseline } from './existingExpenseForm';
import { expenseCommandFailure as deleteFailure } from './expenseCommandOriginal';
import { expenseFxFailure } from './expenseFxOriginal';
type Workspace = Awaited<ReturnType<typeof createAuthenticatedExpenseFxWorkspace>>;
type Controls = {
  trip: string;
  ready: () => unknown;
  check: () => void;
  submit: <T extends { status: string }>(work: () => Promise<T>) => Promise<T>;
};
export function assertExpenseDeleteObservation(
  context: Pick<ExpenseFxDeleteContext, 'money' | 'fx_state' | 'receipts'>,
  raw: ExpenseEditBaseline
) {
  const { snapshot, entry, receipts } = checkedExpenseEditBaseline(raw);
  if (
    expenseIdentity(context.money.scope) !== expenseIdentity(snapshot.scope) ||
    context.money.expense_id !== entry.state.id ||
    context.money.observation.trip_revision !== snapshot.trip_revision ||
    expenseIdentity(context.money.state) !== expenseIdentity(entry.state) ||
    expenseIdentity(context.fx_state) !== expenseIdentity(entry.fx) ||
    expenseIdentity(context.receipts) !== expenseIdentity(receipts)
  )
    throw deleteFailure('This expense changed. Close this form and reload Costs before removing it.');
}
/** Read review is separate from confirmation. One immutable original can enter the existing retained engine once. */
export function createSelectedFxExpenseDeleteSession(
  workspace: Workspace,
  controls: Controls,
  raw: ExpenseEditBaseline
) {
  const baseline = checkedExpenseEditBaseline(raw),
    operation = crypto.randomUUID();
  const check = () => {
    controls.check();
    if (!costsExpenseDeletionQualified() || baseline.snapshot.scope.trip_id !== controls.trip) throw expenseFxFailure();
  };
  check();
  controls.ready();
  let publication: 'direct' | 'propose' | undefined,
    reviewed: Promise<ExpenseFxDeleteOriginal> | undefined,
    original: ExpenseFxDeleteOriginal | undefined,
    result: ReturnType<Workspace['command']> | undefined;
  let state: 'idle' | 'reviewing' | 'reviewed' | 'sending' | 'held' | 'complete' = 'idle';
  return {
    state: () => state,
    review(choice: 'direct' | 'propose') {
      try {
        check();
        if (!['direct', 'propose'].includes(choice)) throw expenseFxFailure();
        if (publication) {
          if (choice !== publication || reviewed === undefined)
            throw deleteFailure('The original removal review is held. Close and reopen it.');
          return reviewed;
        }
        controls.ready();
        publication = choice;
        state = 'reviewing';
        reviewed = Promise.resolve().then(async () => {
          try {
            check();
            controls.ready();
            const access = await workspace.deletion.observe(baseline.expense_id);
            check();
            controls.ready();
            assertExpenseDeleteObservation(access.payload, baseline);
            if (!access.admission.commands || !access.payload.money.authority[choice])
              throw deleteFailure('You do not have permission for this removal.');
            const prepared = workspace.deletion.prepare(access, { operation_id: operation, publication: choice });
            if (
              prepared.command.operation_id !== operation ||
              prepared.command.expense_id !== baseline.expense_id ||
              prepared.command.publication !== choice ||
              expenseIdentity(prepared.command.context) !== expenseIdentity(access.payload)
            )
              throw expenseFxFailure();
            original = prepared;
            state = 'reviewed';
            return prepared;
          } catch (error) {
            state = 'held';
            throw error;
          }
        });
        return reviewed;
      } catch (error) {
        return Promise.reject(error);
      }
    },
    submit() {
      try {
        check();
        if (result !== undefined) return result;
        if (!original || state !== 'reviewed') throw deleteFailure('Review this removal before confirming it.');
        controls.ready();
        const prepared = original;
        state = 'sending';
        result = Promise.resolve().then(async () => {
          try {
            check();
            controls.ready();
            const outcome = await controls.submit(() => workspace.command(prepared, 'submit'));
            check();
            state = outcome.status === 'unknown' || outcome.status === 'none' ? 'held' : 'complete';
            return outcome;
          } catch (error) {
            state = 'held';
            throw error;
          }
        });
        return result;
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}
export type SelectedFxExpenseDeleteSession = ReturnType<typeof createSelectedFxExpenseDeleteSession>;
