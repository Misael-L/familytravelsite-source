import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseSnapshot, type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import type { BudgetItem } from '../../types';
import { projectExactExpenses } from './exactExpenseProjection';
import { FamilyApiError } from './repository';
import type { FamilyViews } from './views';

export type ExpensePublicationBundle = {
  familyExpenseSnapshot?: ExpenseSnapshot;
  budgetItems: BudgetItem[];
  trip: { id: number; currency?: string; family_calendar: { trip_revision: number } };
};
function financialRows(rows: BudgetItem[]) {
  return rows.map((row) => ({
    ...row,
    members: row.members?.map(({ username: _name, ...member }) => member),
  }));
}
/** The complete Trip must carry the same or a newer exact financial observation, never just projected numeric rows. */
export function assertExpenseCurrentPublication(
  current: ExpenseSnapshot,
  bundle: ExpensePublicationBundle,
  views: FamilyViews
) {
  const before = parseExpenseSnapshot(current),
    now = parseExpenseSnapshot(bundle.familyExpenseSnapshot);
  const changed = () =>
    new FamilyApiError(
      409,
      'expense_publication_changed',
      'The complete Trip and expense observations do not match. The original remains retained.'
    );
  if (
    expenseIdentity(before.scope) !== expenseIdentity(now.scope) ||
    now.trip_revision < before.trip_revision ||
    BigInt(now.collection_revision) < BigInt(before.collection_revision) ||
    bundle.trip.id !== views.ids.register('trip', now.scope.trip_id) ||
    bundle.trip.family_calendar.trip_revision !== now.trip_revision ||
    bundle.trip.currency !== (now.trip_currency_code ?? 'USD')
  )
    throw changed();
  if (
    now.collection_revision === before.collection_revision &&
    expenseIdentity({ entries: before.entries, counts: before.counts }) !==
      expenseIdentity({ entries: now.entries, counts: now.counts })
  )
    throw changed();
  const expected = projectExactExpenses(now, views);
  if (expenseIdentity(financialRows(bundle.budgetItems)) !== expenseIdentity(financialRows(expected)))
    throw changed();
  return now;
}
