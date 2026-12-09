import { expenseId, expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseUploadSelectionRow } from '../../db/expenseUploadSelectionRows';
import type { ExpenseUploadWithdrawalRow } from '../../db/expenseUploadWithdrawalRows';
import { sourceOwner } from '../../db/sourceDatabase';
import { fields, requireValue } from './expenseUploadSelectionContract';
export function parseExpenseUploadWithdrawal(raw: unknown): ExpenseUploadWithdrawalRow {
  const r = fields(raw, 'format id tripId owner selectionKey createdAt');
  requireValue(r.format === 'family.expense-upload-withdrawal.v1');
  expenseId(r.id);
  expenseId(r.tripId);
  sourceOwner(r.owner);
  requireValue(
    typeof r.selectionKey === 'string' &&
      /^[a-f0-9]{64}$/.test(r.selectionKey) &&
      Number.isSafeInteger(r.createdAt) &&
      (r.createdAt as number) > 0
  );
  return structuredClone(raw) as ExpenseUploadWithdrawalRow;
}
export function bindExpenseUploadWithdrawal(raw: unknown, selection: ExpenseUploadSelectionRow) {
  const r = parseExpenseUploadWithdrawal(raw);
  requireValue(
    r.id === selection.id &&
      r.tripId === selection.tripId &&
      r.selectionKey === selection.originalKey &&
      expenseIdentity(r.owner) === expenseIdentity(selection.owner)
  );
  return r;
}
