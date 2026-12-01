import {
  BOOKING_CREATION_QUEUE_SCHEMA_VERSION,
  BOOKING_CREATION_ARCHIVE_KEY as KEY,
  BOOKING_CREATION_ARCHIVE_MAX_BYTES as MAX_BYTES,
  BOOKING_CREATION_ARCHIVE_MAX_ROWS as MAX_ROWS,
  bookingCreationArchiveEntries,
  type BookingCreationArchiveEntry,
} from '../../db/bookingCreationArchive';
import { type QueuedMutation, type SyncMeta } from '../../db/offlineDb';
import { originalCommandBlocks, originalCommandMetadata } from '../../db/originalCommandArchive';
import type { captureWriteSession } from '../../sync/writeSession';
import { bookingCreationIntent, bookingCreationOutcome, type BookingCreationIntent } from './bookingCreationContract';
import { bookingCreationUrl } from './bookingCreationTransport';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';
import { FamilyApiError } from './repository';
type Owner = ReturnType<typeof captureWriteSession>;
export const bookingOriginalIdentity = (v: unknown) => dependencyIdentity(v, true);
const same = (a: unknown, b: unknown) => bookingOriginalIdentity(a) === bookingOriginalIdentity(b);
function proofMatches(p: BookingCreationIntent, proof: ReturnType<typeof bookingCreationOutcome.parse>) {
  return (
    proof.status !== 'unknown' &&
    proof.operation_id === p.command.operation_id &&
    proof.trip_id === p.command.scope.trip_id &&
    proof.reservation_id === p.command.reservation_id &&
    proof.current_scope.family_id === p.command.scope.family_id &&
    proof.current_scope.user_id === p.command.scope.user_id &&
    proof.current_scope.person_id === p.command.scope.person_id
  );
}
function changed(): never {
  throw new FamilyApiError(
    409,
    'booking_original_changed',
    'Original booking work or its recovery record changed. Nothing was removed.'
  );
}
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
export function parseBookingOriginal(row: QueuedMutation) {
  if (
    Object.keys(row).some((k) => !keys.has(k)) ||
    !['pending', 'failed', 'conflict'].includes(row.status) ||
    // v2 originals existed in the unpublished cohort. Recover them explicitly,
    // unchanged; never restamp a retained original or its archived hash.
    ![2, BOOKING_CREATION_QUEUE_SCHEMA_VERSION].includes(row.schemaVersion ?? 0) ||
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
  const p = bookingCreationIntent.parse(row.body);
  if (row.id !== p.command.operation_id || row.url !== bookingCreationUrl(p.command.scope.trip_id)) changed();
  bookingOriginalIdentity(row); // Refuse nonplain/unknown representations without rewriting them.
  return p;
}
function entries(meta: unknown) {
  const value = bookingCreationArchiveEntries(meta);
  if (!value) changed();
  return value;
}
function metadata(meta: unknown, value: BookingCreationArchiveEntry[]): SyncMeta {
  const result: SyncMeta = originalCommandMetadata(meta, 'booking_creation', value);
  if (value.length > MAX_ROWS || new TextEncoder().encode(bookingOriginalIdentity(result)).length > MAX_BYTES)
    throw new FamilyApiError(409, 'booking_archive_bound', 'Booking recovery is full. Originals remain retained.');
  return result;
}
export async function bookingArchiveSnapshot(owner: Owner) {
  const db = owner.db;
  const s = await db.transaction('r', db.mutationQueue, db.syncMeta, async () => ({
    rows: await db.mutationQueue.toArray(),
    meta: await db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const data = entries(s.meta);
  for (const e of data) {
    const p = parseBookingOriginal(e.row);
    if (e.row_sha256 !== (await packingDependencyHash(e.row, true))) changed();
    owner.assertCurrent();
    if (e.state !== 'pending') {
      const proof = bookingCreationOutcome.parse(e.proof);
      if (proof.status !== e.state || !proofMatches(p, proof)) changed();
    }
  }
  return { ...s, entries: data };
}
export async function retainBookingCreation(owner: Owner, p: BookingCreationIntent, native: number) {
  const db = owner.db;
  return db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      meta = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!Number.isSafeInteger(native) || native === 0 || rows.some((r) => !Number.isFinite(r.createdAt))) changed();
    if (originalCommandBlocks(meta, p.command.operation_id)) changed();
    if (rows.some((r) => r.id !== p.command.operation_id && creationAffects(r, p.command.scope.trip_id, native)))
      throw new FamilyApiError(409, 'booking_older_work', 'Resolve the older Trip save before creating this booking.');
    const prior = rows.find((r) => r.id === p.command.operation_id);
    if (prior) {
      if (prior.tripId !== native || !same(parseBookingOriginal(prior), p)) changed();
      return structuredClone(prior);
    }
    const row = {
      ...createRetainedPlannerRow(p.command.operation_id, native, bookingCreationUrl(p.command.scope.trip_id), p, rows),
      schemaVersion: BOOKING_CREATION_QUEUE_SCHEMA_VERSION,
    };
    await db.mutationQueue.add(row);
    owner.assertCurrent();
    return structuredClone(row);
  });
}
export async function saveBookingDecision(
  owner: Owner,
  before: Awaited<ReturnType<typeof bookingArchiveSnapshot>>,
  row: QueuedMutation,
  proof: ReturnType<typeof bookingCreationOutcome.parse> | null
) {
  const p = parseBookingOriginal(row),
    data = before.entries,
    old = data.find((e) => e.id === row.id);
  const live = before.rows.find((r) => r.id === row.id);
  if (live && !same(live, row)) changed();
  if (!live && !old) changed();
  if (old && (!same(old.row, row) || (old.state !== 'pending' && (!proof || proof.status !== old.state)))) changed();
  if (proof && !proofMatches(p, proof)) changed();
  const next: BookingCreationArchiveEntry = {
    id: row.id,
    row: structuredClone(row),
    row_sha256: old?.row_sha256 ?? (await packingDependencyHash(row, true)),
    state: proof ? (proof.status as 'committed' | 'cancelled') : 'pending',
    proof: structuredClone(proof),
  };
  owner.assertCurrent();
  const after = metadata(before.meta, [...data.filter((e) => e.id !== row.id), next]),
    db = owner.db;
  await db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const now = await db.mutationQueue.toArray(),
      meta = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(now, before.rows) || !same(meta, before.meta)) changed();
    await db.syncMeta.put(after);
    if (proof && live) await db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
}
