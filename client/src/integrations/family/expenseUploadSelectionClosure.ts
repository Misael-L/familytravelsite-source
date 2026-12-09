import { checkTripFileUploadAttempt } from '@family/backend/supabase/tripFileUploadAttempt';
import type { TrekOfflineDb } from '../../db/offlineDb';
import { expenseBundleFailure } from './expenseBundleOriginal';
import {
  bindExpenseFxUploadSelection,
  bindExpenseUploadSelection,
  expenseUploadMetadata,
  parseExpenseUploadSelectionRow,
  type ExpenseUploadBinding,
} from './expenseUploadSelectionContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
import { checkedUploadRow } from './tripFileUploadRowContract';

function uploadOwner(selection: ExpenseUploadBinding) {
  const o = selection.row.owner;
  return {
    source: o.source,
    userId: o.user_id,
    familyId: o.family_id,
    personId: o.person_id,
    tripId: selection.row.tripId,
  };
}
/** Hashes and immutable byte validation belong outside the short write transaction. */
export function prepareExpenseUploadClosure(
  raw: ExpenseUploadBinding,
  original: unknown,
  db: Pick<TrekOfflineDb, 'familyFileUploads'>
) {
  return prepareClosure(raw, original, bindExpenseUploadSelection, db);
}
export function prepareExpenseFxUploadClosure(
  raw: ExpenseUploadBinding,
  original: unknown,
  db: Pick<TrekOfflineDb, 'familyFileUploads'>
) {
  return prepareClosure(raw, original, bindExpenseFxUploadSelection, db);
}
async function prepareClosure(
  raw: ExpenseUploadBinding,
  original: unknown,
  bind: (selection: ExpenseUploadBinding, original: unknown) => unknown,
  db: Pick<TrekOfflineDb, 'familyFileUploads'>
) {
  const selection = structuredClone(raw),
    row = parseExpenseUploadSelectionRow(selection.row);
  bind(selection, original);
  if ((await packingDependencyHash(row.original, true)) !== row.originalKey) throw expenseBundleFailure();
  const owner = uploadOwner(selection);
  for (const file of selection.files) {
    checkedUploadRow(file, row.owner, owner);
    await checkTripFileUploadAttempt(owner, file.original);
    const current = await db.familyFileUploads.get(file.id);
    if (!current || !same(expenseUploadMetadata(current), expenseUploadMetadata(file))) throw expenseBundleFailure();
    // Validate the bytes currently stored, not only the earlier captured Blob.
    await checkTripFileUploadAttempt(owner, current.original);
  }
  return selection;
}
/** Join the financial outcome's existing transaction. Never delete bytes,
 * metadata or the parent; future pending checks derive closure from the journal. */
export async function writeExpenseUploadClosure(
  db: Pick<TrekOfflineDb, 'familyExpenseUploads' | 'familyFileUploads' | 'familyExpenseUploadWithdrawals'>,
  selection: ExpenseUploadBinding
) {
  if (await db.familyExpenseUploadWithdrawals.get(selection.row.id)) throw expenseBundleFailure();
  if (!same(await db.familyExpenseUploads.get(selection.row.id), selection.row)) throw expenseBundleFailure();
  for (const file of selection.files) {
    const current = await db.familyFileUploads.get(file.id);
    if (!current || current.state === 'retained' || !same(expenseUploadMetadata(current), expenseUploadMetadata(file)))
      throw expenseBundleFailure();
  }
  for (const file of selection.files) await db.familyFileUploads.put({ ...file, state: 'confirmed' });
}
