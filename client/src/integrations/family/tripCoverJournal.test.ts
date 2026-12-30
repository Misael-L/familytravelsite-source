import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { metadataId } from '../../../tests/helpers/tripMetadataCommand';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { apiClient } from '../../api/client';
import {
  clearAll,
  clearTripData,
  deleteCurrentUserDb,
  detachOfflineDatabase,
  offlineDb,
  reopenForUser,
} from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { mutationQueue } from '../../sync/mutationQueue';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { readQueueStatus } from '../../sync/queueStatus';
import { captureWriteSession } from '../../sync/writeSession';
import { parseTripCoverCommandV2 } from './tripCoverCommandContract';
import { metadataBytesDigest, metadataValueDigest, parseTripMetadataCommand } from './tripMetadataCommandContract';
import {
  checkedTripCoverEntryV2,
  markTripMetadataAttempted,
  markTripMetadataCancellationPending,
  metadataImageKey,
  preserveTripMetadataOutcome,
  readTripMetadataImage,
  readTripMetadataJournal,
  retainTripMetadata,
  withdrawPreparedTripMetadata,
} from './tripMetadataJournal';
import { parseTripCoverOriginalV2, parseTripMetadataOriginal } from './tripMetadataOriginal';
const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  source = { ...importOwner, source: 'http://127.0.0.1:58071' };
let f: Awaited<ReturnType<typeof familyImportFixture>>, owner: ReturnType<typeof captureWriteSession>, native: number;
beforeEach(async () => {
  installTestLocks();
  f = await familyImportFixture(source);
  await f.repo.session();
  native = (await f.repo.views()).ids.register('trip', importTrip);
  owner = captureWriteSession();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
});
async function original(upload = false, id: string = crypto.randomUUID()) {
  const scope = {
    version: 1,
    layer: 'published',
    trip_id: importTrip,
    family_id: source.family_id,
    user_id: source.user_id,
    person_id: source.person_id,
    session_id: metadataId(1),
  };
  return parseTripCoverOriginalV2({
    format: 'family.trip-metadata-original.v2',
    source_url: source.source,
    command: parseTripCoverCommandV2(
      upload
        ? {
            format: 'family.trip-cover-command.v2',
            operation_id: id,
            scope,
            expected_revision: 4,
            cover_sha256: await metadataValueDigest({ kind: 'none' }),
            desired: {
              kind: 'upload',
              sha256: await metadataBytesDigest(bytes.buffer),
              mime_type: 'image/png',
              byte_size: bytes.length,
            },
          }
        : {
            format: 'family.trip-cover-command.v2',
            operation_id: id,
            scope,
            expected_revision: 4,
            cover_sha256: await metadataValueDigest({ kind: 'none' }),
            desired: { kind: 'external', fact_id: metadataId(81), fact_sha256: 'b'.repeat(64) },
          }
    ),
  });
}
async function outcome(
  e: Awaited<ReturnType<typeof retainTripMetadata>>,
  status: 'unknown' | 'committed' | 'cancelled',
  session = metadataId(1)
) {
  const c = (await checkedTripCoverEntryV2(e)).original.command,
    kind = 'cover';
  return {
    format: `family.trip-${kind}-outcome.v2`,
    operation_id: e.id,
    current_scope: { ...c.scope, session_id: session },
    status,
    acknowledgement:
      status === 'unknown'
        ? null
        : {
            format: `family.trip-${kind}-ack.v2`,
            operation_id: e.id,
            trip_id: c.scope.trip_id,
            status,
            changed: status === 'committed' ? true : null,
            revision_before: c.expected_revision,
            revision_after: status === 'committed' ? c.expected_revision + 1 : null,
            original_session_id: c.scope.session_id,
            read_current_required: true,
            file_id: status === 'committed' && c.desired.kind === 'upload' ? metadataId(99) : null,
            fact_id: c.desired.kind === 'external' ? c.desired.fact_id : null,
          },
  };
}
it('commits the queue hold, archive29 and content-addressed image together', async () => {
  const p = await original(true),
    e = await retainTripMetadata(owner, p, native, bytes.buffer);
  expect((await checkedTripCoverEntryV2(e)).phase).toBe('prepared');
  expect(await offlineDb.mutationQueue.get(e.id)).toEqual(e.row);
  expect(originalCommandDomains(await offlineDb.syncMeta.get(KEY))?.trip_metadata).toEqual([e]);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
  expect(new Uint8Array(await readTripMetadataImage(owner, e))).toEqual(bytes);
  expect(await offlineDb.familyTripMetadataImages.get(metadataImageKey(p.command))).toMatchObject({
    sha256:
      p.command.format === 'family.trip-cover-command.v2' && p.command.desired.kind === 'upload'
        ? p.command.desired.sha256
        : '',
    owner: source,
  });
});
it('a late archive write failure rolls back bytes, queue and original without remnants', async () => {
  const p = await original(true);
  vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValueOnce(Error('Owned local quota refusal'));
  await expect(retainTripMetadata(owner, p, native, bytes.buffer)).rejects.toThrow();
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
});
it('deduplicates exact same-Trip bytes across terminal and new operations', async () => {
  const first = await retainTripMetadata(owner, await original(true), native, bytes.buffer);
  await withdrawPreparedTripMetadata(owner, first);
  const next = await retainTripMetadata(owner, await original(true), native, bytes.buffer);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
  expect((await readTripMetadataJournal(owner)).entries).toHaveLength(2);
  expect(new Uint8Array(await readTripMetadataImage(owner, next))).toEqual(bytes);
});
it('an operation ID cannot replace its reviewed fields or image content', async () => {
  const p = await original(true),
    e = await retainTripMetadata(owner, p, native, bytes.buffer);
  expect(await retainTripMetadata(owner, p, native, bytes.buffer)).toEqual(e);
  await expect(retainTripMetadata(owner, await original(false, e.id), native)).rejects.toThrow();
  await expect(retainTripMetadata(owner, p, native, new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow();
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
});
it('withdrawal is local before send, retains bytes and cannot become an attempt', async () => {
  const e = await retainTripMetadata(owner, await original(true), native, bytes.buffer),
    done = await withdrawPreparedTripMetadata(owner, e);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('withdrawn');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
  await expect(
    markTripMetadataAttempted(owner, done, parseTripCoverOriginalV2(done.row.body).command.scope)
  ).rejects.toThrow();
});
it('uncertain replies and cancellation retain their markers until exact terminal evidence', async () => {
  const e = await retainTripMetadata(owner, await original(), native),
    scope = parseTripCoverOriginalV2(e.row.body).command.scope;
  const sent = await markTripMetadataAttempted(owner, e, scope);
  await expect(withdrawPreparedTripMetadata(owner, sent)).rejects.toThrow();
  expect(await preserveTripMetadataOutcome(owner, sent, await outcome(sent, 'unknown'), scope)).toEqual(sent);
  const stopping = await markTripMetadataCancellationPending(owner, sent);
  expect((await checkedTripCoverEntryV2(stopping)).phase).toBe('cancellation_pending');
  await expect(markTripMetadataAttempted(owner, stopping, scope)).rejects.toThrow();
  expect(await preserveTripMetadataOutcome(owner, stopping, await outcome(stopping, 'unknown'), scope)).toEqual(
    stopping
  );
  const done = await preserveTripMetadataOutcome(owner, stopping, await outcome(stopping, 'cancelled'), scope);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('cancelled');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('later sessions preserve the exact original and can settle its authoritative outcome', async () => {
  const e = await retainTripMetadata(owner, await original(true), native, bytes.buffer),
    scope = parseTripCoverOriginalV2(e.row.body).command.scope,
    sent = await markTripMetadataAttempted(owner, e, scope);
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  const fresh = captureWriteSession(),
    next = { ...scope, session_id: metadataId(2) };
  await expect(readTripMetadataJournal(owner)).rejects.toThrow();
  const reopened = (await readTripMetadataJournal(fresh)).entries[0];
  expect(reopened).toEqual(sent);
  expect(new Uint8Array(await readTripMetadataImage(fresh, reopened))).toEqual(bytes);
  await expect(markTripMetadataAttempted(fresh, reopened, next)).rejects.toThrow();
  const done = await preserveTripMetadataOutcome(
    fresh,
    reopened,
    await outcome(reopened, 'committed', next.session_id),
    next
  );
  expect(parseTripCoverOriginalV2(done.row.body)).toEqual(parseTripCoverOriginalV2(sent.row.body));
  expect((await checkedTripCoverEntryV2(done)).outcome?.current_scope.session_id).toBe(next.session_id);
});
it.each(['bytes', 'owner', 'reference', 'size', 'future'] as const)(
  'refuses %s tampering without deleting originals',
  async (kind) => {
    const p = await original(true),
      e = await retainTripMetadata(owner, p, native, bytes.buffer),
      key = metadataImageKey(p.command),
      row = (await offlineDb.familyTripMetadataImages.get(key))!;
    const change =
      kind === 'bytes'
        ? { bytes: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]).buffer }
        : kind === 'owner'
          ? { owner: { ...row.owner, person_id: metadataId(7) } }
          : kind === 'reference'
            ? { id: importTrip + '/not-the-original' }
            : kind === 'size'
              ? { byte_size: row.byte_size + 1 }
              : { format: 'future' };
    await offlineDb.familyTripMetadataImages.put({ ...row, ...change } as never);
    await expect(readTripMetadataJournal(owner)).rejects.toThrow();
    expect(await offlineDb.mutationQueue.get(e.id)).toEqual(e.row);
    expect(await offlineDb.familyTripMetadataImages.count()).toBeGreaterThan(0);
  }
);
it('a different Person source cannot open the original command or bytes', async () => {
  const e = await retainTripMetadata(owner, await original(true), native, bytes.buffer);
  await f.switchTo({ ...source, person_id: metadataId(44) });
  await expect(readTripMetadataImage(owner, e)).rejects.toThrow();
  expect((await readTripMetadataJournal(captureWriteSession())).entries).toHaveLength(0);
  await f.switchTo(source);
  expect((await readTripMetadataJournal(captureWriteSession())).entries).toEqual([e]);
});
it('cache eviction and account deletion preserve cover originals, which export losslessly as v9', async () => {
  const e = await retainTripMetadata(owner, await original(true), native, bytes.buffer);
  await clearTripData(native);
  await expect(clearAll()).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(source.native_user);
  const current = captureWriteSession();
  expect((await readTripMetadataJournal(current)).entries).toEqual([e]);
  const data = await prepareOriginalWorkExport();
  try {
    const raw = JSON.parse(await data.blob.text());
    expect(raw.format).toBe('family.original-work.v9');
    const payload = JSON.parse(raw.payload);
    expect(payload.automatic_replay).toBe(false);
    expect(payload.counts.trip_metadata_images).toBe(1);
    const image = payload.graph.nodes.find((n: { kind: string }) => n.kind === 'array-buffer');
    expect(image.sha256).toBe(await metadataBytesDigest(bytes.buffer));
    expect(Buffer.from(image.bytes, 'base64')).toEqual(Buffer.from(bytes));
  } finally {
    data.dispose();
  }
  expect((await readQueueStatus(undefined, true)).retained).toBeGreaterThan(0);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
});
it('opaque future image rows remain exportable when interpretation is refused', async () => {
  const e = await retainTripMetadata(owner, await original(true), native, bytes.buffer);
  const image = (await offlineDb.familyTripMetadataImages.toArray())[0];
  await offlineDb.familyTripMetadataImages.put({ ...image, format: 'future' } as never);
  await expect(readTripMetadataJournal(owner)).rejects.toThrow();
  const result = await prepareOriginalWorkExport();
  try {
    expect(JSON.parse(await result.blob.text()).format).toBe('family.original-work.v9');
  } finally {
    result.dispose();
  }
  expect(await offlineDb.mutationQueue.get(e.id)).toEqual(e.row);
});

it('the generic queue cannot replay a prepared metadata original', async () => {
  const p = await original(true),
    entry = await retainTripMetadata(owner, p, native, bytes.buffer);
  const network = vi.spyOn(apiClient, 'request').mockRejectedValue(Error('Unexpected replay'));
  await mutationQueue.flush();
  expect(network).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.get(entry.id)).toEqual(entry.row);
  expect(new Uint8Array(await readTripMetadataImage(owner, entry))).toEqual(bytes);
});

it('v1 and v2 originals coexist and deduplicate the exact same Trip image bytes', async () => {
  const modern = await original(true),
    legacy = parseTripMetadataOriginal({
      ...modern,
      format: 'family.trip-metadata-original.v1',
      command: parseTripMetadataCommand({ ...modern.command, format: 'family.trip-cover-command.v1' }),
    });
  const a = await retainTripMetadata(owner, legacy, native, bytes.buffer);
  const done = await withdrawPreparedTripMetadata(owner, a);
  const b = await retainTripMetadata(owner, await original(true), native, bytes.buffer);
  expect((await readTripMetadataJournal(owner)).entries).toEqual([done, b]);
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
  expect(new Uint8Array(await readTripMetadataImage(owner, done))).toEqual(bytes);
  expect(new Uint8Array(await readTripMetadataImage(owner, b))).toEqual(bytes);
});
