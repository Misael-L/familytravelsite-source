import { currencyUnit } from '@family/backend/lib/costs/exactMoney';
import { expenseId } from '@family/backend/lib/costs/expenseContract';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import type { ExpenseFormCurrency } from './newExpenseFormFields';
/** Only explicitly qualified catalog precisions; no browser guesses for currencies without one. */
export async function listExpenseFormCurrencies(): Promise<ExpenseFormCurrency[]> {
  const { data, error } = await getSupabaseBrowserClient().from('currencies').select('code,minor_unit').order('code');
  if (error) throw error;
  if (!Array.isArray(data)) throw Error('Expense currencies are unavailable.');
  const seen = new Set<string>(),
    result: ExpenseFormCurrency[] = [];
  for (const row of data) {
    if (typeof row.code !== 'string' || !/^[A-Z]{3}$/.test(row.code.trim()) || seen.has(row.code.trim()))
      throw Error('Expense currencies are unavailable.');
    seen.add(row.code.trim());
    if (row.minor_unit !== null) result.push({ code: row.code.trim(), minorUnit: currencyUnit(row.minor_unit) });
  }
  if (!result.length) throw Error('Expense currencies are unavailable.');
  return result;
}

/** Read the saved value separately: the dashboard header supplies a display fallback. */
export async function readExpenseFormTripCurrency(scope: {
  trip_id: string;
  family_id: string;
}): Promise<string | null> {
  const trip = expenseId(scope.trip_id),
    family = expenseId(scope.family_id);
  const { data, error } = await getSupabaseBrowserClient()
    .from('trips')
    .select('id,family_id,currency_code')
    .eq('id', trip)
    .eq('family_id', family)
    .maybeSingle();
  if (error) throw error;
  if (
    !data ||
    data.id !== trip ||
    data.family_id !== family ||
    (data.currency_code !== null && (typeof data.currency_code !== 'string' || !/^[A-Z]{3}$/.test(data.currency_code)))
  )
    throw Error('The saved Trip currency is unavailable.');
  return data.currency_code;
}
