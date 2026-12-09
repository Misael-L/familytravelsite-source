import type { ExactExpenseDesired, ExpenseScope, ExpenseTargets } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import type { TrekOfflineDb } from './offlineDb';
import type { SourceDatabaseOwner } from './sourceDatabase';

export const EXPENSE_UPLOAD_SELECTION_STORE = 'familyExpenseUploads';
/** Local selection awaiting registration. Never an executable financial command.
 * Upload originals own the bytes; this record binds their exact identities. */
type ExpenseUploadSelectionBody = {
  selection_id: string;
  source_url: string;
  scope: ExpenseScope;
  expense_id: string;
  publication: 'direct' | 'propose';
  targets: ExpenseTargets;
  currency_minor_unit: number;
  desired: ExactExpenseDesired;
  uploads: Array<{ id: string; requestId: string; originalKey: string }>;
};
export type ExpenseUploadSelection = ExpenseUploadSelectionBody &
  (
    | { format: 'family.expense-upload-selection.v1' }
    | { format: 'family.expense-upload-selection.v2'; fx_selection: Extract<ExpenseFxSelection, { mode: 'replace' }> }
  );
export type ExpenseUploadSelectionRow = {
  id: string;
  tripId: string;
  expenseId: string;
  owner: SourceDatabaseOwner;
  createdAt: number;
  original: ExpenseUploadSelection;
  originalKey: string;
};
/** Unknown generations stay protected; their absence cannot be inferred from a Trip index. */
export async function hasExpenseUploadSelection(db: Pick<TrekOfflineDb, 'familyExpenseUploads'>, tripId: string) {
  return (await db.familyExpenseUploads.toArray()).some(
    (row) =>
      row?.original?.format !== 'family.expense-upload-selection.v1' ||
      typeof row.tripId !== 'string' ||
      row.tripId === tripId
  );
}
