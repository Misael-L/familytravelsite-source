import { decimalToMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { convertExpenseFxMinor, parseExpenseFxFact } from '@family/backend/lib/costs/expenseFxFact';
import type { LegacyBudgetItem as BudgetItem } from '../../types';
import type { CostsCtx } from './costsModel';
/** A Family fact names its historical target. Current Trip currency cannot replace it. */
function factOf(e: BudgetItem) {
  const f = parseExpenseFxFact(e.family_fx);
  if (f.source.currency_code !== e.currency?.toUpperCase())
    throw Error('Expense currency differs from its recorded FX source');
  return f;
}
function recorded(amount: number, e: BudgetItem) {
  const f = factOf(e);
  if (f.target === null) return null;
  if (!Number.isFinite(amount)) throw Error('Unsupported FX display amount');
  const minor = decimalToMinor(amount.toFixed(f.source.minor_unit), f.source.minor_unit);
  if (minor > BigInt(Number.MAX_SAFE_INTEGER) || minor < BigInt(Number.MIN_SAFE_INTEGER))
    throw Error('Exact FX display required');
  const converted = convertExpenseFxMinor(minor.toString(), f),
    n = BigInt(converted.amount_minor);
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER))
    throw Error('Exact FX display required');
  const value = Number(minorToDecimal(converted.amount_minor, converted.minor_unit));
  if (decimalToMinor(value.toFixed(converted.minor_unit), converted.minor_unit) !== n)
    throw Error('Exact FX display required');
  return { amount: value, currency: converted.currency_code };
}
export function familyFxBooked(amount: number, e: BudgetItem, ctx: CostsCtx) {
  const f = factOf(e);
  if (f.source.currency_code === ctx.displayCurrency.toUpperCase()) return amount;
  const target = recorded(amount, e);
  return target
    ? target.currency === ctx.displayCurrency.toUpperCase()
      ? target.amount
      : ctx.convert(target.amount, target.currency)
    : ctx.convert(amount, f.source.currency_code);
}
export function familyFxLine(amount: number, e: BudgetItem, ctx: CostsCtx, shown: number) {
  const f = factOf(e);
  if (!amount || f.source.currency_code === ctx.displayCurrency.toUpperCase()) return null;
  return {
    entered: { amount, currency: f.source.currency_code },
    into: recorded(amount, e) ?? { amount: shown, currency: ctx.displayCurrency },
  };
}
export function familyFxTripAmount(amount: number, e: BudgetItem, ctx: CostsCtx) {
  const f = factOf(e),
    trip = ctx.tripCurrency.toUpperCase();
  if (f.source.currency_code === trip) return amount;
  const target = recorded(amount, e);
  if (target?.currency === trip) return target.amount;
  const perTrip = ctx.convert(1, trip);
  if (!Number.isFinite(perTrip) || perTrip <= 0) throw Error('Current Trip conversion unavailable');
  return (target ? ctx.convert(target.amount, target.currency) : ctx.convert(amount, f.source.currency_code)) / perTrip;
}
export function familyFxDescription(e: BudgetItem) {
  if (!e.family_fx) return null;
  const f = factOf(e);
  if (f.target === null) return 'Historical exchange target unknown. Conversion uses a current estimate.';
  const basis =
    f.provenance.kind === 'provider'
      ? f.provenance.provider_key
      : f.provenance.kind === 'manual'
        ? 'Manual rate'
        : 'Same currency';
  return `Recorded rate: 1 ${f.source.currency_code} = ${f.rate} ${f.target.currency_code} · ${basis}`;
}
