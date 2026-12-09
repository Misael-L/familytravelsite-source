import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import {
  expenseIdentity,
  parseExactExpenseDesired,
  type ExactExpenseDesired,
} from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxContext } from '@family/backend/lib/costs/expenseFxObservation';
import { parseExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import {
  parseExpenseFxSnapshot,
  sameExpenseFxRate,
  type ExpenseFxSnapshot,
} from '@family/backend/lib/costs/expenseFxSnapshot';
import { expenseCommandFailure } from './expenseCommandOriginal';
import type { SelectedFxExpenseFormInput } from './selectedFxExpenseFormSession';
import { snapshotSelectedExpenseFormInput } from './selectedNewExpenseFormSession';
export type ExpenseEditBaseline = { snapshot: ExpenseFxSnapshot; expense_id: string };
export function checkedExpenseEditBaseline(raw: ExpenseEditBaseline) {
  const snapshot = parseExpenseFxSnapshot(raw.snapshot),
    entry = snapshot.entries.find((e) => e.state.id === raw.expense_id);
  if (!entry) throw expenseCommandFailure('This expense is no longer available. Reload Costs before editing.');
  const receipts = snapshot.receipts.filter((r) => r.expense_id === entry.state.id);
  return { snapshot, entry, receipts, expense_id: entry.state.id };
}
export function expenseEditDesired(raw: ExpenseEditBaseline): ExactExpenseDesired {
  const {
      entry: { state: s },
    } = checkedExpenseEditBaseline(raw),
    amount = (minor: string) => minorToDecimal(minor, s.currency_minor_unit);
  return parseExactExpenseDesired(
    {
      format: 'family.expense-aggregate.v1',
      name: s.name,
      category: s.category,
      currency_code: s.currency_code,
      total: amount(s.total_minor),
      expense_date: s.expense_date,
      note: s.note,
      reservation_id: s.reservation_id,
      exchange_rate: s.exchange_rate,
      split_mode: s.split_mode,
      shares:
        s.split_mode === 'equal' || s.split_mode === 'custom'
          ? s.shares.map((p) => ({
              person_id: p.person_id,
              amount: p.amount_minor === null ? null : amount(p.amount_minor),
            }))
          : [],
      payers: s.payers.map((p) => ({ person_id: p.person_id, amount: amount(p.amount_minor) })),
      items: s.items.map((i) => ({
        id: i.id,
        name: i.name,
        amount: amount(i.amount_minor),
        person_ids: [...i.person_ids],
      })),
    },
    s.currency_minor_unit
  );
}
/** Existing edits preserve recorded facts by default. New receipt bytes use the separate Files flow. */
export function snapshotExpenseEditInput(
  raw: SelectedFxExpenseFormInput,
  baseline: ExpenseEditBaseline
): SelectedFxExpenseFormInput {
  const { entry } = checkedExpenseEditBaseline(baseline);
  if (!raw || Object.keys(raw).sort().join(',') !== 'desired,expense_id,file_ids,files,publication,selection')
    throw expenseCommandFailure();
  const { selection: choice, ...base } = raw,
    input = snapshotSelectedExpenseFormInput(base),
    selection = parseExpenseFxSelection(choice);
  if (input.expense_id !== entry.state.id || input.files.length || input.file_ids.length > 128)
    throw expenseCommandFailure();
  const unit = selection.mode === 'replace' ? selection.source.minor_unit : entry.state.currency_minor_unit,
    desired = parseExactExpenseDesired(input.desired, unit);
  if (selection.mode === 'preserve') {
    if (
      desired.currency_code !== entry.state.currency_code ||
      !sameExpenseFxRate(desired.exchange_rate, entry.state.exchange_rate)
    )
      throw expenseCommandFailure('Choose a new conversion before changing the currency or rate.');
  } else if (
    desired.currency_code !== selection.source.currency_code ||
    !sameExpenseFxRate(desired.exchange_rate, selection.rate)
  )
    throw expenseCommandFailure();
  return { ...input, desired, selection };
}
/** A fresh authority/context read cannot silently rebase a mounted existing-expense draft. */
export function assertExpenseEditObservation(context: ExpenseFxContext, baseline: ExpenseEditBaseline) {
  const { snapshot, entry, receipts } = checkedExpenseEditBaseline(baseline);
  if (
    expenseIdentity(context.money.scope) !== expenseIdentity(snapshot.scope) ||
    context.money.expense_id !== entry.state.id ||
    expenseIdentity(context.money.state) !== expenseIdentity(entry.state) ||
    expenseIdentity(context.fx_state) !== expenseIdentity(entry.fx) ||
    expenseIdentity(context.receipts) !== expenseIdentity(receipts)
  )
    throw expenseCommandFailure('This expense changed. Close this form and reload Costs before editing.');
}
