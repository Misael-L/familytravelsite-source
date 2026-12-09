import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxProposal } from '@family/backend/lib/costs/expenseFxReview';
/** Lossless display projection only; never reconstruct a command from this presentation. */
export function expenseStateDesiredForDisplay(
  state: NonNullable<ExpenseFxProposal['current_state']['expense']>
): ExactExpenseDesired {
  const amount = (minor: string) => minorToDecimal(minor, state.currency_minor_unit);
  return {
    format: 'family.expense-aggregate.v1',
    name: state.name,
    category: state.category,
    currency_code: state.currency_code,
    total: amount(state.total_minor),
    expense_date: state.expense_date,
    note: state.note,
    reservation_id: state.reservation_id,
    exchange_rate: state.exchange_rate,
    split_mode: state.split_mode,
    shares: state.shares.map((p) => ({ person_id: p.person_id, amount: amount(p.effective_minor) })),
    payers: state.payers.map((p) => ({ person_id: p.person_id, amount: amount(p.amount_minor) })),
    items: state.items.map((item) => ({
      id: item.id,
      name: item.name,
      amount: amount(item.amount_minor),
      person_ids: item.person_ids,
    })),
  };
}
