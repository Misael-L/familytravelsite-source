import { legacyBudgetItems } from '../../utils/exactBudget';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxSnapshot, type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { parseExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import type { BudgetItem, LegacyBudgetItem } from '../../types';
import { expenseFxFailure } from './expenseFxOriginal';
import {
  assertReceiptCurrentPublication,
  projectReceiptExpenses,
  type ReceiptFile,
  type ReceiptPublicationBundle,
} from './receiptCurrentPublication';
import type { FamilyViews } from './views';
/** Temporary compatibility projection only. The retained/read financial source remains complete v3. */
export function expenseFxReceipts(raw: ExpenseFxSnapshot) {
  const s = parseExpenseFxSnapshot(raw),
    { fx_facts: _fx, ...counts } = s.counts;
  return parseExpenseReceiptSnapshot({
    ...s,
    format: 'family.expense-snapshot.v2',
    counts,
    entries: s.entries.map(({ fx: _fact, ...e }) => e),
  });
}
export function projectExpenseFxExpenses(
  raw: ExpenseFxSnapshot,
  views: FamilyViews,
  files: readonly ReceiptFile[]
): LegacyBudgetItem[] {
  const s = parseExpenseFxSnapshot(raw),
    base = projectReceiptExpenses(expenseFxReceipts(s), views, files);
  return base.map((row, index) => ({ ...row, family_fx: s.entries[index].fx }));
}
/** Both exact financial observations and all native money/receipt/FX projection bytes must agree. */
export function assertExpenseFxCurrentPublication(
  current: ExpenseFxSnapshot,
  bundle: ReceiptPublicationBundle,
  views: FamilyViews
) {
  const before = parseExpenseFxSnapshot(current),
    now = parseExpenseFxSnapshot(bundle.familyExpenseSnapshot);
  assertReceiptCurrentPublication(
    expenseFxReceipts(before),
    {
      ...bundle,
      familyExpenseSnapshot: expenseFxReceipts(now),
      budgetItems: legacyBudgetItems(bundle.budgetItems).map(({ family_fx: _fact, ...row }) => row),
    },
    views
  );
  if (
    now.collection_revision === before.collection_revision &&
    expenseIdentity(now.entries.map((e) => e.fx)) !== expenseIdentity(before.entries.map((e) => e.fx))
  )
    throw expenseFxFailure();
  const expected = projectExpenseFxExpenses(now, views, bundle.files);
  const facts = (rows: BudgetItem[]) => rows.map((r) => ({ id: r.id, family_fx: r.family_fx }));
  if (expenseIdentity(facts(expected)) !== expenseIdentity(facts(bundle.budgetItems))) throw expenseFxFailure();
  return now;
}
