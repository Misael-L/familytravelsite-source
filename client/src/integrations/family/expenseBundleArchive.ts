import { parseExpenseBundleOutcome, parseExpenseBundleReviewOutcome } from '@family/backend/lib/costs/expenseBundle';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import {
  checkedExpenseBundleResult,
  expenseBundleFailure,
  expenseBundleQueue,
  parseRetainedExpenseBundle,
  type RetainedExpenseBundle,
} from './expenseBundleOriginal';
import { prepareExpenseUploadClosure, writeExpenseUploadClosure } from './expenseUploadSelectionClosure';
import type { ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
type ExpenseBundleOutcome = ReturnType<typeof parseExpenseBundleOutcome>;
type ExpenseBundleReviewOutcome = ReturnType<typeof parseExpenseBundleReviewOutcome>;

type Result = ExpenseBundleOutcome | ExpenseBundleReviewOutcome;
const isReview = (p: RetainedExpenseBundle) => p.format === 'family.expense-bundle-review-intent.v1';
const domain = (p: RetainedExpenseBundle): 'expense_bundle_reviews' | 'expense_bundles' =>
  isReview(p) ? 'expense_bundle_reviews' : 'expense_bundles';
const proofFormat = (p: RetainedExpenseBundle) =>
  isReview(p) ? 'family.expense-bundle-review-proof.v1' : 'family.expense-bundle-command-proof.v1';
function originalRow(row: QueuedMutation) {
  const p = parseRetainedExpenseBundle(row.body);
  if (
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    row.status === 'syncing' ||
    !expenseBundleQueue.matches(row, p, row.tripId)
  )
    throw expenseBundleFailure();
  return p;
}
export function checkedExpenseBundleArchiveEntry(entry: OriginalCommandEntry) {
  const original = originalRow(entry.row);
  if (entry.id !== original.command.operation_id) throw expenseBundleFailure();
  if (entry.state === 'pending' && entry.proof === null) return { original, outcome: null, cancelling: true };
  const pending = entry.state === 'pending',
    proof = entry.proof as Record<string, unknown> | null;
  if (
    !proof ||
    typeof proof !== 'object' ||
    Array.isArray(proof) ||
    Object.keys(proof).sort().join(',') !== (pending ? 'format,previous_outcome' : 'format,outcome') ||
    proof.format !== (pending ? 'family.expense-bundle-cancellation.v1' : proofFormat(original)) ||
    (pending && isReview(original))
  )
    throw expenseBundleFailure();
  const outcome = checkedExpenseBundleResult(pending ? proof.previous_outcome : proof.outcome, original);
  if (pending ? outcome.status !== 'proposed' : outcome.status === 'unknown' || outcome.status !== entry.state)
    throw expenseBundleFailure();
  return { original, outcome, cancelling: pending };
}
export async function expenseBundleArchiveSnapshot(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw expenseBundleFailure();
  for (const d of ['expense_bundles', 'expense_bundle_reviews'] as const)
    for (const e of domains[d]) {
      const p = checkedExpenseBundleArchiveEntry(e).original;
      if (domain(p) !== d || e.row_sha256 !== (await packingDependencyHash(e.row, true))) throw expenseBundleFailure();
      owner.assertCurrent();
    }
  return { ...before, entries: [...domains.expense_bundles, ...domains.expense_bundle_reviews] };
}
export type ExpenseBundleArchiveSnapshot = Awaited<ReturnType<typeof expenseBundleArchiveSnapshot>>;
export function expenseBundleArchivedOriginal(
  before: ExpenseBundleArchiveSnapshot,
  p: RetainedExpenseBundle,
  native: number
) {
  const entry = before.entries.find((e) => e.id === p.command.operation_id);
  if (
    entry &&
    (!expenseBundleQueue.matches(entry.row, p, native) || !same(checkedExpenseBundleArchiveEntry(entry).original, p))
  )
    throw expenseBundleFailure();
  return entry ? structuredClone(entry) : undefined;
}
export function checkedExpenseBundleArchiveTransition(entry: OriginalCommandEntry, result: Result) {
  const prior = checkedExpenseBundleArchiveEntry(entry),
    checked = checkedExpenseBundleResult(result, prior.original);
  if (checked.status === 'unknown') {
    if (entry.state === 'pending' && !prior.outcome) return;
    throw expenseBundleFailure();
  }
  if (isReview(prior.original)) {
    if (
      entry.state !== 'pending' &&
      (!prior.outcome || result.status !== entry.state || !same(result.acknowledgement, prior.outcome.acknowledgement))
    )
      throw expenseBundleFailure();
    return;
  }
  checkAuthorTransition(entry, prior.outcome as ExpenseBundleOutcome | null, checked as ExpenseBundleOutcome);
}
function checkAuthorTransition(
  entry: OriginalCommandEntry,
  old: ExpenseBundleOutcome | null,
  next: ExpenseBundleOutcome
) {
  if (old?.acknowledgement?.proposal_id && next.acknowledgement?.proposal_id !== old.acknowledgement.proposal_id)
    throw expenseBundleFailure();
  if (
    (!['pending', 'proposed'].includes(entry.state) || (next.status === 'proposed' && old)) &&
    (next.status !== old?.status || !same(next.acknowledgement, old?.acknowledgement))
  )
    throw expenseBundleFailure();
}
function decisionSource(before: ExpenseBundleArchiveSnapshot, row: QueuedMutation) {
  const p = originalRow(row),
    d = domain(p),
    domains = originalCommandDomains(before.meta),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if (
    !domains ||
    (!old && !live) ||
    (old && !same(old.row, row)) ||
    (live && !same(live, row)) ||
    packingDependencyProtectedIds(before.rows).has(row.id)
  )
    throw expenseBundleFailure();
  return { p, d, domains, old, live };
}
function decisionEntry(
  row: QueuedMutation,
  p: RetainedExpenseBundle,
  old: OriginalCommandEntry | undefined,
  result: Result | null,
  hash: string
): OriginalCommandEntry {
  const prior = old ? checkedExpenseBundleArchiveEntry(old) : undefined;
  if (old && !['pending', 'proposed'].includes(old.state)) {
    if (!result) throw expenseBundleFailure();
    return old;
  }
  if (!isReview(p) && old && result?.status === 'proposed')
    return old.state === 'pending' && !prior?.outcome
      ? {
          ...old,
          proof: { format: 'family.expense-bundle-cancellation.v1', previous_outcome: structuredClone(result) },
        }
      : old;
  if (result)
    return {
      id: row.id,
      row: structuredClone(row),
      row_sha256: hash,
      state: result.status as OriginalCommandEntry['state'],
      proof: { format: proofFormat(p), outcome: structuredClone(result) },
    };
  if (old?.state === 'pending') return old;
  return {
    id: row.id,
    row: structuredClone(row),
    row_sha256: hash,
    state: 'pending',
    proof: prior?.outcome
      ? { format: 'family.expense-bundle-cancellation.v1', previous_outcome: structuredClone(prior.outcome) }
      : null,
  };
}
/** Persist cancellation before its request; preserve a checked terminal proof and exact original atomically. */
export async function preserveExpenseBundleDecision(
  owner: OriginalStayOwner,
  before: ExpenseBundleArchiveSnapshot,
  row: QueuedMutation,
  raw: Result | null,
  selection?: ExpenseUploadBinding
) {
  const { p, d, domains, old, live } = decisionSource(before, row);
  const result = raw === null ? null : checkedExpenseBundleResult(raw, p);
  if (result?.status === 'unknown') throw expenseBundleFailure();
  if (old && result) checkedExpenseBundleArchiveTransition(old, result);
  const hash = old?.row_sha256 ?? (await packingDependencyHash(row, true));
  const entry = decisionEntry(row, p, old, result, hash);
  checkedExpenseBundleArchiveEntry(entry);
  if (selection && (!result || entry.state === 'pending')) throw expenseBundleFailure();
  const closure = selection ? await prepareExpenseUploadClosure(selection, p, owner.db) : undefined;
  const next = originalCommandMetadata(before.meta, d, [...domains[d].filter((e) => e.id !== row.id), entry]);
  owner.assertCurrent();
  await owner.db.transaction(
    'rw',
    [
      owner.db.mutationQueue,
      owner.db.syncMeta,
      ...(closure
        ? [
            owner.db.familyExpenseUploads,
            owner.db.familyFileUploads,
            owner.db.familyExpenseUploadWithdrawals,
            owner.db.importFiles,
          ]
        : []),
    ],
    async () => {
      owner.assertCurrent();
      const rows = await owner.db.mutationQueue.toArray(),
        meta = await owner.db.syncMeta.get(KEY);
      owner.assertCurrent();
      if (!same(rows, before.rows) || !same(meta, before.meta)) throw expenseBundleFailure();
      if (closure) {
        if (await owner.db.importFiles.count()) throw expenseBundleFailure();
        await writeExpenseUploadClosure(owner.db, closure);
      }
      await owner.db.syncMeta.put(next);
      if (result && live) await owner.db.mutationQueue.delete(row.id);
      owner.assertCurrent();
    }
  );
  owner.assertCurrent();
  return structuredClone(entry);
}
