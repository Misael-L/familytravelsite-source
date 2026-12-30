import 'fake-indexeddb/auto';
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readOriginalWorkArchive } from '../../../tests/browser/family-offline-lifecycle/original-work-reader.mjs';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { readOriginalWorkPackage } from '../../../tests/helpers/readOriginalWorkPackage';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { apiClient } from '../../api/client';
import {
  NEW_TRIP_DRAFT_MAX_HEADS,
  NEW_TRIP_DRAFT_STORES,
  type NewTripDraftImage,
  type NewTripDraftRevision,
} from '../../db/newTripDraftRows';
import {
  clearAll,
  clearTripData,
  deleteCurrentUserDb,
  detachOfflineDatabase,
  invalidateOfflineSession,
  offlineDb,
  reopenForUser,
  TrekOfflineDb,
} from '../../db/offlineDb';
import { mutationQueue } from '../../sync/mutationQueue';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { readQueueStatus } from '../../sync/queueStatus';
import { captureWriteSession } from '../../sync/writeSession';
import type { NewTripDraft } from './newTripDraftContract';
import {
  readNewTripDraftImage,
  readNewTripDraftRevision,
  readNewTripDrafts,
  saveNewTripDraft,
  setNewTripDraftArchived,
} from './newTripDraftStore';

const source = { ...importOwner, source: 'http://127.0.0.1:58071' };
const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let f: Awaited<ReturnType<typeof familyImportFixture>>, session: ReturnType<typeof captureWriteSession>;
beforeEach(async () => {
  installTestLocks();
  f = await familyImportFixture(source);
  session = captureWriteSession();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
});
function draft(name = ''): NewTripDraft {
  return {
    format: 'family.new-trip-draft.v1',
    step: 'basics',
    fields: {
      name,
      notes: '',
      start_date: '',
      end_date: '',
      day_count: '',
      currency_code: null,
      country_ids: [],
      place_ids: [],
      traveler_person_ids: [],
      primary_country_id: null,
      occasion: 'trip',
      reminder_days: 3,
    },
    labels: { countries: {}, places: {}, travelers: {} },
    queries: { cover: 'Japan', country: 'Jap', place: '' },
    custom_reminder: false,
    cover: { kind: 'none' },
  };
}
async function upload(value = draft(), data = bytes) {
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return {
    ...value,
    cover: {
      kind: 'upload' as const,
      sha256,
      mime_type: 'image/png' as const,
      byte_size: data.byteLength,
      file_name: '冬の旅.png',
      last_modified: 123,
    },
  };
}
async function counts() {
  return Promise.all(NEW_TRIP_DRAFT_STORES.map((name) => offlineDb.table(name).count()));
}
async function exported() {
  const result = await prepareOriginalWorkExport();
  try {
    return readOriginalWorkArchive(Buffer.from(await result.blob.arrayBuffer()));
  } finally {
    result.dispose();
  }
}
it('preserves incomplete editable values without allocating a Trip or enqueueing a request', async () => {
  const input = draft();
  input.fields.start_date = '2026-12-31';
  input.fields.end_date = '2026-12-01';
  const saved = await saveNewTripDraft(session, crypto.randomUUID(), 0, input);
  expect(saved.revision.draft).toEqual(input);
  expect(await counts()).toEqual([1, 1, 0]);
  expect(await offlineDb.trips.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await readQueueStatus(undefined, true)).toMatchObject({ pending: 0, failed: 0, retained: 2 });
});
it('copies caller-owned fields and bytes before the first await', async () => {
  const id = crypto.randomUUID(),
    input = await upload(draft('Reviewed')),
    data = bytes.slice();
  const saving = saveNewTripDraft(session, id, 0, input, data.buffer);
  input.fields.name = 'Later mutation';
  data.fill(0);
  const saved = await saving;
  expect(saved.revision.draft.fields.name).toBe('Reviewed');
  expect(new Uint8Array(await readNewTripDraftImage(session, id, input.cover.sha256))).toEqual(bytes);
});
it('a cold connection and later sign-in recover every revision and original image', async () => {
  const id = crypto.randomUUID(),
    first = await upload(draft('Before close'));
  const a = await saveNewTripDraft(session, id, 0, first, bytes.buffer);
  const second = { ...first, fields: { ...first.fields, name: 'After edit' }, step: 'review' as const };
  await saveNewTripDraft(session, id, a.head.revision, second);
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  session = captureWriteSession();
  const [current] = await readNewTripDrafts(session);
  expect(current.revision.draft).toEqual(second);
  expect((await readNewTripDraftRevision(session, id, 1)).draft).toEqual(first);
  expect(await counts()).toEqual([1, 2, 1]);
  expect(new Uint8Array(await readNewTripDraftImage(session, id, first.cover.sha256))).toEqual(bytes);
});
it('two independent connections racing the same revision cannot overwrite each other', async () => {
  const id = crypto.randomUUID();
  await saveNewTripDraft(session, id, 0, draft('Initial'));
  const tab = new TrekOfflineDb(offlineDb.name);
  await tab.open();
  try {
    const results = await Promise.allSettled([
      saveNewTripDraft(session, id, 1, draft('First tab')),
      saveNewTripDraft({ ...session, db: tab }, id, 1, draft('Other tab')),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await counts()).toEqual([1, 2, 0]);
    await expect(saveNewTripDraft(session, id, 1, draft('Stale retry'))).rejects.toThrow();
  } finally {
    tab.close();
  }
});
it('an unchanged save adds no revision or duplicate bytes', async () => {
  const id = crypto.randomUUID(),
    d = await upload();
  const first = await saveNewTripDraft(session, id, 0, d, bytes.buffer);
  expect(await saveNewTripDraft(session, id, 1, d, bytes.buffer)).toEqual(first);
  expect(await counts()).toEqual([1, 1, 1]);
});
it('changing and removing cover selections preserves the prior originals and revision links', async () => {
  const id = crypto.randomUUID(),
    a = await upload(),
    secondBytes = new Uint8Array([...bytes, 23]),
    b = await upload(draft('Second image'), secondBytes);
  await saveNewTripDraft(session, id, 0, a, bytes.buffer);
  await saveNewTripDraft(session, id, 1, b, secondBytes.buffer);
  await saveNewTripDraft(session, id, 2, draft('Removed cover'));
  expect(await counts()).toEqual([1, 3, 2]);
  expect(new Uint8Array(await readNewTripDraftImage(session, id, a.cover.sha256))).toEqual(bytes);
  expect(new Uint8Array(await readNewTripDraftImage(session, id, b.cover.sha256))).toEqual(secondBytes);
});
it.each(['bytes', 'manifest', 'missing', 'none-with-bytes'] as const)(
  'refuses %s mismatch without partial originals',
  async (kind) => {
    const id = crypto.randomUUID(),
      d = await upload();
    if (kind === 'manifest') d.cover.byte_size++;
    await expect(
      saveNewTripDraft(
        session,
        id,
        0,
        kind === 'none-with-bytes' ? draft() : d,
        kind === 'missing' ? undefined : kind === 'bytes' ? new Uint8Array([1]).buffer : bytes.buffer
      )
    ).rejects.toThrow();
    expect(await counts()).toEqual([0, 0, 0]);
  }
);
it('a failed head write rolls the image and immutable revision back together', async () => {
  vi.spyOn(session.db.familyNewTripDrafts, 'put').mockRejectedValueOnce(Error('Owned quota refusal'));
  await expect(saveNewTripDraft(session, crypto.randomUUID(), 0, await upload(), bytes.buffer)).rejects.toThrow(
    'Owned quota refusal'
  );
  expect(await counts()).toEqual([0, 0, 0]);
});
it('sign-out after preparation rejects the save and retains the prior revision', async () => {
  const id = crypto.randomUUID();
  await saveNewTripDraft(session, id, 0, draft('Retained'));
  const save = saveNewTripDraft(session, id, 1, draft('Late save'));
  invalidateOfflineSession();
  await expect(save).rejects.toThrow();
  session = captureWriteSession();
  expect((await readNewTripDrafts(session))[0].revision.draft.fields.name).toBe('Retained');
  expect(await counts()).toEqual([1, 1, 0]);
});
it('retiring the session after the final put aborts the entire transaction', async () => {
  const put = session.db.familyNewTripDrafts.put.bind(session.db.familyNewTripDrafts);
  vi.spyOn(session.db.familyNewTripDrafts, 'put').mockImplementationOnce((row, key) =>
    put(row, key).then((result: string) => {
      invalidateOfflineSession();
      return result;
    })
  );
  await expect(saveNewTripDraft(session, crypto.randomUUID(), 0, await upload(), bytes.buffer)).rejects.toThrow();
  expect(await counts()).toEqual([0, 0, 0]);
});
it('a different owner cannot read or write the original account draft', async () => {
  const id = crypto.randomUUID();
  await saveNewTripDraft(session, id, 0, draft('Private'));
  await f.switchTo({
    ...source,
    user_id: crypto.randomUUID(),
    person_id: crypto.randomUUID(),
    native_user: source.native_user + 1,
  });
  await expect(readNewTripDrafts(session)).rejects.toThrow();
  const other = captureWriteSession();
  expect(await readNewTripDrafts(other)).toEqual([]);
  await expect(saveNewTripDraft(other, id, 1, draft('Replacement'))).rejects.toThrow();
  await f.switchTo(source);
  session = captureWriteSession();
  expect((await readNewTripDrafts(session))[0].revision.draft.fields.name).toBe('Private');
});
it('archive and restore require the observed head and never delete image originals', async () => {
  const id = crypto.randomUUID(),
    d = await upload(),
    saved = await saveNewTripDraft(session, id, 0, d, bytes.buffer);
  const archived = await setNewTripDraftArchived(session, saved.head, true);
  await expect(saveNewTripDraft(session, id, 1, draft('Hidden edit'))).rejects.toThrow();
  await expect(setNewTripDraftArchived(session, saved.head, false)).rejects.toThrow();
  const restored = await setNewTripDraftArchived(session, archived, false);
  expect(restored.archived).toBe(false);
  expect(await counts()).toEqual([1, 1, 1]);
});
it('cache eviction, account clear and sign-out cleanup preserve an otherwise empty draft account', async () => {
  const id = crypto.randomUUID(),
    d = await upload();
  await saveNewTripDraft(session, id, 0, d, bytes.buffer);
  await clearTripData(1);
  await expect(clearAll()).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(source.native_user);
  session = captureWriteSession();
  expect((await readNewTripDrafts(session))[0].revision.draft).toEqual(d);
  expect(await counts()).toEqual([1, 1, 1]);
});
it('the generic queue never sends or transforms a retained draft', async () => {
  await saveNewTripDraft(session, crypto.randomUUID(), 0, draft('Offline proposal'));
  const request = vi.spyOn(apiClient, 'request').mockRejectedValue(Error('Unexpected replay'));
  await mutationQueue.flush();
  expect(request).not.toHaveBeenCalled();
  expect(await counts()).toEqual([1, 1, 0]);
});
it('independent v10 reader reconstructs exact keys, incomplete fields, revisions and image bytes', async () => {
  const id = crypto.randomUUID(),
    d = await upload(draft('家族の旅'));
  await saveNewTripDraft(session, id, 0, d, bytes.buffer);
  await saveNewTripDraft(session, id, 1, draft('No image now'));
  const read = await exported(),
    stores = read.data.new_trip_drafts as {
      familyNewTripDrafts: Array<{ key: string }>;
      familyNewTripDraftRevisions: Array<{ row: NewTripDraftRevision }>;
      familyNewTripDraftImages: Array<{ key: string; row: NewTripDraftImage }>;
    };
  expect(read.payload.native_version).toBe(23);
  expect(read.payload.automatic_replay).toBe(false);
  expect(stores.familyNewTripDrafts[0].key).toBe(id);
  const original = stores.familyNewTripDraftRevisions.find((r) => r.row.revision === 1);
  if (!original) throw Error('Independent export reader did not recover the first revision.');
  expect(original.row.draft).toEqual(d);
  expect(stores.familyNewTripDraftImages[0].key).toBe(`${id}/${d.cover.sha256}`);
  expect(new Uint8Array(stores.familyNewTripDraftImages[0].row.bytes)).toEqual(bytes);
  expect(await counts()).toEqual([1, 2, 1]);
});
it.each(['head-format', 'revision-hash', 'image-bytes', 'foreign-image', 'orphan-revision'] as const)(
  'preserves and exports %s while refusing interpretation and writes',
  async (kind) => {
    const id = crypto.randomUUID(),
      d = await upload();
    await saveNewTripDraft(session, id, 0, d, bytes.buffer);
    if (kind === 'head-format') await offlineDb.familyNewTripDrafts.update(id, { format: 'future' as never });
    if (kind === 'revision-hash')
      await offlineDb.familyNewTripDraftRevisions.update(`${id}/1`, { sha256: '0'.repeat(64) });
    if (kind === 'image-bytes')
      await offlineDb.familyNewTripDraftImages.update(`${id}/${d.cover.sha256}`, {
        bytes: new Uint8Array([1, 2]).buffer,
      });
    if (kind === 'foreign-image')
      await offlineDb.familyNewTripDraftImages.update(`${id}/${d.cover.sha256}`, {
        owner: { ...source, family_id: crypto.randomUUID() },
      });
    if (kind === 'orphan-revision') await offlineDb.familyNewTripDrafts.delete(id);
    await expect(readNewTripDrafts(session)).rejects.toThrow();
    await expect(saveNewTripDraft(session, crypto.randomUUID(), 0, draft())).rejects.toThrow();
    const read = await exported();
    expect(read.payload.automatic_replay).toBe(false);
    expect(read.data.new_trip_drafts.familyNewTripDraftRevisions).toHaveLength(1);
    expect(read.data.new_trip_drafts.familyNewTripDraftImages).toHaveLength(1);
  }
);
it.each(['source', 'family_id', 'person_id'] as const)(
  'a different %s gets a separate draft namespace',
  async (key) => {
    const id = crypto.randomUUID();
    await saveNewTripDraft(session, id, 0, draft('Original owner'));
    await f.switchTo({ ...source, [key]: key === 'source' ? 'http://127.0.0.1:58072' : crypto.randomUUID() });
    await expect(readNewTripDrafts(session)).rejects.toThrow();
    expect(await readNewTripDrafts(captureWriteSession())).toEqual([]);
    await f.switchTo(source);
    session = captureWriteSession();
    expect((await readNewTripDrafts(session))[0].revision.draft.fields.name).toBe('Original owner');
  }
);
it('source-owned draft stores refuse an unscoped device database while the Family policy is installed', async () => {
  const db = new TrekOfflineDb('trek-offline-unscoped-draft-fixture');
  await db.open();
  try {
    for (const store of NEW_TRIP_DRAFT_STORES) await expect(db.table(store).count()).rejects.toThrow();
  } finally {
    db.close();
    await db.delete();
  }
});
it('a full draft budget refuses another save instead of evicting earlier work', async () => {
  for (let i = 0; i < NEW_TRIP_DRAFT_MAX_HEADS; i++)
    await saveNewTripDraft(session, crypto.randomUUID(), 0, draft(`Draft ${i}`));
  await expect(saveNewTripDraft(session, crypto.randomUUID(), 0, draft('Over budget'))).rejects.toThrow();
  expect(await counts()).toEqual([NEW_TRIP_DRAFT_MAX_HEADS, NEW_TRIP_DRAFT_MAX_HEADS, 0]);
});
it('full-size image originals use the existing independently verified binary package fallback', async () => {
  for (let i = 0; i < 3; i++) {
    const data = new Uint8Array(6 * 1024 * 1024);
    data.set(bytes);
    data[data.length - 1] = i;
    await saveNewTripDraft(session, crypto.randomUUID(), 0, await upload(draft(`Image ${i}`), data), data.buffer);
  }
  const result = await prepareOriginalWorkExport();
  try {
    expect(result.filename).toBe('family-original-work-v6.ftwork');
    const read = await readOriginalWorkPackage(result.blob);
    expect(read.payload.automatic_replay).toBe(false);
    const stores = read.data as {
      new_trip_drafts: { familyNewTripDraftImages: Array<{ key: string; row: NewTripDraftImage }> };
    };
    expect(stores.new_trip_drafts.familyNewTripDraftImages).toHaveLength(3);
    for (const saved of stores.new_trip_drafts.familyNewTripDraftImages) {
      const value = saved.row;
      expect(
        Buffer.from(value.bytes).equals(Buffer.from(await readNewTripDraftImage(session, value.draftId, value.sha256)))
      ).toBe(true);
    }
  } finally {
    result.dispose();
  }
}, 60000);
