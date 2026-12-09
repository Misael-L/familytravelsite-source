import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  paymentArchiveDomains,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
import {
  assertPaymentOriginalOwner,
  checkedPaymentResult,
  parseRetainedPayment,
  paymentOriginalDomain,
  paymentOriginalQueue,
  paymentRecoveryFailure,
  type RetainedPayment,
} from './paymentOriginal';

type Result = ReturnType<typeof checkedPaymentResult>;
const proofFormat = (p: RetainedPayment) => p.format.replace('-original.v1', '-proof.v1');
function originalRow(row: QueuedMutation) {
  const p = parseRetainedPayment(row.body);
  if (
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    row.status === 'syncing' ||
    !paymentOriginalQueue.matches(row, p, row.tripId)
  )
    throw paymentRecoveryFailure();
  return p;
}
export function checkedPaymentArchiveEntry(entry: OriginalCommandEntry) {
  const original = originalRow(entry.row);
  if (entry.id !== original.command.operation_id) throw paymentRecoveryFailure();
  if (entry.state === 'pending' && entry.proof === null) return { original, outcome: null, cancelling: true };
  const proof = entry.proof as Record<string, unknown> | null;
  if (
    !proof ||
    typeof proof !== 'object' ||
    Array.isArray(proof) ||
    Object.keys(proof).sort().join(',') !== 'format,outcome' ||
    proof.format !== proofFormat(original)
  )
    throw paymentRecoveryFailure();
  const outcome = checkedPaymentResult(proof.outcome, original);
  if (outcome.status === 'unknown' || outcome.status !== entry.state) throw paymentRecoveryFailure();
  return { original, outcome, cancelling: false };
}
/** A proposal-save receipt is terminal for its operation. Review and withdrawal have independent originals. */
export async function paymentArchiveSnapshot(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw paymentRecoveryFailure();
  for (const d of paymentArchiveDomains)
    for (const e of domains[d]) {
      const p = assertPaymentOriginalOwner(owner, checkedPaymentArchiveEntry(e).original, e.row.tripId);
      if (paymentOriginalDomain(p) !== d || e.row_sha256 !== (await packingDependencyHash(e.row, true)))
        throw paymentRecoveryFailure();
      owner.assertCurrent();
    }
  return { ...before, entries: paymentArchiveDomains.flatMap((d) => domains[d]) };
}
export type PaymentArchiveSnapshot = Awaited<ReturnType<typeof paymentArchiveSnapshot>>;
export function paymentArchivedOriginal(before: PaymentArchiveSnapshot, p: RetainedPayment, native: number) {
  const e = before.entries.find((e) => e.id === p.command.operation_id);
  if (e && (!paymentOriginalQueue.matches(e.row, p, native) || !same(checkedPaymentArchiveEntry(e).original, p)))
    throw paymentRecoveryFailure();
  return e ? structuredClone(e) : undefined;
}
function decisionSource(before: PaymentArchiveSnapshot, row: QueuedMutation) {
  const p = originalRow(row),
    d = paymentOriginalDomain(p),
    domains = originalCommandDomains(before.meta),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if (
    !domains ||
    (!old && !live) ||
    (old && !same(old.row, row)) ||
    (live && !same(live, row)) ||
    (old && old.state !== 'pending' && live) ||
    packingDependencyProtectedIds(before.rows).has(row.id)
  )
    throw paymentRecoveryFailure();
  return { p, d, domains, old, live };
}
/** Known operation receipts cannot regress, change effects or be replaced by another decision. */
export function checkedPaymentArchiveTransition(entry: OriginalCommandEntry, raw: unknown) {
  const prior = checkedPaymentArchiveEntry(entry),
    result = checkedPaymentResult(raw, prior.original);
  if (
    result.status === 'unknown' ||
    (entry.state !== 'pending' &&
      (!prior.outcome ||
        result.status !== prior.outcome.status ||
        !same(result.acknowledgement, prior.outcome.acknowledgement)))
  )
    throw paymentRecoveryFailure();
  return result;
}
/** Cancellation intent is durable before I/O. Only a validated known result can remove the live row. */
export async function preservePaymentDecision(
  owner: OriginalStayOwner,
  before: PaymentArchiveSnapshot,
  row: QueuedMutation,
  raw: Result | null
) {
  const { p, d, domains, old, live } = decisionSource(before, row);
  assertPaymentOriginalOwner(owner, p, row.tripId);
  const result = raw === null ? null : checkedPaymentResult(raw, p);
  if (result?.status === 'unknown') throw paymentRecoveryFailure();
  const prior = old ? checkedPaymentArchiveEntry(old) : undefined;
  if (
    old &&
    old.state !== 'pending' &&
    (!result ||
      !prior?.outcome ||
      result.status !== prior.outcome.status ||
      !same(result.acknowledgement, prior.outcome.acknowledgement))
  )
    throw paymentRecoveryFailure();
  const entry: OriginalCommandEntry =
    old && old.state !== 'pending'
      ? old
      : {
          id: row.id,
          row: structuredClone(row),
          row_sha256: old?.row_sha256 ?? (await packingDependencyHash(row, true)),
          state: result?.status ?? 'pending',
          proof: result ? { format: proofFormat(p), outcome: structuredClone(result) } : null,
        };
  checkedPaymentArchiveEntry(entry);
  const next = originalCommandMetadata(before.meta, d, [...domains[d].filter((e) => e.id !== row.id), entry]);
  owner.assertCurrent();
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
    owner.assertCurrent();
    const rows = await owner.db.mutationQueue.toArray(),
      meta = await owner.db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(rows, before.rows) || !same(meta, before.meta)) throw paymentRecoveryFailure();
    await owner.db.syncMeta.put(next);
    if (result && live) await owner.db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}
