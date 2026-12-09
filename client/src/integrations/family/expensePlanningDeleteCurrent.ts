import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxSnapshot, type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import type {
  ExpensePlanningDeleteAnyOriginal,
  ExpensePlanningDeleteBusinessContext,
  ExpensePlanningDeleteOutcome,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { checkedExpensePlanningDeleteOutcome, expensePlanningDeleteFailure } from './expensePlanningDeleteOriginal';
/** Historical terminal evidence supplies lower bounds, never a replacement current view. */
export function checkedExpensePlanningDeleteCurrent(
  raw: unknown,
  result: unknown,
  original: ExpensePlanningDeleteAnyOriginal,
  scope: ExpenseScope
) {
  const outcome = checkedExpensePlanningDeleteOutcome(result, original, scope),
    current = parseExpenseFxSnapshot(raw);
  if (outcome.status === 'unknown') throw expensePlanningDeleteFailure();
  const context =
    original.format === 'family.expense-fx-delete-intent.v2' ? original.command.context : original.proposal.context;
  const ack = outcome.acknowledgement;
  if (
    expenseIdentity(current.scope) !== expenseIdentity(scope) ||
    current.trip_revision < (ack?.trip_revision_after ?? context.money.observation.trip_revision) ||
    BigInt(current.collection_revision) <
      BigInt(ack?.collection_revision_after ?? context.observation.expense_collection_revision)
  )
    throw expensePlanningDeleteFailure();
  assertSameClock(current, context, ack);
  return current;
}

function assertSameClock(
  current: ExpenseFxSnapshot,
  context: ExpensePlanningDeleteBusinessContext,
  ack: ExpensePlanningDeleteOutcome['acknowledgement']
) {
  // Equal collection clocks must agree on whether this removal took effect.
  // A later clock may legitimately show a newer state; never overwrite it from an acknowledgement.
  if (
    ack?.removed &&
    current.collection_revision === ack.collection_revision_after &&
    (current.entries.some((e) => e.state.id === ack.expense_id) ||
      current.receipts.some((e) => e.expense_id === ack.expense_id))
  )
    throw expensePlanningDeleteFailure();
  const clock = ack?.collection_revision_after ?? context.observation.expense_collection_revision;
  if (!ack?.removed && current.collection_revision === clock) {
    const entry = current.entries.find((e) => e.state.id === context.money.expense_id);
    if (
      !entry ||
      expenseIdentity({
        state: entry.state,
        fx: entry.fx,
        receipts: current.receipts.filter((e) => e.expense_id === context.money.expense_id),
      }) !== expenseIdentity({ state: context.money.state, fx: context.fx_state, receipts: context.receipts })
    )
      throw expensePlanningDeleteFailure();
  }
}
