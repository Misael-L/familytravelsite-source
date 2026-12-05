import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import wire from '../../../tests/helpers/fixtures/fileWorkspaceWire.json';
import { readOriginalWorkPackage } from '../../../tests/helpers/readOriginalWorkPackage';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import {
  clearAll,
  clearTripData,
  deleteCurrentUserDb,
  MUTATION_SCHEMA_VERSION,
  offlineDb,
  reopenForUser,
  type QueuedMutation,
} from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { checkedOriginalBinary, ORIGINAL_WORK_READ_CHUNK } from '../../sync/originalWorkBinary';
import { downloadOriginalWork, prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { ORIGINAL_WORK_PACKAGE_MAX_BINARY_BYTES, packageOriginalWork } from '../../sync/originalWorkPackage';
import { readQueueStatus } from '../../sync/queueStatus';
import { captureReadSession } from '../../sync/readSession';
import { packingDependencyHash } from './packingBagDependencyContract';
import { FILE_UPLOAD_MAX_RETAINED_BYTES, openTripFileUploadStore } from './tripFileUploadStore';

const io = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock('../../utils/fileDownload', () => ({ downloadBlob: io.download }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
beforeEach(async () => {
  fixture = await familyImportFixture();
  io.download.mockReset();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fixture.close();
});
const mb = 1024 * 1024;
const largeBlob = (bytes: number) =>
  new Blob(
    Array.from({ length: Math.ceil(bytes / mb) }, (_, i) => new Uint8Array(Math.min(mb, bytes - i * mb)).fill(159)),
    { type: 'application/pdf' }
  );
async function retained(bytes = 50 * mb) {
  const store = await openTripFileUploadStore(fixture.repo, importTrip),
    original = await store.prepare(new File([largeBlob(bytes)], 'Family original.pdf', { type: 'application/pdf' }));
  const row = await store.retain(crypto.randomUUID(), original);
  return { store, row };
}
async function history(count: number, noteBytes = 0) {
  const entries: OriginalCommandEntry[] = await Promise.all(
    Array.from({ length: count }, async () => {
      const id = crypto.randomUUID(),
        command = { ...structuredClone(wire.partialSelection), operation_id: id };
      const row: QueuedMutation = {
        id,
        tripId: 1,
        method: 'POST',
        url: `/trips/${command.scope.trip_id}/family/file-selections/original`,
        body: {
          format: 'family.trip-file-selection-intent.v1',
          source_url: importOwner.source,
          command,
          file_names: command.files.map((f) => ({ file_id: f.file_id, name: 'Original.pdf' })),
        },
        retentionPolicy: 'family-original-v1',
        status: 'conflict',
        attempts: 1,
        createdAt: 1,
        lastError: 'Unchanged original ' + 'x'.repeat(noteBytes),
        schemaVersion: MUTATION_SCHEMA_VERSION,
      };
      return {
        id,
        row,
        row_sha256: await packingDependencyHash(row, true),
        state: 'committed' as const,
        proof: {
          format: 'family.trip-file-selection-proof.v1',
          acknowledgement: { ...structuredClone(wire.partialReceipt), operation_id: id },
        },
      };
    })
  );
  return originalCommandMetadata(undefined, 'file_selection', entries);
}
it('exports a real maximum-sized retained upload and 1000 complete v12 partial results after logout/reopen', async () => {
  const { row } = await retained(),
    archive = await history(1000, 18 * 1024);
  expect(originalCommandDomains(archive)?.file_selection).toHaveLength(1000);
  await offlineDb.syncMeta.put(archive);
  await clearTripData(1);
  await expect(clearAll()).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  const before = await offlineDb.familyFileUploads.get(row.id),
    beforeArchive = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  const read = Blob.prototype.arrayBuffer,
    sizes: number[] = [];
  vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
    sizes.push(this.size);
    return read.call(this);
  });
  const exported = await prepareOriginalWorkExport();
  try {
    expect(exported.filename).toBe('family-original-work-v6.ftwork');
    expect(sizes.length).toBeGreaterThan(49);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(ORIGINAL_WORK_READ_CHUNK);
    vi.restoreAllMocks();
    const decoded = await readOriginalWorkPackage(exported.blob),
      data = decoded.data as {
        file_upload_originals: Array<{ key: string; row: FamilyFileUploadRow }>;
        booking_creation_terminal_originals: typeof archive;
      };
    expect(decoded.binaryBytes).toBe(50 * mb);
    expect(decoded.payload.source_owner).toEqual(importOwner);
    expect(data.booking_creation_terminal_originals).toEqual(archive);
    expect(originalCommandDomains(data.booking_creation_terminal_originals)?.file_selection[999]?.proof).toEqual(
      originalCommandDomains(archive)?.file_selection[999]?.proof
    );
    expect(data.file_upload_originals[0].key).toBe(row.id);
    expect(await checkedOriginalBinary(data.file_upload_originals[0].row.original.blob, () => {})).toBe(
      row.original.sha256
    );
    expect({
      ...data.file_upload_originals[0].row,
      original: { ...data.file_upload_originals[0].row.original, blob: undefined },
    }).toEqual({ ...row, original: { ...row.original, blob: undefined } });
    expect(await offlineDb.familyFileUploads.get(row.id)).toEqual(before);
    expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(beforeArchive);
  } finally {
    exported.dispose();
  }
}, 120000);

it('retains and exports the full 256 MiB allowance, refusing the next original without pruning history', async () => {
  const { store, row } = await retained();
  const rows = [row];
  const confirm = async (r: FamilyFileUploadRow) => {
    await store.registered(r.id, r.originalKey, { fileId: crypto.randomUUID(), storagePath: r.original.storagePath });
    await store.confirmed(r.id, r.originalKey);
  };
  await confirm(row);
  for (const size of [50, 50, 50, 50, 6]) {
    const next = await store.retain(
      crypto.randomUUID(),
      await store.prepare(new File([largeBlob(size * mb)], `${size}.pdf`, { type: 'application/pdf' }))
    );
    rows.push(next);
    await confirm(next);
  }
  expect(rows.reduce((n, r) => n + r.original.blob.size, 0)).toBe(FILE_UPLOAD_MAX_RETAINED_BYTES);
  await expect(
    store.retain(crypto.randomUUID(), await store.prepare(new File(['x'], 'overflow.pdf', { type: 'application/pdf' })))
  ).rejects.toThrow('bound');
  const result = await prepareOriginalWorkExport();
  try {
    const decoded = await readOriginalWorkPackage(result.blob);
    expect(decoded.binaryBytes).toBe(256 * mb);
    expect(decoded.segmentCount).toBe(6);
    const data = decoded.data as { file_upload_originals: Array<{ row: FamilyFileUploadRow }> };
    expect(data.file_upload_originals.map((f) => f.row.id).sort()).toEqual(rows.map((f) => f.id).sort());
    expect(data.file_upload_originals.every((f) => f.row.state === 'confirmed')).toBe(true);
    for (const exported of data.file_upload_originals) {
      const original = rows.find((r) => r.id === exported.row.id);
      expect(await checkedOriginalBinary(exported.row.original.blob, () => {})).toBe(original?.original.sha256);
    }
    expect(await offlineDb.familyFileUploads.count()).toBe(6);
  } finally {
    result.dispose();
  }
}, 120000);

it('preserves graph identity, sparse slots, typed binary metadata and unknown future fields in v6', async () => {
  const data: { file: File; buffer: ArrayBuffer; sparse: unknown[]; future: unknown; self?: unknown; shared?: File } = {
    file: new File(['bytes'], 'Original 🧳.pdf', { type: 'application/pdf', lastModified: 123 }),
    buffer: new Uint8Array([255, 0, 17]).buffer,
    sparse: new Array(3),
    future: { count: 12n, absent: undefined, date: new Date(0), invalid: new Date(NaN) },
  };
  data.self = data;
  data.shared = data.file;
  data.sparse[1] = undefined;
  const result = await packageOriginalWork(data, { database: 'current-only' }, () => {}),
    read = await readOriginalWorkPackage(result.blob);
  expect(read.data).toEqual(data);
  const decoded = read.data as typeof data;
  expect(decoded.self).toBe(decoded);
  expect(decoded.shared).toBe(decoded.file);
  expect(0 in decoded.sparse).toBe(false);
  expect(1 in decoded.sparse).toBe(true);
  expect(decoded.file.name).toBe(data.file.name);
  expect(decoded.file.lastModified).toBe(123);
  expect(await decoded.file.text()).toBe('bytes');
  expect(new Uint8Array(decoded.buffer)).toEqual(new Uint8Array([255, 0, 17]));
});

it.each([
  'eYJa.b.c',
  'SB_SECRET_abcdef',
  '?access_token=private',
  'https://name:private@host',
  'https://a:://name:private@host',
])(
  'refuses credential shapes crossing every byte of a read boundary: %s',
  async (secret) => {
    for (let split = 1; split < secret.length; split++) {
      const blob = new Blob([new Uint8Array(ORIGINAL_WORK_READ_CHUNK - split).fill(0), secret]);
      await expect(checkedOriginalBinary(blob, () => {})).rejects.toThrow('credentials');
    }
  },
  60000
);
it('keeps arbitrarily long JWT and URL candidates across many chunks without a growing text tail', async () => {
  for (const parts of [
    ['eyJa.', 'b'.repeat(3 * mb), '.c'],
    ['https://name:', 'x'.repeat(3 * mb), '@host'],
  ])
    await expect(checkedOriginalBinary(new Blob(parts), () => {})).rejects.toThrow('credentials');
});

it.each(['session', 'source'] as const)(
  'refuses %s replacement during a large read without a download or original removal',
  async (kind) => {
    const { row } = await retained(17 * mb),
      read = Blob.prototype.arrayBuffer;
    let changed = false;
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(async function (this: Blob) {
      const bytes = await read.call(this);
      if (!changed) {
        changed = true;
        if (kind === 'session') notifyPrivateSessionEnd();
        else await fixture.switchTo({ ...importOwner, source: 'https://other.invalid' });
      }
      return bytes;
    });
    await expect(downloadOriginalWork()).rejects.toThrow();
    expect(io.download).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    await fixture.switchTo(importOwner);
    expect((await offlineDb.familyFileUploads.get(row.id))?.originalKey).toBe(row.originalKey);
  }
);

it('leaves every original intact after a late binary read failure and after a failed browser download', async () => {
  const { row } = await retained(17 * mb),
    read = Blob.prototype.arrayBuffer;
  let n = 0;
  vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
    if (++n === 7) return Promise.reject(Error('Read failed'));
    return read.call(this);
  });
  await expect(downloadOriginalWork()).rejects.toThrow('Read failed');
  expect(io.download).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  io.download.mockImplementationOnce(() => {
    throw Error('Download refused');
  });
  await expect(downloadOriginalWork()).rejects.toThrow('Download refused');
  expect((await offlineDb.familyFileUploads.get(row.id))?.originalKey).toBe(row.originalKey);
  expect(await offlineDb.familyFileUploads.count()).toBe(1);
});

it('refuses over-limit binary totals before reading, without returning a truncated package', async () => {
  const blob = largeBlob(mb),
    over = new Blob(Array(ORIGINAL_WORK_PACKAGE_MAX_BINARY_BYTES / mb + 1).fill(blob));
  const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
  await expect(packageOriginalWork({ over }, {}, () => {})).rejects.toThrow('bound');
  expect(read).not.toHaveBeenCalled();
});

it('refuses a prepared export after account close and keeps all local originals', async () => {
  const { row } = await retained(17 * mb),
    snapshot = captureReadSession(),
    result = await prepareOriginalWorkExport();
  try {
    await deleteCurrentUserDb();
    expect(result.assertCurrent).toThrow();
    expect(snapshot.assertCurrent).toThrow();
    await reopenForUser(importOwner.native_user);
    expect(await offlineDb.familyFileUploads.get(row.id)).toBeDefined();
  } finally {
    result.dispose();
  }
});

it('the independent reader rejects changed payload, binary corruption, truncation and trailing data', async () => {
  const { blob } = await packageOriginalWork({ blob: new Blob(['unchanged bytes']) }, {}, () => {});
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    damaged = bytes.slice();
  damaged[damaged.length - 1] ^= 1;
  for (const bad of [new Blob([damaged]), blob.slice(0, -1), new Blob([blob, 'extra'])])
    await expect(readOriginalWorkPackage(bad)).rejects.toThrow();
  const metadata = bytes.slice();
  metadata[100] ^= 1;
  await expect(readOriginalWorkPackage(new Blob([metadata]))).rejects.toThrow();
});

it('exports large legacy import sources without reclassifying them as uploads', async () => {
  await offlineDb.importFiles.put({
    jobId: 'original-import',
    fileName: 'Original.pdf',
    createdAt: 1,
    blob: largeBlob(17 * mb),
  });
  const result = await prepareOriginalWorkExport();
  try {
    const read = await readOriginalWorkPackage(result.blob),
      data = read.data as { imports: Array<{ key: string[]; row: { blob: Blob } }>; file_upload_originals?: unknown };
    expect(data.imports[0].key).toEqual(['original-import', 'Original.pdf']);
    expect(data.file_upload_originals).toBeUndefined();
    expect(read.binaryBytes).toBe(17 * mb);
    expect(await offlineDb.importFiles.count()).toBe(1);
  } finally {
    result.dispose();
  }
});

it('uses the binary container when history plus small binaries exceeds the inline envelope bound', async () => {
  const archive = await history(1000, 18 * 1024);
  await offlineDb.syncMeta.put(archive);
  await offlineDb.importFiles.put({
    jobId: 'original-import',
    fileName: 'Original.pdf',
    createdAt: 1,
    blob: largeBlob(10 * mb),
  });
  const result = await prepareOriginalWorkExport();
  try {
    expect(result.filename).toBe('family-original-work-v6.ftwork');
    const read = await readOriginalWorkPackage(result.blob);
    expect((read.data as { booking_creation_terminal_originals: unknown }).booking_creation_terminal_originals).toEqual(
      archive
    );
    expect(read.binaryBytes).toBe(10 * mb);
  } finally {
    result.dispose();
  }
}, 60000);

it('preserves unknown archive generations and opaque fields, without rewriting them for replay', async () => {
  await retained(17 * mb);
  const meta = {
    tripId: ORIGINAL_COMMAND_ARCHIVE_KEY,
    status: 'idle' as const,
    lastSyncedAt: null,
    tilesBbox: null,
    filesCachedCount: 0,
    familyBookingCreationArchive: {
      format: 'family.original-command-archive.v99',
      future: { bytes: new Uint8Array([9, 8, 7]).buffer, absent: undefined },
    },
  };
  await offlineDb.syncMeta.put(meta);
  const result = await prepareOriginalWorkExport();
  try {
    expect((await readOriginalWorkPackage(result.blob)).data).toMatchObject({
      booking_creation_terminal_originals: meta,
    });
    expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(meta);
  } finally {
    result.dispose();
  }
});

it('matches an independent SHA-256 for chunked multibyte and arbitrary binary data', async () => {
  const bytes = new Uint8Array(2 * mb + 17);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  expect(await checkedOriginalBinary(new Blob([bytes]), () => {})).toBe(
    createHash('sha256').update(bytes).digest('hex')
  );
});

it('matches the inline credential recognizer for overlapping, empty-segment and mixed-case candidates', async () => {
  const reference =
    /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|sb_secret_[A-Za-z0-9_-]+|[?&](?:token|access_token|apikey|api_key)=|:\/\/[^\s/@:]+:[^\s/@]+@/i;
  const candidates = [
    'eyJa.b.c',
    'eyJ.a.b',
    'eyJa..b',
    'eyJa.b.',
    'eyJa.eyJb.c',
    'eyJa.eyJb..c',
    'https://a:b@c',
    '://a:@',
    '://:b@',
    '://a:b c@',
    '://a:://b:c@',
    'ordinary',
    'SB_SECRET_',
    'SB_SECRET_a',
    '&APIKEY=',
    '?tokenx=',
    'eyJa.b c.d',
    '://a:b@://c:d@',
  ];
  for (const value of candidates) {
    if (reference.test(value))
      await expect(checkedOriginalBinary(new Blob([value]), () => {})).rejects.toThrow('credentials');
    else
      expect(await checkedOriginalBinary(new Blob([value]), () => {})).toBe(
        createHash('sha256').update(value).digest('hex')
      );
  }
});

it('refuses oversized metadata without removing the large binary original or offering a partial download', async () => {
  const { row } = await retained(17 * mb);
  const pending: QueuedMutation = {
    id: 'unknown-large-intent',
    url: '/trips/1/family/future',
    tripId: 1,
    method: 'POST',
    body: { future: 'x'.repeat(33 * mb) },
    schemaVersion: 999,
    createdAt: 1,
    status: 'conflict',
    attempts: 0,
    lastError: null,
  };
  await offlineDb.mutationQueue.put(pending);
  await expect(downloadOriginalWork()).rejects.toThrow('bound');
  expect(io.download).not.toHaveBeenCalled();
  expect(await offlineDb.familyFileUploads.get(row.id)).toBeDefined();
  expect((await offlineDb.mutationQueue.get(pending.id))?.body).toEqual(pending.body);
}, 60000);

// Settings must offer export even when the only original is an interrupted file upload.
it('includes retained file bytes in the Settings export count without making them generic replay work', async () => {
  const { row } = await retained(32);
  expect((await readQueueStatus(captureReadSession(), true)).retained).toBe(1);
  expect((await readQueueStatus(captureReadSession(), false)).retained).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.get(row.id)).toEqual(row);
});
