import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseExpenseReceiptSnapshot,
  type ExpenseReceiptSnapshot,
} from '@family/backend/lib/costs/expenseReceiptSnapshot';
import { parseExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import type { BudgetItem, LegacyBudgetItem } from '../../types';
import { projectExactExpenses } from './exactExpenseProjection';
import { assertExpenseCurrentPublication, type ExpensePublicationBundle } from './expenseCurrentPublication';
import { receiptFailure } from './receiptOriginal';
import type { FamilyViews } from './views';

export type ReceiptFile = {
  id: number;
  trip_id: number;
  filename: string;
  original_name: string;
  url: string;
  file_size?: number | null;
  mime_type?: string | null;
  deleted_at?: string | null;
};
/** Temporary financial projection for existing exact validation/display; never a read fallback or stored second representation. */
export function receiptFinancials(raw: ExpenseReceiptSnapshot) {
  const { receipts: _links, ...s } = parseExpenseReceiptSnapshot(raw);
  const { receipts: _count, ...counts } = s.counts;
  return parseExpenseSnapshot({ ...s, format: 'family.expense-snapshot.v1', counts });
}
export function projectReceiptExpenses(
  raw: ExpenseReceiptSnapshot,
  views: FamilyViews,
  files: readonly ReceiptFile[]
): LegacyBudgetItem[] {
  const snapshot = parseExpenseReceiptSnapshot(raw);
  const rows = projectExactExpenses(receiptFinancials(snapshot), views);
  return rows.map((row) => ({
    ...row,
    receipts: receiptLinks(snapshot, row.id, views, files),
  }));
}
export function receiptLinks(snapshot: ExpenseReceiptSnapshot, expense: number, views: FamilyViews, files: readonly ReceiptFile[]) {
  const trip = views.ids.register('trip', snapshot.scope.trip_id);
  if (new Set(files.map(f => f.id)).size !== files.length) throw receiptFailure();
  const byId = new Map(files.map(f => [f.id, f]));
  return snapshot.receipts
      .filter((r) => views.ids.register('expense', r.expense_id) === expense)
      .map((r) => {
        const id = views.ids.register('file', r.file_id),
          file = byId.get(id);
        if (!file || file.trip_id !== trip || file.deleted_at || file.url !== `/api/family/files/${id}/open`)
          throw receiptFailure();
        return {
          id,
          filename: file.filename,
          original_name: file.original_name,
          file_size: file.file_size,
          mime_type: file.mime_type,
          url: file.url,
        };
      });
}
export type ReceiptPublicationBundle = Omit<ExpensePublicationBundle, 'familyExpenseSnapshot'> & {
  familyExpenseSnapshot?: unknown;
  files: ReceiptFile[];
};
/** A complete v2 cohort, current file metadata and the native projection must agree before publication. */
export function assertReceiptCurrentPublication(
  current: ExpenseReceiptSnapshot,
  bundle: ReceiptPublicationBundle,
  views: FamilyViews
) {
  const before = parseExpenseReceiptSnapshot(current),
    now = parseExpenseReceiptSnapshot(bundle.familyExpenseSnapshot);
  assertExpenseCurrentPublication(
    receiptFinancials(before),
    {
      ...bundle,
      familyExpenseSnapshot: receiptFinancials(now),
      budgetItems: bundle.budgetItems.map(({ receipts: _links, ...r }) => r),
    },
    views
  );
  if (
    now.collection_revision === before.collection_revision &&
    expenseIdentity(now.receipts) !== expenseIdentity(before.receipts)
  )
    throw receiptFailure();
  const expected = projectReceiptExpenses(now, views, bundle.files);
  const links = (rows: BudgetItem[]) => rows.map((r) => ({ id: r.id, receipts: r.receipts }));
  if (expenseIdentity(links(expected)) !== expenseIdentity(links(bundle.budgetItems))) throw receiptFailure();
  return now;
}
