import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import type { captureWriteSession } from '../../sync/writeSession';
import {
  bookingLifecycleIntent,
  bookingLifecycleUrl,
  boundLifecycle,
  checkedLifecycleOutcome,
  isLifecycleReview,
  lifecycleFailure,
  sameLifecycle,
  type BookingLifecycleIntent,
  type BookingLifecycleOutcome,
} from './bookingLifecycleContract';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
type Owner = ReturnType<typeof captureWriteSession>;
/** One original namespace for lifecycle commands and reviews; generic replay stays on v2. */
export const BOOKING_LIFECYCLE_QUEUE_SCHEMA = 19;
const keys = new Set([
  'id',
  'tripId',
  'method',
  'url',
  'body',
  'createdAt',
  'status',
  'attempts',
  'lastError',
  'retentionPolicy',
  'schemaVersion',
  'buildVersion',
]);
const changed = (): never =>
  lifecycleFailure('The original booking lifecycle work or recovery journal changed. Nothing was removed.');
export const lifecycleIntentUrl = (p: BookingLifecycleIntent) =>
  bookingLifecycleUrl(p.command.scope.trip_id) + (isLifecycleReview(p) ? '/reviews' : '/commands');
export function parseBookingLifecycleRow(row: QueuedMutation) {
  if (
    Object.keys(row).some((k) => !keys.has(k)) ||
    row.status !== 'pending' ||
    row.attempts !== 0 ||
    row.lastError !== null ||
    row.schemaVersion !== BOOKING_LIFECYCLE_QUEUE_SCHEMA ||
    row.retentionPolicy !== 'family-original-v1' ||
    row.method !== 'POST' ||
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    !Number.isFinite(row.createdAt) ||
    typeof row.buildVersion !== 'string'
  )
    changed();
  boundLifecycle(row.body);
  const p = bookingLifecycleIntent.parse(row.body);
  if (!sameLifecycle(p, row.body) || row.id !== p.command.operation_id || row.url !== lifecycleIntentUrl(p)) changed();
  return p;
}
// Archive committed means a durable dispatch decision, including a proposal or superseded review; not a published edit.
const decision = (p: BookingLifecycleOutcome): OriginalCommandEntry['state'] =>
  p.status === 'cancelled' ? 'cancelled' : 'committed';
/** A withdrawal retains its original proposal receipt while the cancellation is unresolved. */
export function lifecyclePreviousOutcome(p: BookingLifecycleIntent, entry: OriginalCommandEntry | undefined) {
  if (!entry) return null;
  if (entry.state !== 'pending') return checkedLifecycleOutcome(p, entry.proof);
  if (entry.proof === null) return null;
  const witness = entry.proof as { format?: unknown; previous_outcome?: unknown };
  if (
    !witness ||
    typeof witness !== 'object' ||
    Object.keys(witness).sort().join(',') !== 'format,previous_outcome' ||
    witness.format !== 'family.booking-lifecycle-cancellation.v1'
  )
    changed();
  const previous = checkedLifecycleOutcome(p, witness.previous_outcome);
  if (previous.status !== 'proposed' || isLifecycleReview(p)) changed();
  return previous;
}
export function assertLifecycleDecisionTransition(
  p: BookingLifecycleIntent,
  entry: OriginalCommandEntry | undefined,
  result: BookingLifecycleOutcome
) {
  const previous = lifecyclePreviousOutcome(p, entry);
  if (!previous) return;
  if (result.status === 'unknown')
    lifecycleFailure('A previously durable decision is missing. Keep its original proof.');
  if (previous.status !== 'proposed') {
    if (previous.status !== result.status || !sameLifecycle(previous.acknowledgement, result.acknowledgement))
      changed();
  } else if (
    !previous.acknowledgement ||
    !result.acknowledgement ||
    previous.acknowledgement.proposal_id !== result.acknowledgement.proposal_id
  )
    changed();
}

export async function bookingLifecycleArchiveSnapshot(owner: Owner) {
  owner.assertCurrent();
  const db = owner.db;
  const snapshot = await db.transaction('r', db.mutationQueue, db.syncMeta, async () => ({
    rows: await db.mutationQueue.toArray(),
    meta: await db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const entries = originalCommandDomains(snapshot.meta)?.booking_lifecycle;
  if (!entries) changed();
  for (const e of entries) {
    const p = parseBookingLifecycleRow(e.row);
    if (e.row_sha256 !== (await packingDependencyHash(e.row, true))) changed();
    owner.assertCurrent();
    lifecyclePreviousOutcome(p, e);
    if (e.state !== 'pending') {
      const result = checkedLifecycleOutcome(p, e.proof);
      if (result.status === 'unknown' || decision(result) !== e.state) changed();
    }
  }
  return { ...snapshot, entries };
}
export async function retainBookingLifecycle(owner: Owner, original: BookingLifecycleIntent, native: number) {
  boundLifecycle(original);
  const p = bookingLifecycleIntent.parse(original),
    db = owner.db;
  if (!sameLifecycle(p, original)) changed();
  owner.assertCurrent();
  return db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      meta = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (
      !Number.isSafeInteger(native) ||
      native === 0 ||
      rows.some((r) => !Number.isFinite(r.createdAt)) ||
      originalCommandBlocks(meta, p.command.operation_id) ||
      packingDependencyProtectedIds(rows).has(p.command.operation_id)
    )
      changed();
    if (rows.some((r) => r.id !== p.command.operation_id && creationAffects(r, p.command.scope.trip_id, native)))
      lifecycleFailure('Resolve the older Trip work before another booking Trash or review operation.');
    const prior = rows.find((r) => r.id === p.command.operation_id);
    if (prior) {
      if (prior.tripId !== native || !sameLifecycle(parseBookingLifecycleRow(prior), p)) changed();
      return structuredClone(prior);
    }
    const row = {
      ...createRetainedPlannerRow(p.command.operation_id, native, lifecycleIntentUrl(p), p, rows),
      schemaVersion: BOOKING_LIFECYCLE_QUEUE_SCHEMA,
    };
    await db.mutationQueue.add(row);
    owner.assertCurrent();
    return structuredClone(row);
  });
}
function lifecycleCancellationProof(old: OriginalCommandEntry | undefined) {
  if (!old) return null;
  if (old.state === 'pending') return old.proof;
  return { format: 'family.booking-lifecycle-cancellation.v1', previous_outcome: old.proof };
}

export async function saveBookingLifecycleDecision(
  owner: Owner,
  before: Awaited<ReturnType<typeof bookingLifecycleArchiveSnapshot>>,
  row: QueuedMutation,
  proof: BookingLifecycleOutcome | null
) {
  const p = parseBookingLifecycleRow(row),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if (
    (!live && !old) ||
    (live && !sameLifecycle(live, row)) ||
    (old && !sameLifecycle(old.row, row)) ||
    packingDependencyProtectedIds(before.rows).has(row.id)
  )
    changed();
  if (proof) {
    const result = checkedLifecycleOutcome(p, proof);
    if (result.status === 'unknown') changed();
    assertLifecycleDecisionTransition(p, old, result);
  } else {
    const previous = lifecyclePreviousOutcome(p, old);
    if (previous && previous.status !== 'proposed') changed();
  }
  const entry: OriginalCommandEntry = {
    id: row.id,
    row: structuredClone(row),
    row_sha256: old?.row_sha256 ?? (await packingDependencyHash(row, true)),
    state: proof ? decision(proof) : 'pending',
    proof: structuredClone(proof ?? lifecycleCancellationProof(old)),
  };
  owner.assertCurrent();
  const meta = originalCommandMetadata(before.meta, 'booking_lifecycle', [
    ...before.entries.filter((e) => e.id !== row.id),
    entry,
  ]);
  const db = owner.db;
  await db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      current = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!sameLifecycle(rows, before.rows) || !sameLifecycle(current, before.meta)) changed();
    await db.syncMeta.put(meta);
    if (proof && live) await db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
}
