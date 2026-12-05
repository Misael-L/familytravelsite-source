import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES as MAX_BYTES,
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import type { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitGeneration } from './bookingUnitDispatch';
import {
  bookingUnitFailure,
  bookingUnitIntent,
  bookingUnitOriginalIdentity,
  bookingUnitUrl,
  checkedBookingUnitOutcome,
  type BookingUnitIntent,
} from './bookingUnitProtocol';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
type Owner = ReturnType<typeof captureWriteSession>;
/** Earlier generic queue interpreters must leave these complete originals opaque. */
export const BOOKING_UNIT_QUEUE_SCHEMA = 7;
const same = (a: unknown, b: unknown) => bookingUnitOriginalIdentity(a) === bookingUnitOriginalIdentity(b);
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
  'retryAfter',
  'syncingSince',
  'conflictAt',
  'conflictServer',
  'recoveryHold',
]);
const changed = (): never =>
  bookingUnitFailure('Original booking work or its recovery record changed. Nothing was removed.');
export function parseBookingUnitRow(row: QueuedMutation) {
  if (
    Object.keys(row).some((key) => !keys.has(key)) ||
    !['pending', 'failed', 'conflict'].includes(row.status) ||
    ![BOOKING_UNIT_QUEUE_SCHEMA, 9, 11, 13, 15, 17, 21].includes(row.schemaVersion ?? 0) ||
    row.retentionPolicy !== 'family-original-v1' ||
    row.method !== 'POST' ||
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    !Number.isFinite(row.createdAt) ||
    !Number.isSafeInteger(row.attempts) ||
    row.attempts < 0 ||
    typeof row.buildVersion !== 'string'
  )
    changed();
  const p = bookingUnitIntent.parse(row.body);
  if (
    row.schemaVersion !==
    (bookingUnitGeneration(p) === 7 ? 21 : BOOKING_UNIT_QUEUE_SCHEMA + 2 * (bookingUnitGeneration(p) - 1))
  )
    changed();
  if (row.id !== p.command.operation_id || row.url !== bookingUnitUrl(p.command.scope.trip_id) + '/commands') changed();
  bookingUnitOriginalIdentity(row);
  return p;
}
// Here 'committed' means the server has durably decided this dispatch. A proposed
// acknowledgement is not a published booking; retain that explicit status in proof.
const decision = (proof: ReturnType<typeof checkedBookingUnitOutcome>): OriginalCommandEntry['state'] =>
  proof.status === 'cancelled' ? 'cancelled' : 'committed';
export async function bookingUnitArchiveSnapshot(owner: Owner) {
  const db = owner.db;
  const snapshot = await db.transaction('r', db.mutationQueue, db.syncMeta, async () => ({
    rows: await db.mutationQueue.toArray(),
    meta: await db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const entries = originalCommandDomains(snapshot.meta)?.booking_units;
  if (!entries) changed();
  for (const e of entries) {
    const p = parseBookingUnitRow(e.row);
    if (e.row_sha256 !== (await packingDependencyHash(e.row, true))) changed();
    owner.assertCurrent();
    if (e.state !== 'pending') {
      const result = checkedBookingUnitOutcome(p, e.proof);
      if (result.status === 'unknown' || decision(result) !== e.state) changed();
    }
  }
  return { ...snapshot, entries };
}
export async function retainBookingUnit(owner: Owner, original: BookingUnitIntent, native: number) {
  const p = bookingUnitIntent.parse(original),
    db = owner.db;
  return db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      meta = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!Number.isSafeInteger(native) || native === 0 || rows.some((r) => !Number.isFinite(r.createdAt))) changed();
    if (originalCommandBlocks(meta, p.command.operation_id)) changed();
    if (rows.some((r) => r.id !== p.command.operation_id && creationAffects(r, p.command.scope.trip_id, native)))
      bookingUnitFailure('Resolve the older Trip save before another booking operation.');
    const prior = rows.find((r) => r.id === p.command.operation_id);
    if (prior) {
      if (prior.tripId !== native || !same(parseBookingUnitRow(prior), p)) changed();
      return structuredClone(prior);
    }
    const row = {
      ...createRetainedPlannerRow(
        p.command.operation_id,
        native,
        bookingUnitUrl(p.command.scope.trip_id) + '/commands',
        p,
        rows
      ),
      schemaVersion:
        bookingUnitGeneration(p) === 7 ? 21 : BOOKING_UNIT_QUEUE_SCHEMA + 2 * (bookingUnitGeneration(p) - 1),
    };
    await db.mutationQueue.add(row);
    owner.assertCurrent();
    return structuredClone(row);
  });
}
function validateBookingUnitDecision(
  p: BookingUnitIntent,
  old: OriginalCommandEntry | undefined,
  proof: ReturnType<typeof checkedBookingUnitOutcome> | null
) {
  if (proof) {
    const checked = checkedBookingUnitOutcome(p, proof);
    if (checked.status === 'unknown') changed();
    if (old?.state !== 'pending' && old) {
      const previous = checkedBookingUnitOutcome(p, old.proof);
      if (previous.status !== 'proposed' && previous.status !== checked.status) changed();
      if (previous.status !== 'proposed' && !same(previous.acknowledgement, checked.acknowledgement)) changed();
    }
  } else if (old && old.state !== 'pending' && checkedBookingUnitOutcome(p, old.proof).status !== 'proposed') changed();
}
/** null arms an explicit cancellation before its network request; never means discard. */
export async function saveBookingUnitDecision(
  owner: Owner,
  before: Awaited<ReturnType<typeof bookingUnitArchiveSnapshot>>,
  row: QueuedMutation,
  proof: ReturnType<typeof checkedBookingUnitOutcome> | null
) {
  const p = parseBookingUnitRow(row),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if ((!live && !old) || (live && !same(live, row)) || (old && !same(old.row, row))) changed();
  validateBookingUnitDecision(p, old, proof);
  const entry: OriginalCommandEntry = {
    id: row.id,
    row: structuredClone(row),
    row_sha256: old?.row_sha256 ?? (await packingDependencyHash(row, true)),
    state: proof ? decision(proof) : 'pending',
    proof: structuredClone(proof),
  };
  owner.assertCurrent();
  const meta = originalCommandMetadata(before.meta, 'booking_units', [
    ...before.entries.filter((e) => e.id !== row.id),
    entry,
  ]);
  if (new TextEncoder().encode(bookingUnitOriginalIdentity(meta)).length > MAX_BYTES) changed();
  const db = owner.db;
  await db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      current = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(rows, before.rows) || !same(current, before.meta)) changed();
    await db.syncMeta.put(meta);
    if (proof && live) await db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
}
