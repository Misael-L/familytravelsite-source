import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxAck } from '@family/backend/lib/costs/expenseFxCommand';
import type { ExpenseFxDeleteAck } from '@family/backend/lib/costs/expenseFxDelete';
import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import {
  checkedExpenseFxResult,
  expenseFxFailure,
  expenseFxReviewOriginal,
  parseRetainedExpenseFx,
  type RetainedExpenseFx,
} from './expenseFxOriginal';
function businessAck(outcome: ReturnType<typeof checkedExpenseFxResult>): ExpenseFxAck | ExpenseFxDeleteAck | null {
  const a = outcome.acknowledgement;
  if (!a) return null;
  if (a.format === 'family.expense-fx-ack.v1') return a;
  if (a.format === 'family.expense-fx-delete-ack.v1') return a;
  return a.result;
}
/** A v3 cohort must follow the confirmed collection clock; original acknowledgements are historical evidence. */
export function checkedExpenseFxCurrent(
  raw: unknown,
  result: unknown,
  original: RetainedExpenseFx,
  scope: ExpenseScope
) {
  const p = parseRetainedExpenseFx(original),
    outcome = checkedExpenseFxResult(result, p),
    current = parseExpenseFxSnapshot(raw);
  if (outcome.status === 'unknown') throw expenseFxFailure();
  const business = expenseFxReviewOriginal(p) ? p.proposal.original_business : p.command;
  const ack = businessAck(outcome);
  if (
    expenseIdentity(current.scope) !== expenseIdentity(scope) ||
    current.trip_revision < (ack?.trip_revision_after ?? business.context.money.observation.trip_revision)
  )
    throw expenseFxFailure();
  if (ack?.status !== 'committed') return current;
  if (
    ack.collection_revision_after === null ||
    BigInt(current.collection_revision) < BigInt(ack.collection_revision_after)
  )
    throw expenseFxFailure();
  const entry = current.entries.find((e) => e.state.id === business.expense_id);
  const actual = {
    expense: entry?.state ?? null,
    fx: entry?.fx ?? null,
    receipts: current.receipts.filter((e) => e.expense_id === business.expense_id),
  };
  if (
    current.collection_revision === ack.collection_revision_after &&
    expenseIdentity(actual) !== expenseIdentity(ack.state_after)
  )
    throw expenseFxFailure();
  if (entry && ack.state_after?.expense && ack.state_after?.fx) {
    const before = ack.state_after;
    if (
      BigInt(entry.state.expense_revision) < BigInt(before.expense.expense_revision) ||
      BigInt(entry.fx.revision) < BigInt(before.fx.revision)
    )
      throw expenseFxFailure();
    if (
      entry.state.expense_revision === before.expense.expense_revision &&
      expenseIdentity(entry.state) !== expenseIdentity(before.expense)
    )
      throw expenseFxFailure();
    if (entry.fx.revision === before.fx.revision && expenseIdentity(entry.fx) !== expenseIdentity(before.fx))
      throw expenseFxFailure();
  }
  return current;
}
