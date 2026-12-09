import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { TrekOfflineDb } from '../../db/offlineDb';
import { captureReadSession } from '../../sync/readSession';
import type { RetainedExpenseBundle } from './expenseBundleOriginal';
import { expenseBundleFailure } from './expenseBundleOriginal';
import type { RetainedExpenseFx } from './expenseFxOriginal';
import {
  bindExpenseFxUploadSelection,
  bindExpenseUploadSelection,
  expenseUploadMetadata,
  type ExpenseUploadBinding,
} from './expenseUploadSelectionContract';
import {
  pendingExpenseUploadSelections,
  selectionOwner,
  withdrawnExpenseUploadIds,
} from './expenseUploadSelectionState';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
import { checkedUploadRow } from './tripFileUploadRowContract';

type Database = Pick<
  TrekOfflineDb,
  'familyExpenseUploads' | 'familyFileUploads' | 'syncMeta' | 'mutationQueue' | 'familyExpenseUploadWithdrawals'
>;
export async function readExpenseUploadCommandBinding(
  repo: FamilyFrontendRepository,
  original: RetainedExpenseBundle,
  scope: ExpenseScope,
  check: () => void
) {
  if (original.format !== 'family.expense-bundle-intent.v1') return null;
  return readBinding(repo, original, scope, check, bindExpenseUploadSelection);
}
export async function readExpenseFxUploadCommandBinding(
  repo: FamilyFrontendRepository,
  original: RetainedExpenseFx,
  scope: ExpenseScope,
  check: () => void
) {
  if (original.format !== 'family.expense-fx-intent.v1') return null;
  return readBinding(repo, original, scope, check, bindExpenseFxUploadSelection);
}
async function readBinding(
  repo: FamilyFrontendRepository,
  original: { source_url: string; command: { operation_id: string } },
  scope: ExpenseScope,
  check: () => void,
  bind: (selection: ExpenseUploadBinding, original: unknown) => unknown
) {
  check();
  const local = captureReadSession(),
    id = original.command.operation_id;
  const raw = await local.db.familyExpenseUploads.get(id);
  check();
  if (!raw) return null;
  const store = await openExpenseUploadSelectionStore(repo, {
    source: original.source_url,
    scope,
    check,
    fence: async () => check(),
    preflight: async () => {
      throw expenseBundleFailure();
    },
  });
  const selected = await store.read(id);
  check();
  bind(selected, original);
  return selected;
}
/** Exact selected descriptors only. Complete Blob hashes are checked when the
 * binding is read and again before the financial original is archived. */
export async function assertExpenseUploadBinding(db: Database, selection: ExpenseUploadBinding, native: number) {
  const parent = await db.familyExpenseUploads.get(selection.row.id);
  if (!same(parent, selection.row)) throw expenseBundleFailure();
  const rows = await db.familyFileUploads.toArray(),
    ids = new Set(selection.files.map((f) => f.id));
  const inactive = await withdrawnExpenseUploadIds(db, selection.row.tripId, native);
  if (await db.familyExpenseUploadWithdrawals.get(selection.row.id)) throw expenseBundleFailure();
  const owner = selectionOwner(selection);
  for (const row of rows) {
    checkedUploadRow(row, selection.row.owner, owner);
    if (row.tripId === selection.row.tripId && !ids.has(row.id) && row.state !== 'confirmed' && !inactive.has(row.id))
      throw expenseBundleFailure();
  }
  for (const file of selection.files) {
    const current = rows.find((f) => f.id === file.id);
    if (!current || current.state === 'retained' || !same(expenseUploadMetadata(current), expenseUploadMetadata(file)))
      throw expenseBundleFailure();
  }
  const pending = await pendingExpenseUploadSelections(db, selection.row.tripId, native);
  if (pending.some((p) => p.id !== selection.row.id)) throw expenseBundleFailure();
}
