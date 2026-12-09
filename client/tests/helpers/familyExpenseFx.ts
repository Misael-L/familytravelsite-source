import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import type { ExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import type { ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';

/** Model an explicitly recorded current fact; never use this to infer real legacy provenance. */
export function syntheticExpenseFxCurrent(base: ExpenseSnapshot | ExpenseReceiptSnapshot) {
  const receipts = 'receipts' in base ? base.receipts : [];
  return parseExpenseFxSnapshot({
    ...base,
    format: 'family.expense-snapshot.v3',
    receipts,
    counts: { ...base.counts, receipts: receipts.length, fx_facts: base.entries.length },
    entries: base.entries.map((e) => ({
      ...e,
      fx: {
        format: 'family.expense-fx-fact.v1',
        expense_id: e.state.id,
        trip_id: base.scope.trip_id,
        revision: '2',
        source: { currency_code: e.state.currency_code, minor_unit: e.state.currency_minor_unit },
        rate: e.state.exchange_rate,
        direction: 'target_per_source',
        target: { currency_code: e.state.currency_code === 'USD' ? 'EUR' : 'USD', minor_unit: 2 },
        provenance: { kind: 'manual', effective_at: null },
        recorded_at: '2026-12-05T00:00:00.000000Z',
        recorded_by_person_id: base.scope.person_id,
      },
    })),
  });
}

export const fxExpenseFormDesired: ExactExpenseDesired = {
  format: 'family.expense-aggregate.v1',
  name: 'Lunch',
  category: 'food',
  currency_code: 'EUR',
  total: '10.01',
  expense_date: null,
  note: null,
  reservation_id: null,
  exchange_rate: '1.25',
  split_mode: 'unallocated',
  shares: [],
  payers: [],
  items: [],
};
