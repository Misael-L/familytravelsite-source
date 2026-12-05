import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import {
  clearAll,
  clearTripData,
  currentOfflineDatabase,
  deleteCurrentUserDb,
  offlineDb,
  reopenForUser,
} from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { FILE_UPLOAD_MAX_ORIGINALS, openTripFileUploadStore } from './tripFileUploadStore';

let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
const file = () => new File(['%PDF-test-original'], 'ticket.pdf', { type: 'application/pdf' });
const fileId = '55555555-5555-4555-8555-555555555555';
beforeEach(async () => {
  fixture = await familyImportFixture();
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
});
async function retained() {
  const store = await openTripFileUploadStore(fixture.repo, importTrip),
    original = await store.prepare(file());
  const row = await store.retain(crypto.randomUUID(), original);
  return { store, row, original };
}
it('durably reads back the exact prepared bytes and identity before they are available to send', async () => {
  const { store, row, original } = await retained();
  const cold = await openTripFileUploadStore(fixture.repo, importTrip);
  const restored = await cold.read(row.id);
  expect(restored).toEqual(row);
  expect(restored.original.storagePath).toBe(original.storagePath);
  expect(await restored.original.blob.text()).toBe('%PDF-test-original');
  expect(await store.list()).toEqual([restored]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('one native request cannot replace the original with different bytes or a new path', async () => {
  const { store, row, original } = await retained();
  expect((await store.retain(row.requestId, original)).id).toBe(row.id);
  const other = await store.prepare(file());
  await expect(store.retain(row.requestId, other)).rejects.toThrow('preserved');
  await expect(store.retain(crypto.randomUUID(), other)).rejects.toThrow('Resolve the retained upload');
  expect(await store.list()).toEqual([row]);
});
it('a quota/write failure leaves no partial original and does not produce a sendable result', async () => {
  const store = await openTripFileUploadStore(fixture.repo, importTrip),
    original = await store.prepare(file());
  vi.spyOn(offlineDb.familyFileUploads, 'add').mockRejectedValueOnce(new Error('QuotaExceededError'));
  await expect(store.retain(crypto.randomUUID(), original)).rejects.toThrow('QuotaExceededError');
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('keeps bytes and a positive registration outcome across a failed acknowledgement write and retry', async () => {
  const { store, row } = await retained(),
    result = { fileId, storagePath: row.original.storagePath };
  vi.spyOn(offlineDb.familyFileUploads, 'put').mockRejectedValueOnce(new Error('write failed'));
  await expect(store.registered(row.id, row.originalKey, result)).rejects.toThrow('write failed');
  expect((await store.read(row.id)).state).toBe('retained');
  const saved = await store.registered(row.id, row.originalKey, result);
  expect(saved).toMatchObject({ state: 'registered', result });
  expect((await store.registered(row.id, row.originalKey, result)).result).toEqual(result);
  await expect(store.registered(row.id, row.originalKey, { ...result, fileId: crypto.randomUUID() })).rejects.toThrow(
    'preserved'
  );
  expect(await (await openTripFileUploadStore(fixture.repo, importTrip)).read(row.id)).toEqual(saved);
});
it('logout, Trip eviction and cache cleanup preserve unresolved and registered originals', async () => {
  const { store, row } = await retained();
  await store.registered(row.id, row.originalKey, { fileId, storagePath: row.original.storagePath });
  await clearTripData(1);
  await expect(clearAll()).rejects.toThrow('retained');
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  const restored = await (await openTripFileUploadStore(fixture.repo, importTrip)).read(row.id);
  expect(restored.state).toBe('registered');
  expect(await restored.original.blob.text()).toBe('%PDF-test-original');
  await expect(store.read(row.id)).rejects.toThrow();
});
it('a different source/actor cannot read or overwrite the retained original', async () => {
  const { store, row } = await retained();
  const priorDb = currentOfflineDatabase();
  await fixture.switchTo({ ...importOwner, source: 'https://different-source.invalid' });
  const other = await openTripFileUploadStore(fixture.repo, importTrip);
  expect(await other.list()).toEqual([]);
  await expect(other.read(row.id)).rejects.toThrow();
  await expect(store.read(row.id)).rejects.toThrow();
  await fixture.switchTo(importOwner);
  expect((await (await openTripFileUploadStore(fixture.repo, importTrip)).read(row.id)).originalKey).toBe(
    row.originalKey
  );
  expect(priorDb.name).not.toBe('trek-offline-anon');
});
it('a different Trip cannot consume the same stored ID', async () => {
  const { row } = await retained();
  const other = await openTripFileUploadStore(fixture.repo, crypto.randomUUID());
  await expect(other.read(row.id)).rejects.toThrow('preserved');
});
it('preserves an unknown generation through logout and refuses new admission', async () => {
  const { store, row } = await retained();
  const unknown = { ...row, format: 'family.retained-trip-file.v99', extra: { future: true } };
  await offlineDb.familyFileUploads.put(unknown as never);
  await expect(store.list()).rejects.toThrow('preserved');
  await expect(store.retain(crypto.randomUUID(), await store.prepare(file()))).rejects.toThrow('preserved');
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  expect(await offlineDb.familyFileUploads.get(row.id)).toEqual(unknown);
  await expect(clearAll()).rejects.toThrow();
});
it('hash-checks same-sized corruption without replacing or clearing it', async () => {
  const { store, row } = await retained();
  const changed = {
    ...row,
    original: {
      ...row.original,
      blob: new Blob(['x'.repeat(row.original.sizeBytes)], { type: row.original.mimeType }),
    },
  };
  await offlineDb.familyFileUploads.put(changed);
  await expect(store.read(row.id)).rejects.toThrow('original_invalid');
  expect(await offlineDb.familyFileUploads.get(row.id)).toEqual(changed);
});
it('preserves a future payload generation and refuses new admission even under the known outer row format', async () => {
  const { store, row } = await retained();
  const changed = { ...row, original: { ...row.original, format: 'family.trip-file-upload.v99' } };
  await offlineDb.familyFileUploads.put(changed as never);
  await expect(store.retain(crypto.randomUUID(), await store.prepare(file()))).rejects.toThrow('preserved');
  expect(await offlineDb.familyFileUploads.get(row.id)).toEqual(changed);
});
it('read-only recovery can inspect an original but cannot create or confirm a write', async () => {
  const { store, row } = await retained(),
    release = installReadOnlySession();
  try {
    expect((await store.read(row.id)).originalKey).toBe(row.originalKey);
    await expect(store.prepare(file())).rejects.toThrow('read only');
    await expect(
      store.registered(row.id, row.originalKey, { fileId, storagePath: row.original.storagePath })
    ).rejects.toThrow('read only');
  } finally {
    release();
  }
});
it('bounds retained originals without pruning successful history or source bytes', async () => {
  const store = await openTripFileUploadStore(fixture.repo, importTrip);
  for (let i = 0; i < FILE_UPLOAD_MAX_ORIGINALS; i++) {
    const row = await store.retain(crypto.randomUUID(), await store.prepare(file()));
    await store.registered(row.id, row.originalKey, {
      fileId: crypto.randomUUID(),
      storagePath: row.original.storagePath,
    });
    await store.confirmed(row.id, row.originalKey);
  }
  await expect(store.retain(crypto.randomUUID(), await store.prepare(file()))).rejects.toThrow('bound');
  expect(await offlineDb.familyFileUploads.count()).toBe(FILE_UPLOAD_MAX_ORIGINALS);
});
it('exports small upload originals with bytes and an opaque non-executable generation', async () => {
  const { row } = await retained(),
    result = await prepareOriginalWorkExport();
  try {
    const envelope = JSON.parse(await result.blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(envelope.format).toBe('family.original-work.v5');
    expect(payload.automatic_replay).toBe(false);
    expect(payload.counts.file_upload_originals).toBe(1);
    const binary = payload.graph.nodes.find((n: { kind: string }) => n.kind === 'blob');
    expect(atob(binary.bytes)).toBe('%PDF-test-original');
    expect(envelope.payload).toContain(row.originalKey);
    expect(envelope.payload).toContain(row.id);
  } finally {
    result.dispose();
  }
});

it('file edits cannot pass a retained upload but confirmed history remains intact',async()=>{
 const {store,row}=await retained();await expect(store.assertSettled()).rejects.toMatchObject({code:'file_upload_pending'});
 await store.registered(row.id,row.originalKey,{fileId,storagePath:row.original.storagePath});
 await expect(store.assertSettled()).rejects.toMatchObject({code:'file_upload_pending'});
 await store.confirmed(row.id,row.originalKey);await expect(store.assertSettled()).resolves.toBeUndefined();
 expect(await store.read(row.id)).toMatchObject({state:'confirmed'});
});
