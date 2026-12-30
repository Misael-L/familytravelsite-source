import type { QueuedMutation } from '../../db/offlineDb';
import { offlineSourceOwner } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { sourceOwner } from '../../db/sourceDatabase';
import {
  TRIP_METADATA_IMAGE_MAX_BYTES,
  TRIP_METADATA_IMAGE_MAX_ROWS,
  type TripMetadataImageRow,
} from '../../db/tripMetadataImageRows';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';
import { parseTripCoverOutcomeV2, type TripCoverCommandV2 } from './tripCoverCommandContract';
import {
  metadataBytesDigest,
  parseTripMetadataOutcome,
  parseTripMetadataScope,
  sameMetadataScope,
  type TripMetadataCommand,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
import {
  assertTripMetadataOwner,
  parseRetainedTripMetadataOriginal,
  parseTripCoverOriginalV2,
  parseTripMetadataOriginal,
  tripMetadataFailure,
  tripMetadataOriginalUrl,
  tripMetadataQueue,
  type RetainedTripMetadataOriginal,
} from './tripMetadataOriginal';
export { TRIP_METADATA_IMAGE_MAX_BYTES, TRIP_METADATA_IMAGE_MAX_ROWS } from '../../db/tripMetadataImageRows';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
const attempt = 'family.trip-metadata-attempt.v1',
  cancellation = 'family.trip-metadata-cancellation-pending.v1',
  withdrawal = 'family.trip-metadata-withdrawal.v1',
  proof = 'family.trip-metadata-proof.v1';
const marker = (v: unknown, f: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).join(',') === 'format' &&
  (v as { format: unknown }).format === f;
export const metadataImageKey = (c: TripMetadataCommand | TripCoverCommandV2) => {
  if (
    (c.format !== 'family.trip-cover-command.v1' && c.format !== 'family.trip-cover-command.v2') ||
    c.desired.kind !== 'upload'
  )
    throw tripMetadataFailure();
  return c.scope.trip_id + '/' + c.desired.sha256;
};
function copyBytes(v: unknown): ArrayBuffer {
  try {
    const n = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!.call(v);
    if (!Number.isSafeInteger(n) || n < 1 || n > 8388608) throw tripMetadataFailure();
    return ArrayBuffer.prototype.slice.call(v, 0);
  } catch {
    throw tripMetadataFailure();
  }
}
function bytesEqual(a: unknown, b: unknown) {
  try {
    Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!.call(a);
    Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!.call(b);
  } catch {
    return false;
  }
  const x = new Uint8Array(a as ArrayBuffer),
    y = new Uint8Array(b as ArrayBuffer);
  if (x.byteLength !== y.byteLength) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}
function imageMeta(r: TripMetadataImageRow) {
  const { bytes: _bytes, ...meta } = r;
  return meta;
}
function imagesEqual(a: TripMetadataImageRow[], b: TripMetadataImageRow[]) {
  return (
    a.length === b.length && a.every((r, i) => same(imageMeta(r), imageMeta(b[i])) && bytesEqual(r.bytes, b[i].bytes))
  );
}
async function checkedEntry<
  P extends RetainedTripMetadataOriginal,
  O extends { status: 'unknown' | 'committed' | 'cancelled'; current_scope: TripMetadataScope },
>(e: OriginalCommandEntry, p: P, parseOutcome: (raw: unknown, current: TripMetadataScope) => Promise<O>) {
  const native = e.row.tripId;
  if (
    e.id !== p.command.operation_id ||
    !Number.isSafeInteger(native) ||
    native <= 0 ||
    e.row.status === 'syncing' ||
    !tripMetadataQueue.matches(e.row, p, native)
  )
    throw tripMetadataFailure();
  if (e.state === 'pending' && e.proof === null) return { original: p, phase: 'prepared' as const, outcome: null };
  if (e.state === 'pending' && marker(e.proof, attempt))
    return { original: p, phase: 'attempted' as const, outcome: null };
  if (e.state === 'pending' && marker(e.proof, cancellation))
    return { original: p, phase: 'cancellation_pending' as const, outcome: null };
  if (e.state === 'cancelled' && marker(e.proof, withdrawal))
    return { original: p, phase: 'withdrawn' as const, outcome: null };
  const saved = e.proof as { format?: unknown; outcome?: unknown } | null;
  if (
    !['committed', 'cancelled'].includes(e.state) ||
    !saved ||
    typeof saved !== 'object' ||
    Array.isArray(saved) ||
    Object.keys(saved).sort().join(',') !== 'format,outcome' ||
    saved.format !== proof
  )
    throw tripMetadataFailure();
  const current = parseTripMetadataScope((saved.outcome as { current_scope?: unknown })?.current_scope);
  const outcome = await parseOutcome(saved.outcome, current);
  if (outcome.status === 'unknown' || outcome.status !== e.state) throw tripMetadataFailure();
  return { original: p, phase: outcome.status, outcome };
}
export function checkedTripMetadataEntry(e: OriginalCommandEntry) {
  const p = parseTripMetadataOriginal(e.row.body);
  return checkedEntry(e, p, (raw, current) => parseTripMetadataOutcome(raw, p.command, current));
}
export function checkedTripCoverEntryV2(e: OriginalCommandEntry) {
  const p = parseTripCoverOriginalV2(e.row.body);
  return checkedEntry(e, p, (raw, current) => parseTripCoverOutcomeV2(raw, p.command, current));
}
export function checkedRetainedTripMetadataEntry(e: OriginalCommandEntry) {
  return (e.row.body as { format?: unknown } | null)?.format === 'family.trip-metadata-original.v2'
    ? checkedTripCoverEntryV2(e)
    : checkedTripMetadataEntry(e);
}
async function checkedImage(raw: TripMetadataImageRow, entries: OriginalCommandEntry[], owner: OriginalStayOwner) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Object.keys(raw).sort().join(',') !== 'byte_size,bytes,createdAt,format,id,mime_type,owner,sha256,tripId' ||
    raw.format !== 'family.trip-metadata-image.v1' ||
    !same(sourceOwner(raw.owner), offlineSourceOwner()) ||
    !Number.isSafeInteger(raw.createdAt) ||
    raw.createdAt < 0
  )
    throw tripMetadataFailure();
  const original = entries
    .map((e) => parseRetainedTripMetadataOriginal(e.row.body))
    .find(
      (p) =>
        (p.command.format === 'family.trip-cover-command.v1' || p.command.format === 'family.trip-cover-command.v2') &&
        p.command.desired.kind === 'upload' &&
        metadataImageKey(p.command) === raw.id
    );
  if (!original) throw tripMetadataFailure();
  const c = original.command;
  if (
    (c.format !== 'family.trip-cover-command.v1' && c.format !== 'family.trip-cover-command.v2') ||
    c.desired.kind !== 'upload' ||
    raw.tripId !== c.scope.trip_id ||
    raw.sha256 !== c.desired.sha256 ||
    raw.mime_type !== c.desired.mime_type ||
    raw.byte_size !== c.desired.byte_size
  )
    throw tripMetadataFailure();
  const bytes = copyBytes(raw.bytes);
  if (bytes.byteLength !== raw.byte_size || (await metadataBytesDigest(bytes)) !== raw.sha256)
    throw tripMetadataFailure();
  owner.assertCurrent();
  return bytes;
}
/** Complete immutable command/byte snapshot. Unknown, orphaned, tampered or foreign records are preserved and refused. */
export async function readTripMetadataJournal(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const db = owner.db;
  const before = await db.transaction(
    'r',
    [db.mutationQueue, db.syncMeta, db.importFiles, db.familyTripMetadataImages],
    async () => ({
      rows: await db.mutationQueue.toArray(),
      meta: await db.syncMeta.get(KEY),
      imports: await db.importFiles.count(),
      images: await db.familyTripMetadataImages.orderBy('id').toArray(),
    })
  );
  owner.assertCurrent();
  const domains = originalCommandDomains(before.meta);
  if (!domains || before.images.length > TRIP_METADATA_IMAGE_MAX_ROWS) throw tripMetadataFailure();
  const entries = domains.trip_metadata,
    protectedIds = packingDependencyProtectedIds(before.rows);
  for (const e of entries) {
    const checked = await checkedRetainedTripMetadataEntry(e);
    owner.assertCurrent();
    assertTripMetadataOwner(owner, checked.original, e.row.tripId);
    if (protectedIds.has(e.id) || e.row_sha256 !== (await packingDependencyHash(e.row, true)))
      throw tripMetadataFailure();
    owner.assertCurrent();
    const live = before.rows.find((r) => r.id === e.id);
    if (e.state === 'pending' ? !live || !same(live, e.row) : !!live) throw tripMetadataFailure();
    const c = checked.original.command;
    if (
      (c.format === 'family.trip-cover-command.v1' || c.format === 'family.trip-cover-command.v2') &&
      c.desired.kind === 'upload'
    ) {
      const d = c.desired;
      if (
        !before.images.some(
          (i) => i.id === metadataImageKey(c) && i.mime_type === d.mime_type && i.byte_size === d.byte_size
        )
      )
        throw tripMetadataFailure();
    }
  }
  for (const row of before.rows)
    if (/^\/trips\/[^/]+\/family\/metadata(?:\/|$)/.test(row.url) && !entries.some((e) => e.id === row.id))
      throw tripMetadataFailure();
  let total = 0;
  for (const row of before.images) {
    await checkedImage(row, entries, owner);
    total += row.byte_size;
    if (total > TRIP_METADATA_IMAGE_MAX_BYTES) throw tripMetadataFailure();
  }
  owner.assertCurrent();
  return { ...before, entries: structuredClone(entries) };
}
type Snapshot = Awaited<ReturnType<typeof readTripMetadataJournal>>;
async function write(
  owner: OriginalStayOwner,
  before: Snapshot,
  entry: OriginalCommandEntry,
  remove = false,
  add?: QueuedMutation,
  image?: TripMetadataImageRow
) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw tripMetadataFailure();
  const next = originalCommandMetadata(before.meta, 'trip_metadata', [
    ...domains.trip_metadata.filter((e) => e.id !== entry.id),
    structuredClone(entry),
  ]);
  const db = owner.db;
  await db.transaction('rw', [db.mutationQueue, db.syncMeta, db.importFiles, db.familyTripMetadataImages], async () => {
    owner.assertCurrent();
    if (
      !same(await db.syncMeta.get(KEY), before.meta) ||
      !same(await db.mutationQueue.toArray(), before.rows) ||
      (await db.importFiles.count()) !== before.imports ||
      !imagesEqual(await db.familyTripMetadataImages.orderBy('id').toArray(), before.images)
    )
      throw tripMetadataFailure();
    owner.assertCurrent();
    if (image) await db.familyTripMetadataImages.add(image);
    if (add) await db.mutationQueue.add(add);
    if (remove) await db.mutationQueue.delete(entry.id);
    await db.syncMeta.put(next);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}
/** Command, queue hold and exact image content commit together, or nothing does. */
export async function retainTripMetadata(
  owner: OriginalStayOwner,
  raw: RetainedTripMetadataOriginal,
  native: number,
  input?: ArrayBuffer
) {
  const p = assertTripMetadataOwner(owner, raw, native),
    bytes = input === undefined ? undefined : copyBytes(input),
    before = await readTripMetadataJournal(owner),
    id = p.command.operation_id;
  const upload =
    (p.command.format === 'family.trip-cover-command.v1' || p.command.format === 'family.trip-cover-command.v2') &&
    p.command.desired.kind === 'upload';
  if (bytes && !upload) throw tripMetadataFailure();
  let image: TripMetadataImageRow | undefined;
  if (upload) {
    const c = p.command;
    if (
      (c.format !== 'family.trip-cover-command.v1' && c.format !== 'family.trip-cover-command.v2') ||
      c.desired.kind !== 'upload'
    )
      throw tripMetadataFailure();
    const found = before.images.find((i) => i.id === metadataImageKey(c));
    if (bytes && (bytes.byteLength !== c.desired.byte_size || (await metadataBytesDigest(bytes)) !== c.desired.sha256))
      throw tripMetadataFailure();
    owner.assertCurrent();
    if (!found) {
      if (
        !bytes ||
        before.images.length >= TRIP_METADATA_IMAGE_MAX_ROWS ||
        before.images.reduce((n, r) => n + r.byte_size, bytes.byteLength) > TRIP_METADATA_IMAGE_MAX_BYTES
      )
        throw tripMetadataFailure();
      image = {
        format: 'family.trip-metadata-image.v1',
        id: metadataImageKey(c),
        owner: sourceOwner(offlineSourceOwner()),
        tripId: c.scope.trip_id,
        sha256: c.desired.sha256,
        mime_type: c.desired.mime_type,
        byte_size: c.desired.byte_size,
        createdAt: Date.now(),
        bytes,
      };
    } else if (
      found.mime_type !== c.desired.mime_type ||
      found.byte_size !== c.desired.byte_size ||
      (bytes && !bytesEqual(found.bytes, bytes))
    )
      throw tripMetadataFailure();
  }
  const existing = before.entries.find((e) => e.id === id);
  if (existing) {
    if (!tripMetadataQueue.matches(existing.row, p, native)) throw tripMetadataFailure();
    return structuredClone(existing);
  }
  if (
    before.imports ||
    originalCommandBlocks(before.meta, id) ||
    before.rows.some((r) => r.id === id || creationAffects(r, p.command.scope.trip_id, native))
  )
    throw tripMetadataFailure();
  const row = createRetainedPlannerRow(id, native, tripMetadataOriginalUrl(p), p, before.rows),
    hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  return write(owner, before, { id, row, row_sha256: hash, state: 'pending', proof: null }, false, row, image);
}
async function exact(owner: OriginalStayOwner, raw: OriginalCommandEntry) {
  const saved = structuredClone(raw),
    before = await readTripMetadataJournal(owner),
    entry = before.entries.find((e) => e.id === saved.id);
  if (!entry || !same(entry, saved)) throw tripMetadataFailure();
  return { before, entry, checked: await checkedRetainedTripMetadataEntry(entry) };
}
export async function markTripMetadataAttempted(
  owner: OriginalStayOwner,
  raw: OriginalCommandEntry,
  scope: TripMetadataScope
) {
  const { before, entry, checked } = await exact(owner, raw);
  if (checked.phase !== 'prepared' || !sameMetadataScope(checked.original.command.scope, parseTripMetadataScope(scope)))
    throw tripMetadataFailure();
  return write(owner, before, { ...entry, proof: { format: attempt } });
}
export async function withdrawPreparedTripMetadata(owner: OriginalStayOwner, raw: OriginalCommandEntry) {
  const { before, entry, checked } = await exact(owner, raw);
  if (checked.phase !== 'prepared') throw tripMetadataFailure();
  return write(owner, before, { ...entry, state: 'cancelled', proof: { format: withdrawal } }, true);
}
export async function markTripMetadataCancellationPending(owner: OriginalStayOwner, raw: OriginalCommandEntry) {
  const { before, entry, checked } = await exact(owner, raw);
  if (checked.phase === 'cancellation_pending') return entry;
  if (!['prepared', 'attempted'].includes(checked.phase)) throw tripMetadataFailure();
  return write(owner, before, { ...entry, proof: { format: cancellation } });
}
export async function preserveTripMetadataOutcome(
  owner: OriginalStayOwner,
  raw: OriginalCommandEntry,
  value: unknown,
  scope: TripMetadataScope
) {
  const { before, entry, checked } = await exact(owner, raw),
    outcome =
      checked.original.format === 'family.trip-metadata-original.v2'
        ? await parseTripCoverOutcomeV2(value, checked.original.command, scope)
        : await parseTripMetadataOutcome(value, checked.original.command, scope);
  owner.assertCurrent();
  if (checked.phase === 'withdrawn') throw tripMetadataFailure();
  if (checked.phase === 'committed' || checked.phase === 'cancelled') {
    const normalized = (o: typeof outcome) => ({ ...o, current_scope: { ...o.current_scope, session_id: null } });
    if (outcome.status === 'unknown' || !checked.outcome || !same(normalized(checked.outcome), normalized(outcome)))
      throw tripMetadataFailure();
    return entry;
  }
  if (outcome.status === 'unknown') return entry;
  return write(owner, before, { ...entry, state: outcome.status, proof: { format: proof, outcome } }, true);
}
export async function readTripMetadataImage(owner: OriginalStayOwner, raw: OriginalCommandEntry) {
  const { before, entry, checked } = await exact(owner, raw),
    key = metadataImageKey(checked.original.command),
    image = before.images.find((i) => i.id === key);
  if (!image) throw tripMetadataFailure();
  return checkedImage(image, before.entries, owner);
}
