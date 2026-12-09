import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import Dexie from 'dexie';
import type { ExpenseUploadSelectionRow } from '../../db/expenseUploadSelectionRows';
import { offlineSourceOwner, type TrekOfflineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { checkedExpenseBundleArchiveEntry } from './expenseBundleArchive';
import { checkedExpenseFxArchiveEntry } from './expenseFxArchive';
import {
  bindExpenseFxUploadSelection,
  bindExpenseUploadSelection,
  parseExpenseUploadSelectionRow,
  requireValue,
  type ExpenseUploadBinding,
} from './expenseUploadSelectionContract';
import { bindExpenseUploadWithdrawal, parseExpenseUploadWithdrawal } from './expenseUploadWithdrawalContract';
import { packingDependencyHash } from './packingBagDependencyContract';
import { checkedUploadRow, originalKey } from './tripFileUploadRowContract';
export type ExpenseUploadStateDatabase = Pick<
  TrekOfflineDb,
  'familyExpenseUploads' | 'familyFileUploads' | 'familyExpenseUploadWithdrawals' | 'syncMeta' | 'mutationQueue'
>;
/** Financial completion and local draft withdrawal are distinct. Neither
 * record grants present permission or authorizes remote cleanup/replay. */
export function expenseUploadSelectionState(db: ExpenseUploadStateDatabase, trip: string, native: number) {
  return Dexie.waitFor(readState(db, trip, native));
}
async function readState(db: ExpenseUploadStateDatabase, trip: string, native: number) {
  const rows = (await db.familyExpenseUploads.toArray()).map(parseExpenseUploadSelectionRow);
  const withdrawals = (await db.familyExpenseUploadWithdrawals.toArray()).map(parseExpenseUploadWithdrawal);
  const pending: ExpenseUploadSelectionRow[] = [],
    withdrawn: ExpenseUploadSelectionRow[] = [];
  const withdrawnUploadIds = new Set<string>();
  if (!rows.length && !withdrawals.length) return { pending, withdrawn, withdrawnUploadIds };
  const owner = offlineSourceOwner();
  requireValue(owner && rows.every((r) => expenseIdentity(r.owner) === expenseIdentity(owner)));
  for (const decision of withdrawals) {
    const row = rows.find((r) => r.id === decision.id);
    requireValue(row);
    bindExpenseUploadWithdrawal(decision, row);
  }
  const own = rows.filter((r) => r.tripId === trip);
  if (!own.length) return { pending, withdrawn, withdrawnUploadIds };
  requireValue(Number.isSafeInteger(native) && native !== 0);
  const domains = originalCommandDomains(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
  requireValue(domains);
  const files = await db.familyFileUploads.toArray(),
    queue = await db.mutationQueue.toArray();
  for (const row of own) {
    const withdrawal = withdrawals.find((w) => w.id === row.id),
      fx = row.original.format === 'family.expense-upload-selection.v2',
      entry = (fx ? domains.expense_fx_commands : domains.expense_bundles).find((e) => e.id === row.id);
    if (withdrawal) {
      requireValue(
        !queue.some((r) => r.id === row.id) &&
          !Object.values(domains)
            .flat()
            .some((e) => e.id === row.id)
      );
      const selected = selectionFiles(row, files);
      await requireHashes(row, selected);
      selected.forEach((f) => withdrawnUploadIds.add(f.id));
      withdrawn.push(row);
      continue;
    }
    // Each parent requires its own checked financial dialect and confirmed files.
    // Legacy outcomes and individual registrations cannot settle an FX draft.
    if (!entry || entry.state === 'pending') {
      pending.push(row);
      continue;
    }
    requireValue(entry.row.tripId === native);
    const original = fx
        ? checkedExpenseFxArchiveEntry(entry).original
        : checkedExpenseBundleArchiveEntry(entry).original,
      selected = selectionFiles(row, files);
    (fx ? bindExpenseFxUploadSelection : bindExpenseUploadSelection)({ row, files: selected }, original);
    await requireHashes(row, selected);
    requireValue((await packingDependencyHash(entry.row, true)) === entry.row_sha256);
    if (selected.some((f) => f.state !== 'confirmed')) pending.push(row);
  }
  return { pending, withdrawn, withdrawnUploadIds };
}
function selectionFiles(row: ExpenseUploadSelectionRow, files: ExpenseUploadBinding['files']) {
  return row.original.uploads.map((ref) => {
    const file = files.find((f) => f.id === ref.id);
    requireValue(file);
    checkedUploadRow(file, row.owner, selectionOwner({ row, files: [] }));
    requireValue(
      file.tripId === row.tripId && file.requestId === ref.requestId && file.originalKey === ref.originalKey
    );
    return file;
  });
}
async function requireHashes(row: ExpenseUploadSelectionRow, files: ExpenseUploadBinding['files']) {
  requireValue((await packingDependencyHash(row.original, true)) === row.originalKey);
  const keys = await Promise.all(files.map((f) => originalKey(f.original)));
  requireValue(keys.every((key, index) => key === files[index].originalKey));
}
export function pendingExpenseUploadSelections(db: ExpenseUploadStateDatabase, trip: string, native: number) {
  return expenseUploadSelectionState(db, trip, native).then((s) => s.pending);
}
export function hasPendingExpenseUploadSelection(db: ExpenseUploadStateDatabase, trip: string, native: number) {
  return pendingExpenseUploadSelections(db, trip, native).then((rows) => rows.length > 0);
}
export function withdrawnExpenseUploadIds(db: ExpenseUploadStateDatabase, trip: string, native: number) {
  return expenseUploadSelectionState(db, trip, native).then((s) => s.withdrawnUploadIds);
}
export function selectionOwner(selection: ExpenseUploadBinding) {
  const o = selection.row.owner;
  return {
    source: o.source,
    userId: o.user_id,
    familyId: o.family_id,
    personId: o.person_id,
    tripId: selection.row.tripId,
  };
}
