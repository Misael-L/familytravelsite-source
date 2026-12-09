import { boundedMinor, decimalToMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { parseExpenseSnapshot, type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { splitEqualShares } from '@trek/shared';
import type { LegacyBudgetItem as BudgetItem } from '../../types';
import type { CompleteTripCompanions } from './completeTripCompanions';
import type { CostCategory } from './legacy/data/supabase/tripExpenses';
import type { FamilyViews } from './views';

/** Decimal-string compatibility input for validation only; never persist a second financial representation. */
export function expenseSnapshotCompanions(
  raw: ExpenseSnapshot
): Pick<CompleteTripCompanions, 'expenses' | 'shares' | 'payers'> {
  const snapshot = parseExpenseSnapshot(raw);
  return {
    expenses: snapshot.entries.map(({ state: s, created_at }) => ({
      id: s.id,
      trip_id: s.trip_id,
      name: s.name,
      category: s.category,
      total_amount: minorToDecimal(s.total_minor, s.currency_minor_unit),
      currency_code: s.currency_code,
      exchange_rate: s.exchange_rate,
      expense_date: s.expense_date,
      note: s.note,
      reservation_id: s.reservation_id,
      sort_order: s.sort_order,
      created_at,
      ticket_lines:
        s.split_mode === 'ticket'
          ? s.items.map((i) => ({
              id: i.id,
              name: i.name,
              price: minorToDecimal(i.amount_minor, s.currency_minor_unit),
              person_ids: i.person_ids,
            }))
          : null,
    })),
    shares: snapshot.entries.flatMap(({ state: s }) =>
      s.shares.map((v) => ({
        expense_id: s.id,
        person_id: v.person_id,
        amount: v.amount_minor === null ? null : minorToDecimal(v.amount_minor, s.currency_minor_unit),
      }))
    ),
    payers: snapshot.entries.flatMap(({ state: s }) =>
      s.payers.map((v) => ({
        expense_id: s.id,
        person_id: v.person_id,
        amount: minorToDecimal(v.amount_minor, s.currency_minor_unit),
      }))
    ),
  };
}
/** The existing display model uses numbers. Refuse an unsupported display rather than round stored money. */
function displayAmount(minor: string, unit: number) {
  const exact = boundedMinor(minor),
    value = Number(minorToDecimal(minor, unit));
  if (
    exact > BigInt(Number.MAX_SAFE_INTEGER) ||
    exact < BigInt(Number.MIN_SAFE_INTEGER) ||
    !Number.isFinite(value) ||
    (unit > 2 && exact % 10n ** BigInt(unit - 2) !== 0n) ||
    !Number.isSafeInteger(Math.round(value * 100)) ||
    decimalToMinor(value.toFixed(unit), unit) !== exact
  )
    throw new Error('This expense requires the exact-money display before it can be shown safely.');
  return value;
}
export function projectExactExpenses(
  raw: ExpenseSnapshot,
  views: FamilyViews,
  names: ReadonlyMap<string, string> = new Map()
): BudgetItem[] {
  const snapshot = parseExpenseSnapshot(raw);
  return snapshot.entries.map(({ state: s, created_at }) => {
    const unit = s.currency_minor_unit,
      rate = Number(s.exchange_rate);
    const rateUnits = (text: string) => {
      const [whole, fraction = ''] = text.split('.');
      return BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, '0'));
    };
    if (!Number.isFinite(rate) || rateUnits(rate.toFixed(8)) !== rateUnits(s.exchange_rate))
      throw new Error('This expense requires an exact exchange-rate display.');
    for (const line of s.items) displayAmount(line.amount_minor, unit);
    const item = views.expense(
      {
        id: s.id,
        tripId: s.trip_id,
        name: s.name,
        category: s.category as CostCategory,
        totalAmount: displayAmount(s.total_minor, unit),
        currencyCode: s.currency_code,
        exchangeRate: rate,
        expenseDate: s.expense_date,
        note: s.note,
        reservationId: s.reservation_id,
        sortOrder: s.sort_order,
        createdAt: created_at,
        ticketLines: null,
        shares: s.shares.map((v) => ({
          expenseId: s.id,
          personId: v.person_id,
          amount: v.amount_minor === null ? null : displayAmount(v.amount_minor, unit),
        })),
        payers: s.payers.map((v) => ({
          expenseId: s.id,
          personId: v.person_id,
          amount: displayAmount(v.amount_minor, unit),
        })),
      },
      names
    );
    // Preserve the server's historical/new allocation rule and signed refund semantics.
    item.members = s.shares.map((v) => {
      const paid = s.payers
        .filter((p) => p.person_id === v.person_id)
        .reduce((n, p) => n + boundedMinor(p.amount_minor), 0n);
      const due = boundedMinor(v.effective_minor);
      return {
        user_id: views.ids.register('person', v.person_id),
        username: names.get(v.person_id) ?? '',
        amount: v.amount_minor === null ? null : displayAmount(v.amount_minor, unit),
        paid: (due < 0n ? paid <= due : paid >= due) ? 1 : 0,
      };
    });
    if (s.split_mode === 'equal') {
      const native = splitEqualShares(Math.round(item.total_price * 100), item.members ?? [], item.id);
      if (
        s.shares.some((v) => {
          const projected = native[views.ids.register('person', v.person_id)];
          return decimalToMinor((projected / 100).toFixed(unit), unit) !== boundedMinor(v.effective_minor);
        })
      )
        throw new Error('This expense requires the exact allocation display before it can be shown safely.');
    }
    item.ticket_json =
      s.split_mode === 'ticket'
        ? JSON.stringify({
            items: s.items.map((v) => ({
              id: v.id,
              name: v.name,
              price: minorToDecimal(v.amount_minor, unit),
              parts: v.person_ids.map((id) => views.ids.register('person', id)),
            })),
          })
        : null;
    return item;
  });
}
