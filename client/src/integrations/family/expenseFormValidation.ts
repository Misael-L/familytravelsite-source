import { expenseId, parseExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFormCurrency, ExpenseFormPerson, ExpenseFormReceipt } from './newExpenseFormFields';
import { snapshotSelectedExpenseFormInput, type SelectedExpenseFormInput } from './selectedNewExpenseFormSession';
export function validExpenseFormInput(
  input: SelectedExpenseFormInput,
  people: ExpenseFormPerson[],
  currencies: ExpenseFormCurrency[],
  receipts: ExpenseFormReceipt[]
) {
  try {
    snapshotSelectedExpenseFormInput(input);
    expenseId(input.expense_id);
    const currency = currencies.find((c) => c.code === input.desired.currency_code);
    if (!currency || new Set(currencies.map((c) => c.code)).size !== currencies.length) return false;
    const d = parseExactExpenseDesired(input.desired, currency.minorUnit),
      ids = new Set(people.map((p) => p.id)),
      files = new Set(receipts.map((f) => f.id));
    if (
      ids.size !== people.length ||
      files.size !== receipts.length ||
      input.files.length > 64 ||
      input.files.some((f) => !(f instanceof File) || !f.size) ||
      (input.files.length && input.file_ids.length)
    )
      return false;
    return (
      [...d.shares, ...d.payers].every((p) => ids.has(p.person_id)) &&
      d.items.every((i) => i.person_ids.every((id) => ids.has(id))) &&
      input.file_ids.every((id) => files.has(expenseId(id)))
    );
  } catch {
    return false;
  }
}
