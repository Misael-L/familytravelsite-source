import { currencyUnit, decimalToMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { calculateExpenseFxMinor } from '@family/backend/lib/costs/expenseFxFact';
import { parseExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import { expenseFxFailure } from './expenseFxOriginal';
import type { ExpenseFormCurrency } from './newExpenseFormFields';
import { snapshotSelectedFxExpenseFormInput, type SelectedFxExpenseFormInput } from './selectedFxExpenseFormSession';
export function manualFxEffectiveTime(value: string) {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/.exec(value);
  if (!match) throw expenseFxFailure();
  return `${match[1]}:${match[2] ?? '00'}.${(match[3] ?? '').padEnd(6, '0')}Z`;
}
export function fxExpenseFormInput(args: {
  expense_id: string;
  desired: ExactExpenseDesired;
  currencies: ExpenseFormCurrency[];
  target: ExpenseFormCurrency;
  effectiveTime: string;
  publication: 'direct' | 'propose';
  file_ids: string[];
  files: File[];
}): SelectedFxExpenseFormInput {
  const { currencies, target, desired } = args;
  if (new Set(currencies.map((c) => c.code)).size !== currencies.length) throw expenseFxFailure();
  for (const c of currencies) {
    if (!/^[A-Z]{3}$/.test(c.code)) throw expenseFxFailure();
    currencyUnit(c.minorUnit);
  }
  const source = currencies.find((c) => c.code === desired.currency_code),
    currentTarget = currencies.find((c) => c.code === target.code);
  if (!source || !currentTarget || currentTarget.minorUnit !== target.minorUnit) throw expenseFxFailure();
  const identity = source.code === target.code;
  const selection = parseExpenseFxSelection({
    format: 'family.expense-fx-selection.v1',
    mode: 'replace',
    source: { currency_code: source.code, minor_unit: source.minorUnit },
    target: { currency_code: target.code, minor_unit: target.minorUnit },
    rate: desired.exchange_rate,
    provenance: identity
      ? { kind: 'identity' }
      : { kind: 'manual', effective_at: manualFxEffectiveTime(args.effectiveTime) },
  });
  return snapshotSelectedFxExpenseFormInput({
    expense_id: args.expense_id,
    desired,
    selection,
    publication: args.publication,
    file_ids: args.file_ids,
    files: args.files,
  });
}
export function fxExpenseFormPreview(input: SelectedFxExpenseFormInput) {
  const s = input.selection;
  if (s.mode !== 'replace') throw expenseFxFailure();
  const amount = decimalToMinor(input.desired.total, s.source.minor_unit).toString();
  const converted = calculateExpenseFxMinor(amount, s.source, s.target, s.rate);
  return `${minorToDecimal(converted.amount_minor, converted.minor_unit)} ${converted.currency_code}`;
}
