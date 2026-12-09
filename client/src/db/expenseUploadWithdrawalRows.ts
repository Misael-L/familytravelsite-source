import type { SourceDatabaseOwner } from './sourceDatabase';
export const EXPENSE_UPLOAD_WITHDRAWAL_STORE = 'familyExpenseUploadWithdrawals';
/** Local abandonment only. This references the immutable selection and never
 * claims a remote financial cancellation, file registration or object deletion. */
export type ExpenseUploadWithdrawalRow = {
  format: 'family.expense-upload-withdrawal.v1';
  id: string;
  tripId: string;
  owner: SourceDatabaseOwner;
  selectionKey: string;
  createdAt: number;
};
