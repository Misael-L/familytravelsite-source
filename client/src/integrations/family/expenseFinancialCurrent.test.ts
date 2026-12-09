import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import reference from '../../../../family-backend/tests/expenseFxPublicationSqlFixture.json';
import {
  parseExpenseFinancialCurrent,
  parseReceiptFinancialCurrent,
  readExpenseFinancialCurrent,
} from './expenseFinancialCurrent';
import { expenseFxReceipts } from './expenseFxPublication';
import { receiptFinancials } from './receiptCurrentPublication';
const sdk = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@family/backend/supabase/expenseFxRpc', () => ({ expenseFxRpc: sdk.read }));
const fx = () => parseExpenseFxSnapshot(reference.records.direct_save_snapshot);
beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:58071');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  sdk.read.mockReset().mockResolvedValue(fx());
});
afterEach(() => vi.unstubAllEnvs());
it('reads full v3 for an old command without invoking either older reader', async () => {
  const current = fx(),
    legacy = vi.fn();
  expect(await readExpenseFinancialCurrent(current.scope.trip_id, true, legacy)).toEqual(current);
  expect(sdk.read).toHaveBeenCalledExactlyOnceWith('get_family_expense_snapshot_v3', {
    p_trip_id: current.scope.trip_id,
  });
  expect(legacy).not.toHaveBeenCalled();
});
it('keeps the complete parsed FX and receipt graph while reusing temporary money validation', () => {
  const current = fx(),
    result = parseExpenseFinancialCurrent(current, true);
  expect(result.fx).toEqual(current);
  expect(result.snapshot.format).toBe('family.expense-snapshot.v1');
  expect(result.receipts?.receipts).toEqual(current.receipts);
  expect(parseReceiptFinancialCurrent(current, true)).toEqual(current);
});
it.each(['money-v1', 'receipt-v2'] as const)('refuses %s in an FX cohort', (kind) => {
  const v2 = expenseFxReceipts(fx()),
    lower = kind === 'money-v1' ? receiptFinancials(v2) : v2;
  expect(() => parseExpenseFinancialCurrent(lower, true)).toThrow();
  expect(() => parseReceiptFinancialCurrent(lower, true)).toThrow();
});
it.each(['missing-fact', 'bad-count', 'wrong-fact-trip'] as const)('refuses a malformed v3: %s', (kind) => {
  const current = structuredClone(fx()) as any;
  if (kind === 'missing-fact') delete current.entries[0].fx;
  if (kind === 'bad-count') current.counts.fx_facts++;
  if (kind === 'wrong-fact-trip') current.entries[0].fx.trip_id = crypto.randomUUID();
  expect(() => parseExpenseFinancialCurrent(current, true)).toThrow();
  expect(() => parseReceiptFinancialCurrent(current, true)).toThrow();
});
it('refuses a closed FX qualification before authenticated I/O or current-state parsing', () => {
  const current = fx(),
    legacy = vi.fn();
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  expect(() => readExpenseFinancialCurrent(current.scope.trip_id, true, legacy)).toThrow();
  expect(() => parseExpenseFinancialCurrent(current, true)).toThrow();
  expect(() => parseReceiptFinancialCurrent(current, true)).toThrow();
  expect(sdk.read).not.toHaveBeenCalled();
  expect(legacy).not.toHaveBeenCalled();
});
it('retains a v3 request failure without a reduced-read retry', async () => {
  sdk.read.mockRejectedValueOnce(Error('Current FX read unavailable'));
  const legacy = vi.fn();
  await expect(readExpenseFinancialCurrent(fx().scope.trip_id, true, legacy)).rejects.toThrow('unavailable');
  expect(legacy).not.toHaveBeenCalled();
});
it('leaves v1/v2 callers unchanged and rejects unsolicited v3 data', async () => {
  const current = fx(),
    v2 = expenseFxReceipts(current),
    v1 = receiptFinancials(v2),
    legacy = vi.fn().mockResolvedValue(v2);
  expect(await readExpenseFinancialCurrent(current.scope.trip_id, false, legacy)).toEqual(v2);
  expect(parseExpenseFinancialCurrent(v1, false).snapshot).toEqual(v1);
  expect(parseExpenseFinancialCurrent(v2, false).receipts).toEqual(v2);
  expect(parseReceiptFinancialCurrent(v2, false)).toEqual(v2);
  expect(() => parseExpenseFinancialCurrent(current, false)).toThrow();
  expect(() => parseReceiptFinancialCurrent(current, false)).toThrow();
  expect(sdk.read).not.toHaveBeenCalled();
});
