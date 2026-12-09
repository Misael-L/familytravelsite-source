import type { ReceiptOutcome, ReceiptReviewOutcome } from '@family/backend/lib/costs/receiptCommands';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
import {
  checkedReceiptResult,
  parseRetainedReceipt,
  receiptFailure,
  receiptQueue,
  type RetainedReceipt,
} from './receiptOriginal';

type Result = ReceiptOutcome | ReceiptReviewOutcome;
const isReview = (p: RetainedReceipt) => p.format === 'family.expense-receipt-review-intent.v1';
const domain = (p: RetainedReceipt): 'receipt_reviews' | 'receipt_commands' =>
  isReview(p) ? 'receipt_reviews' : 'receipt_commands';
const proofFormat = (p: RetainedReceipt) =>
  isReview(p) ? 'family.receipt-review-proof.v1' : 'family.receipt-command-proof.v1';
function originalRow(row: QueuedMutation) {
  const p = parseRetainedReceipt(row.body);
  if (
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    row.status === 'syncing' ||
    !receiptQueue.matches(row, p, row.tripId)
  )
    throw receiptFailure();
  return p;
}
export function checkedReceiptArchiveEntry(entry: OriginalCommandEntry) {
  const original = originalRow(entry.row);
  if (entry.id !== original.command.operation_id) throw receiptFailure();
  if (entry.state === 'pending' && entry.proof === null) return { original, outcome: null, cancelling: true };
  const pending = entry.state === 'pending',
    proof = entry.proof as Record<string, unknown> | null;
  if (
    !proof ||
    typeof proof !== 'object' ||
    Array.isArray(proof) ||
    Object.keys(proof).sort().join(',') !== (pending ? 'format,previous_outcome' : 'format,outcome') ||
    proof.format !== (pending ? 'family.receipt-cancellation.v1' : proofFormat(original)) ||
    (pending && isReview(original))
  )
    throw receiptFailure();
  const outcome = checkedReceiptResult(pending ? proof.previous_outcome : proof.outcome, original);
  if (pending ? outcome.status !== 'proposed' : outcome.status === 'unknown' || outcome.status !== entry.state)
    throw receiptFailure();
  return { original, outcome, cancelling: pending };
}
export async function receiptArchiveSnapshot(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw receiptFailure();
  for (const d of ['receipt_commands', 'receipt_reviews'] as const)
    for (const e of domains[d]) {
      const p = checkedReceiptArchiveEntry(e).original;
      if (domain(p) !== d || e.row_sha256 !== (await packingDependencyHash(e.row, true))) throw receiptFailure();
      owner.assertCurrent();
    }
  return { ...before, entries: [...domains.receipt_commands, ...domains.receipt_reviews] };
}
export type ReceiptArchiveSnapshot = Awaited<ReturnType<typeof receiptArchiveSnapshot>>;
export function receiptArchivedOriginal(before: ReceiptArchiveSnapshot, p: RetainedReceipt, native: number) {
  const entry = before.entries.find((e) => e.id === p.command.operation_id);
  if (entry && (!receiptQueue.matches(entry.row, p, native) || !same(checkedReceiptArchiveEntry(entry).original, p)))
    throw receiptFailure();
  return entry ? structuredClone(entry) : undefined;
}
export function checkedReceiptArchiveTransition(entry: OriginalCommandEntry, result: Result) {
  const prior = checkedReceiptArchiveEntry(entry),
    checked = checkedReceiptResult(result, prior.original);
  if (checked.status === 'unknown') {
    if (entry.state === 'pending' && !prior.outcome) return;
    throw receiptFailure();
  }
  if (isReview(prior.original)) {
    if (
      entry.state !== 'pending' &&
      (!prior.outcome || result.status !== entry.state || !same(result.acknowledgement, prior.outcome.acknowledgement))
    )
      throw receiptFailure();
    return;
  }
  checkAuthorTransition(entry, prior.outcome as ReceiptOutcome | null, checked as ReceiptOutcome);
}
function checkAuthorTransition(entry: OriginalCommandEntry, old: ReceiptOutcome | null, next: ReceiptOutcome) {
  if (old?.acknowledgement?.proposal_id && next.acknowledgement?.proposal_id !== old.acknowledgement.proposal_id)
    throw receiptFailure();
  if (
    (!['pending', 'proposed'].includes(entry.state) || (next.status === 'proposed' && old)) &&
    (next.status !== old?.status || !same(next.acknowledgement, old?.acknowledgement))
  )
    throw receiptFailure();
}
function decisionSource(before: ReceiptArchiveSnapshot, row: QueuedMutation) {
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
    throw receiptFailure();
  return { p, d, domains, old, live };
}
function decisionEntry(
  row: QueuedMutation,
  p: RetainedReceipt,
  old: OriginalCommandEntry | undefined,
  result: Result | null,
  hash: string
): OriginalCommandEntry {
  const prior = old ? checkedReceiptArchiveEntry(old) : undefined;
  if (old && !['pending', 'proposed'].includes(old.state)) {
    if (!result) throw receiptFailure();
    return old;
  }
  if (!isReview(p) && old && result?.status === 'proposed')
    return old.state === 'pending' && !prior?.outcome
      ? { ...old, proof: { format: 'family.receipt-cancellation.v1', previous_outcome: structuredClone(result) } }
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
      ? { format: 'family.receipt-cancellation.v1', previous_outcome: structuredClone(prior.outcome) }
      : null,
  };
}
/** Persist cancellation before its request; preserve a checked terminal proof and exact original atomically. */
export async function preserveReceiptDecision(
  owner: OriginalStayOwner,
  before: ReceiptArchiveSnapshot,
  row: QueuedMutation,
  raw: Result | null
) {
  const { p, d, domains, old, live } = decisionSource(before, row);
  const result = raw === null ? null : checkedReceiptResult(raw, p);
  if (result?.status === 'unknown') throw receiptFailure();
  if (old && result) checkedReceiptArchiveTransition(old, result);
  const hash = old?.row_sha256 ?? (await packingDependencyHash(row, true));
  const entry = decisionEntry(row, p, old, result, hash);
  checkedReceiptArchiveEntry(entry);
  const next = originalCommandMetadata(before.meta, d, [...domains[d].filter((e) => e.id !== row.id), entry]);
  owner.assertCurrent();
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
    owner.assertCurrent();
    const rows = await owner.db.mutationQueue.toArray(),
      meta = await owner.db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(rows, before.rows) || !same(meta, before.meta)) throw receiptFailure();
    await owner.db.syncMeta.put(next);
    if (result && live) await owner.db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}
