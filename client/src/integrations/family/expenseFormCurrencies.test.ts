import { beforeEach, expect, it, vi } from 'vitest';
import { listExpenseFormCurrencies, readExpenseFormTripCurrency } from './expenseFormCurrencies';
const sdk = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), order: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
beforeEach(() => {
  vi.resetAllMocks();
  sdk.from.mockReturnValue(sdk);
  sdk.select.mockReturnValue(sdk);
  sdk.eq.mockReturnValue(sdk);
  sdk.order.mockResolvedValue({
    data: [
      { code: 'USD', minor_unit: 2 },
      { code: 'JPY', minor_unit: 0 },
      { code: 'XXX', minor_unit: null },
    ],
    error: null,
  });
});
it('reads qualified precision from the catalog and never guesses it for unknown currencies', async () => {
  expect(await listExpenseFormCurrencies()).toEqual([
    { code: 'USD', minorUnit: 2 },
    { code: 'JPY', minorUnit: 0 },
  ]);
  expect(sdk.from).toHaveBeenCalledExactlyOnceWith('currencies');
  expect(sdk.select).toHaveBeenCalledExactlyOnceWith('code,minor_unit');
  expect(sdk.order).toHaveBeenCalledExactlyOnceWith('code');
});
it.each([
  null,
  [],
  [{ code: 'USD', minor_unit: null }],
  [{ code: 'USD', minor_unit: 5 }],
  [{ code: 'usd', minor_unit: 2 }],
  [
    { code: 'USD', minor_unit: 2 },
    { code: 'USD', minor_unit: 2 },
  ],
])('refuses unqualified catalog %j', async (data) => {
  sdk.order.mockResolvedValue({ data, error: null });
  await expect(listExpenseFormCurrencies()).rejects.toThrow();
});
it('preserves a catalog read failure instead of substituting browser currency data', async () => {
  sdk.order.mockResolvedValue({ data: null, error: Error('Catalog unavailable') });
  await expect(listExpenseFormCurrencies()).rejects.toThrow('Catalog unavailable');
});

const scope = { trip_id: crypto.randomUUID(), family_id: crypto.randomUUID() };
it.each(['EUR', null])('reads the exact saved Trip currency %s with RLS scope filters', async (currency_code) => {
  sdk.maybeSingle.mockResolvedValue({
    data: { id: scope.trip_id, family_id: scope.family_id, currency_code },
    error: null,
  });
  expect(await readExpenseFormTripCurrency(scope)).toBe(currency_code);
  expect(sdk.from).toHaveBeenCalledExactlyOnceWith('trips');
  expect(sdk.select).toHaveBeenCalledExactlyOnceWith('id,family_id,currency_code');
  expect(sdk.eq.mock.calls).toEqual([
    ['id', scope.trip_id],
    ['family_id', scope.family_id],
  ]);
});
it.each([
  null,
  { currency_code: 'USD' },
  { id: scope.trip_id, family_id: scope.family_id },
  { id: scope.trip_id, family_id: scope.family_id, currency_code: 'usd' },
  { id: crypto.randomUUID(), family_id: scope.family_id, currency_code: 'USD' },
  { id: scope.trip_id, family_id: crypto.randomUUID(), currency_code: 'USD' },
])('refuses an unavailable or mismatched Trip currency row %j', async (data) => {
  sdk.maybeSingle.mockResolvedValue({ data, error: null });
  await expect(readExpenseFormTripCurrency(scope)).rejects.toThrow('The saved Trip currency is unavailable.');
});
it('preserves a saved Trip currency read error', async () => {
  sdk.maybeSingle.mockResolvedValue({ data: null, error: Error('Trip read failed') });
  await expect(readExpenseFormTripCurrency(scope)).rejects.toThrow('Trip read failed');
});
