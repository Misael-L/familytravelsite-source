import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import {
  assertExpenseFxOriginalOwner,
  checkedExpenseFxResult,
  expenseFxFailure,
  expenseFxOriginalDomain,
  expenseFxQueue,
  expenseFxReviewOriginal,
  parseRetainedExpenseFx,
  type RetainedExpenseFx,
} from './expenseFxOriginal';
import { prepareExpenseFxUploadClosure, writeExpenseUploadClosure } from './expenseUploadSelectionClosure';
import type { ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
type Result = ReturnType<typeof checkedExpenseFxResult>;
type AuthorResult = Exclude<
  Result,
  { format: 'family.expense-fx-review-outcome.v1' | 'family.expense-fx-delete-review-outcome.v1' }
>;
const isReview = expenseFxReviewOriginal;
const domain = expenseFxOriginalDomain;
function proofFormat(p: RetainedExpenseFx) {
  return p.format.replace('-intent.v1', '-proof.v1');
}
function cancellationFormat(p: RetainedExpenseFx) {
  return p.format.replace('-intent.v1', '-cancellation.v1');
}
const fxDomains = [
  'expense_fx_commands',
  'expense_fx_reviews',
  'expense_fx_deletions',
  'expense_fx_delete_reviews',
] as const;
function originalRow(row: QueuedMutation) {
  const p = parseRetainedExpenseFx(row.body);
  if (
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    row.status === 'syncing' ||
    !expenseFxQueue.matches(row, p, row.tripId)
  )
    throw expenseFxFailure();
  return p;
}
export function checkedExpenseFxArchiveEntry(entry: OriginalCommandEntry) {
  const original = originalRow(entry.row);
  if (entry.id !== original.command.operation_id) throw expenseFxFailure();
  if (entry.state === 'pending' && entry.proof === null) return { original, outcome: null, cancelling: true };
  const pending = entry.state === 'pending',
    proof = entry.proof as Record<string, unknown> | null;
  if (
    !proof ||
    typeof proof !== 'object' ||
    Array.isArray(proof) ||
    Object.keys(proof).sort().join(',') !== (pending ? 'format,previous_outcome' : 'format,outcome') ||
    proof.format !== (pending ? cancellationFormat(original) : proofFormat(original)) ||
    (pending && isReview(original))
  )
    throw expenseFxFailure();
  const outcome = checkedExpenseFxResult(pending ? proof.previous_outcome : proof.outcome, original);
  if (pending ? outcome.status !== 'proposed' : outcome.status === 'unknown' || outcome.status !== entry.state)
    throw expenseFxFailure();
  return { original, outcome, cancelling: pending };
}
export async function expenseFxArchiveSnapshot(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw expenseFxFailure();
  for (const d of fxDomains)
    for (const e of domains[d]) {
      const p = assertExpenseFxOriginalOwner(owner, checkedExpenseFxArchiveEntry(e).original, e.row.tripId);
      if (domain(p) !== d || e.row_sha256 !== (await packingDependencyHash(e.row, true))) throw expenseFxFailure();
      owner.assertCurrent();
    }
  return { ...before, entries: fxDomains.flatMap((d) => domains[d]) };
}
export type ExpenseFxArchiveSnapshot = Awaited<ReturnType<typeof expenseFxArchiveSnapshot>>;
export function expenseFxArchivedOriginal(before: ExpenseFxArchiveSnapshot, p: RetainedExpenseFx, native: number) {
  const entry = before.entries.find((e) => e.id === p.command.operation_id);
  if (
    entry &&
    (!expenseFxQueue.matches(entry.row, p, native) || !same(checkedExpenseFxArchiveEntry(entry).original, p))
  )
    throw expenseFxFailure();
  return entry ? structuredClone(entry) : undefined;
}
export function checkedExpenseFxArchiveTransition(entry: OriginalCommandEntry, result: Result) {
  const prior = checkedExpenseFxArchiveEntry(entry),
    checked = checkedExpenseFxResult(result, prior.original);
  if (checked.status === 'unknown') {
    if (entry.state === 'pending' && !prior.outcome) return;
    throw expenseFxFailure();
  }
  if (isReview(prior.original)) {
    if (
      entry.state !== 'pending' &&
      (!prior.outcome || result.status !== entry.state || !same(result.acknowledgement, prior.outcome.acknowledgement))
    )
      throw expenseFxFailure();
    return;
  }
  checkAuthorTransition(entry, prior.outcome as AuthorResult | null, checked as AuthorResult);
}
function checkAuthorTransition(entry: OriginalCommandEntry, old: AuthorResult | null, next: AuthorResult) {
  if (old?.acknowledgement?.proposal_id && next.acknowledgement?.proposal_id !== old.acknowledgement.proposal_id)
    throw expenseFxFailure();
  if (
    (!['pending', 'proposed'].includes(entry.state) || (next.status === 'proposed' && old)) &&
    (next.status !== old?.status || !same(next.acknowledgement, old?.acknowledgement))
  )
    throw expenseFxFailure();
}
function decisionSource(before: ExpenseFxArchiveSnapshot, row: QueuedMutation) {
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
    throw expenseFxFailure();
  return { p, d, domains, old, live };
}
function decisionEntry(
  row: QueuedMutation,
  p: RetainedExpenseFx,
  old: OriginalCommandEntry | undefined,
  result: Result | null,
  hash: string
): OriginalCommandEntry {
  const prior = old ? checkedExpenseFxArchiveEntry(old) : undefined;
  if (old && !['pending', 'proposed'].includes(old.state)) {
    if (!result) throw expenseFxFailure();
    return old;
  }
  if (!isReview(p) && old && result?.status === 'proposed')
    return old.state === 'pending' && !prior?.outcome
      ? {
          ...old,
          proof: { format: cancellationFormat(p), previous_outcome: structuredClone(result) },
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
    proof: prior?.outcome ? { format: cancellationFormat(p), previous_outcome: structuredClone(prior.outcome) } : null,
  };
}
/** Persist cancellation before its request; preserve a checked terminal proof and exact original atomically. */
export async function preserveExpenseFxDecision(
  owner: OriginalStayOwner,
  before: ExpenseFxArchiveSnapshot,
  row: QueuedMutation,
  raw: Result | null,
  selection?: ExpenseUploadBinding
) {
  const { p, d, domains, old, live } = decisionSource(before, row);
  assertExpenseFxOriginalOwner(owner, p, row.tripId);
  const result = raw === null ? null : checkedExpenseFxResult(raw, p);
  if (result?.status === 'unknown') throw expenseFxFailure();
  if (old && result) checkedExpenseFxArchiveTransition(old, result);
  const hash = old?.row_sha256 ?? (await packingDependencyHash(row, true));
  const entry = decisionEntry(row, p, old, result, hash);
  checkedExpenseFxArchiveEntry(entry);
  if (selection && (!result || entry.state === 'pending')) throw expenseFxFailure();
  const closure = selection ? await prepareExpenseFxUploadClosure(selection, p, owner.db) : undefined;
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
      if (!same(rows, before.rows) || !same(meta, before.meta)) throw expenseFxFailure();
      if (closure) {
        if (await owner.db.importFiles.count()) throw expenseFxFailure();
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
