import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  parseExpensePlanningDeleteOutcome,
  parseExpensePlanningDeleteReviewOriginal,
  type ExpensePlanningDeleteAnyOriginal,
  type ExpensePlanningDeleteOutcome,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { parseExpensePlanningDeleteOriginal } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';
export type { ExpensePlanningDeleteAnyOriginal } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
export const expensePlanningDeleteFailure = () =>
  new FamilyApiError(
    409,
    'expense_planning_delete_original',
    'The saved removal request changed or is unavailable. Its original was preserved.'
  );
export function parseRetainedExpensePlanningDelete(raw: unknown): ExpensePlanningDeleteAnyOriginal {
  try {
    return (raw as { format?: unknown })?.format === 'family.expense-fx-delete-review-intent.v2'
      ? parseExpensePlanningDeleteReviewOriginal(raw)
      : parseExpensePlanningDeleteOriginal(raw);
  } catch {
    throw expensePlanningDeleteFailure();
  }
}
export const expensePlanningDeleteDomain = (p: ExpensePlanningDeleteAnyOriginal) =>
  p.format === 'family.expense-fx-delete-review-intent.v2'
    ? 'expense_planning_delete_reviews'
    : 'expense_planning_deletions';
export const expensePlanningDeleteOriginalUrl = (p: ExpensePlanningDeleteAnyOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/expense-planning-${p.format === 'family.expense-fx-delete-review-intent.v2' ? 'delete-reviews' : 'deletions'}/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(
  parseRetainedExpensePlanningDelete,
  expensePlanningDeleteOriginalUrl,
  'planning-aware removal'
);
export const expensePlanningDeleteQueue = { matches: queue.matches };
export const isExpensePlanningDeleteRow = (row: { url: string; body?: unknown }) =>
  /\/family\/expense-planning-(?:deletions|delete-reviews)(?:\/|$)/.test(row.url) ||
  ['family.expense-fx-delete-intent.v2', 'family.expense-fx-delete-review-intent.v2'].includes(
    String((row.body as { format?: unknown })?.format)
  );
export function assertExpensePlanningDeleteOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseRetainedExpensePlanningDelete(raw),
    db = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !db ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    db.source !== p.source_url ||
    db.user_id !== s.user_id ||
    db.person_id !== s.person_id ||
    db.family_id !== s.family_id
  )
    throw expensePlanningDeleteFailure();
  return p;
}
export function checkedExpensePlanningDeleteOutcome(
  raw: unknown,
  p: ExpensePlanningDeleteAnyOriginal,
  currentScope?: ExpenseScope
): ExpensePlanningDeleteOutcome {
  try {
    const o = parseExpensePlanningDeleteOutcome(raw, p);
    if (currentScope && expenseIdentity(o.current_scope) !== expenseIdentity(currentScope))
      throw expensePlanningDeleteFailure();
    return o;
  } catch {
    throw expensePlanningDeleteFailure();
  }
}
export const sameExpensePlanningDeleteOutcome = (a: ExpensePlanningDeleteOutcome, b: ExpensePlanningDeleteOutcome) =>
  expenseIdentity({ ...a, current_scope: { ...a.current_scope, session_id: null } }) ===
  expenseIdentity({ ...b, current_scope: { ...b.current_scope, session_id: null } });
