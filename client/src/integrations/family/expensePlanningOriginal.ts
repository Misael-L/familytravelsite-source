import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseExpensePlanningOutcome,
  parseExpensePlanningOriginal as parseOriginal,
  type ExpensePlanningOriginal,
  type ExpensePlanningOutcome,
} from '@family/backend/lib/costs/expensePlanningCommand';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type { ExpensePlanningOriginal } from '@family/backend/lib/costs/expensePlanningCommand';
export const sameExpensePlanningOutcome = (a: ExpensePlanningOutcome, b: ExpensePlanningOutcome) =>
  expenseIdentity({ ...a, current_scope: { ...a.current_scope, session_id: null } }) ===
  expenseIdentity({ ...b, current_scope: { ...b.current_scope, session_id: null } });
export const expensePlanningFailure = () =>
  new FamilyApiError(
    409,
    'expense_planning_original',
    'The original planning change has changed or is unavailable. Its saved request was preserved.'
  );
export function parseExpensePlanningOriginal(raw: unknown): ExpensePlanningOriginal {
  try {
    return parseOriginal(raw);
  } catch {
    throw expensePlanningFailure();
  }
}
export const expensePlanningOriginalUrl = (p: ExpensePlanningOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/expense-planning/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(
  parseExpensePlanningOriginal,
  expensePlanningOriginalUrl,
  'planning change'
);
// No unproved acknowledge/delete path is exposed for this protocol.
export const expensePlanningQueue = { matches: queue.matches };
export function assertExpensePlanningOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseExpensePlanningOriginal(raw),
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
    throw expensePlanningFailure();
  return p;
}
export function checkedExpensePlanningOutcome(
  raw: unknown,
  original: ExpensePlanningOriginal,
  currentScope?: ExpenseScope
): ExpensePlanningOutcome {
  try {
    const result = parseExpensePlanningOutcome(raw, original.command);
    if (currentScope && expenseIdentity(result.current_scope) !== expenseIdentity(currentScope))
      throw expensePlanningFailure();
    return result;
  } catch {
    throw expensePlanningFailure();
  }
}
