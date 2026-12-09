import type { ExpenseReviewOutcome } from '@family/backend/lib/costs/expenseReview';
import {
  parseExpenseReviewOriginal,
  type ExpenseReviewOriginal,
} from '@family/backend/lib/costs/expenseReviewClient';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { checkedExpenseReviewResult, expenseReviewQueue } from './expenseReviewOriginal';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';

function changed(): never {
  throw expenseCommandFailure('Expense review recovery changed or is unsupported. Nothing was removed.');
}
function originalRow(row: QueuedMutation) {
  const p = parseExpenseReviewOriginal(row.body);
  if (
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    row.status === 'syncing' ||
    !expenseReviewQueue.matches(row, p, row.tripId)
  )
    changed();
  return p;
}
export function checkedExpenseReviewArchiveEntry(entry: OriginalCommandEntry) {
  const original = originalRow(entry.row);
  if (entry.id !== original.command.operation_id) changed();
  if (entry.state === 'pending' && entry.proof === null) return { original, outcome: null, cancelling: true };
  const proof = entry.proof as { format?: unknown; outcome?: unknown } | null;
  if (
    !proof ||
    typeof proof !== 'object' ||
    Array.isArray(proof) ||
    Object.keys(proof).sort().join(',') !== 'format,outcome' ||
    proof.format !== 'family.expense-review-proof.v1'
  )
    changed();
  const outcome = checkedExpenseReviewResult(proof.outcome, original);
  if (outcome.status === 'unknown' || outcome.status !== entry.state) changed();
  return { original, outcome, cancelling: false };
}
export function checkedExpenseReviewArchiveTransition(
  entry: OriginalCommandEntry,
  result: ExpenseReviewOutcome
) {
  const prior = checkedExpenseReviewArchiveEntry(entry);
  if (entry.state === 'pending') return;
  if (
    !prior.outcome ||
    result.status !== entry.state ||
    !same(result.acknowledgement, prior.outcome.acknowledgement)
  )
    changed();
}
export async function expenseReviewArchiveSnapshot(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const entries = originalCommandDomains(before.meta)?.expense_reviews;
  if (!entries) changed();
  for (const e of entries) {
    checkedExpenseReviewArchiveEntry(e);
    if (e.row_sha256 !== (await packingDependencyHash(e.row, true))) changed();
    owner.assertCurrent();
  }
  return { ...before, entries };
}
type Snapshot = Awaited<ReturnType<typeof expenseReviewArchiveSnapshot>>;
export function expenseReviewArchivedOriginal(
  before: Snapshot,
  original: ExpenseReviewOriginal,
  native: number
) {
  const p = parseExpenseReviewOriginal(original),
    entry = before.entries.find((e) => e.id === p.command.operation_id);
  if (
    entry &&
    (!expenseReviewQueue.matches(entry.row, p, native) ||
      !same(checkedExpenseReviewArchiveEntry(entry).original, p))
  )
    changed();
  return entry ? structuredClone(entry) : undefined;
}
function reviewDecisionSource(before: Snapshot, row: QueuedMutation) {
  const p = originalRow(row),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if (
    (!old && !live) ||
    (old && !same(old.row, row)) ||
    (live && !same(live, row)) ||
    packingDependencyProtectedIds(before.rows).has(row.id)
  )
    changed();
  return { p, old, live };
}
/** null durably cancels only an unreceived reviewer operation. It never decides or withdraws the business proposal. */
export async function preserveExpenseReviewDecision(
  owner: OriginalStayOwner,
  before: Snapshot,
  row: QueuedMutation,
  raw: ExpenseReviewOutcome | null
) {
  const { p, old, live } = reviewDecisionSource(before, row);
  const result = raw === null ? null : checkedExpenseReviewResult(raw, p);
  if (result?.status === 'unknown' || (!result && old && old.state !== 'pending')) changed();
  if (old && result) checkedExpenseReviewArchiveTransition(old, result);
  const entry: OriginalCommandEntry =
    old && old.state !== 'pending'
      ? old
      : {
          id: row.id,
          row: structuredClone(row),
          row_sha256: old?.row_sha256 ?? (await packingDependencyHash(row, true)),
          state: result ? (result.status as OriginalCommandEntry['state']) : 'pending',
          proof: result
            ? { format: 'family.expense-review-proof.v1', outcome: structuredClone(result) }
            : null,
        };
  checkedExpenseReviewArchiveEntry(entry);
  owner.assertCurrent();
  const next = originalCommandMetadata(before.meta, 'expense_reviews', [
    ...before.entries.filter((e) => e.id !== row.id),
    entry,
  ]);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
    owner.assertCurrent();
    const rows = await owner.db.mutationQueue.toArray(),
      meta = await owner.db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(rows, before.rows) || !same(meta, before.meta)) changed();
    await owner.db.syncMeta.put(next);
    if (result && live) await owner.db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}
