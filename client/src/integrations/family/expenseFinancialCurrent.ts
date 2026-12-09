import { parseExpenseFxSnapshot, type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { parseExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import { parseExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { expenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxReceipts } from './expenseFxPublication';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import type { PlannerReadGuard } from './plannerReadGuard';
import { receiptFinancials } from './receiptCurrentPublication';

/** Read/publication capability only. The retained command's dialect and bytes never change. */
export type ExpenseFinancialCurrentEnvironment = {
  expenseFx?: boolean;
  prepareFxCurrent?: (current: ExpenseFxSnapshot, guard: PlannerReadGuard) => Promise<OriginalStayPreparedRefresh>;
};
export function assertExpenseCurrentMode(fx: boolean | undefined) {
  if (fx && !expenseFxRecoveryQualificationEnabled()) throw expenseFxFailure();
}
/** FX cohorts must read v3 even when recovering a v1 command. Never retry using an older RPC. */
export function readExpenseFinancialCurrent(trip: string, fx: boolean | undefined, legacy: () => Promise<unknown>) {
  assertExpenseCurrentMode(fx);
  return fx ? expenseFxRpc('get_family_expense_snapshot_v3', { p_trip_id: trip }) : legacy();
}
/** Receipt checks can use either complete wire; the original full v3 is passed to its publisher. */
export function parseReceiptFinancialCurrent(raw: unknown, fx: boolean | undefined) {
  assertExpenseCurrentMode(fx);
  return fx ? parseExpenseFxSnapshot(raw) : parseExpenseReceiptSnapshot(raw);
}
/** Reduced money/receipt views are temporary validation inputs, never a publication fallback. */
export function parseExpenseFinancialCurrent(raw: unknown, mode: boolean | undefined) {
  assertExpenseCurrentMode(mode);
  const fx = mode ? parseExpenseFxSnapshot(raw) : undefined;
  const receipts = fx
    ? expenseFxReceipts(fx)
    : (raw as { format?: unknown } | null)?.format === 'family.expense-snapshot.v2'
      ? parseExpenseReceiptSnapshot(raw)
      : undefined;
  const snapshot = receipts ? receiptFinancials(receipts) : parseExpenseSnapshot(raw);
  return { snapshot, receipts, fx };
}
