import { boundedMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { parseExpenseFxSnapshot, type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import type { ExactBudgetItem } from '../../types';
import { expenseFxReceipts } from './expenseFxPublication';
import { receiptLinks, type ReceiptFile } from './receiptCurrentPublication';
import type { FamilyViews } from './views';
/** All rows remain present with decimal strings and their canonical checked facts. Read only. */
export function projectSettlementExpenses(
  raw: ExpenseFxSnapshot,
  views: FamilyViews,
  files: readonly ReceiptFile[]
): ExactBudgetItem[] {
  const snapshot = parseExpenseFxSnapshot(raw),
    receipts = expenseFxReceipts(snapshot);
  return snapshot.entries.map((entry) => {
    const { state: s, created_at, fx } = entry,
      unit = s.currency_minor_unit,
      id = views.ids.register('expense', s.id);
    return {
      id,
      trip_id: views.ids.register('trip', s.trip_id),
      name: s.name,
      category: s.category,
      total_price: minorToDecimal(s.total_minor, unit),
      currency: s.currency_code,
      exchange_rate: s.exchange_rate,
      note: s.note,
      reservation_id: s.reservation_id ? views.ids.register('reservation', s.reservation_id) : null,
      expense_date: s.expense_date,
      sort_order: s.sort_order,
      created_at,
      ticket_json:
        s.split_mode === 'ticket'
          ? JSON.stringify({
              items: s.items.map((i) => ({
                id: i.id,
                name: i.name,
                price: minorToDecimal(i.amount_minor, unit),
                parts: i.person_ids.map((p) => views.ids.register('person', p)),
              })),
            })
          : null,
      members: s.shares.map((v) => {
        const paid = s.payers
            .filter((p) => p.person_id === v.person_id)
            .reduce((sum, p) => sum + boundedMinor(p.amount_minor), 0n),
          due = boundedMinor(v.effective_minor);
        return {
          user_id: views.ids.register('person', v.person_id),
          username: '',
          amount: v.amount_minor === null ? null : minorToDecimal(v.amount_minor, unit),
          paid: (due < 0n ? paid <= due : paid >= due) ? 1 : 0,
        };
      }),
      payers: s.payers.map((p) => ({
        user_id: views.ids.register('person', p.person_id),
        amount: minorToDecimal(p.amount_minor, unit),
      })),
      receipts: receiptLinks(receipts, id, views, files),
      family_fx: fx,
      family_exact: entry,
    };
  });
}
