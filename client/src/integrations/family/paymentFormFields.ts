import { decimalToMinor } from '@family/backend/lib/costs/exactMoney';
import { parseExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import { parsePaymentDesired, type PaymentDesired } from '@family/backend/lib/costs/paymentCommand';
import type { ExactPaymentState, SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { manualFxEffectiveTime } from './fxExpenseFormInput';
import type { ExpenseFormCurrency } from './newExpenseFormFields';
export class PaymentFieldIssue extends Error {
  constructor(readonly code: 'newConversion' | 'historicalAmount' | 'positiveAmount' | 'tripCurrency' | 'details') {
    super('Invalid payment fields: ' + code);
  }
}
export type PaymentFields = {
  from: string;
  to: string;
  amount: string;
  currency: string;
  rate: string;
  day: string;
  note: string;
  replace: boolean;
  effective: string;
};
export function paymentFieldsDesired(
  fields: PaymentFields,
  currencies: readonly ExpenseFormCurrency[],
  snapshot: SettlementSnapshot,
  prior?: ExactPaymentState
): PaymentDesired {
  let selection: PaymentDesired['fx_selection'];
  if (prior && !fields.replace) {
    if (fields.currency !== (prior.source.currency_code ?? '')) throw new PaymentFieldIssue('newConversion');
    if (prior.source.minor_unit === null) {
      if (fields.amount !== prior.source.amount) throw new PaymentFieldIssue('historicalAmount');
    } else if (decimalToMinor(fields.amount, prior.source.minor_unit) <= 0n)
      throw new PaymentFieldIssue('positiveAmount');
    selection = { format: 'family.expense-fx-selection.v1', mode: 'preserve' };
  } else {
    const source = currencies.find((c) => c.code === fields.currency),
      target = snapshot.currency;
    if (!source || !target) throw new PaymentFieldIssue('tripCurrency');
    selection = parseExpenseFxSelection({
      format: 'family.expense-fx-selection.v1',
      mode: 'replace',
      source: { currency_code: source.code, minor_unit: source.minorUnit },
      target,
      rate: fields.rate,
      provenance:
        source.code === target.currency_code
          ? { kind: 'identity' }
          : { kind: 'manual', effective_at: manualFxEffectiveTime(fields.effective) },
    });
  }
  const desired = parsePaymentDesired({
    format: 'family.payment-desired.v1',
    from_person_id: fields.from,
    to_person_id: fields.to,
    amount: fields.amount,
    fx_selection: selection,
    settled_on: fields.day || null,
    note: fields.note || null,
  });
  if (!desired) throw new PaymentFieldIssue('details');
  return desired;
}
