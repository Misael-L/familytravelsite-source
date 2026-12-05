import {
  checkTripFileUploadAttempt,
  prepareTripFileUpload,
  type TripFileUploadAttempt,
  type TripFileUploadOwner,
} from '@family/backend/supabase/tripFileUploadAttempt';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import { offlineSourceOwner } from '../../db/offlineDb';
import type { SourceDatabaseOwner } from '../../db/sourceDatabase';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

export const FILE_UPLOAD_MAX_ORIGINALS = 64;
export const FILE_UPLOAD_MAX_RETAINED_BYTES = 256 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const keys = [
  'format',
  'id',
  'requestId',
  'owner',
  'tripId',
  'createdAt',
  'original',
  'originalKey',
  'state',
  'result',
];
const fail = (message = 'The retained upload is unsupported or changed. Its original was preserved.'): never => {
  throw new FamilyApiError(409, 'file_upload_recovery', message);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Fixed order binds metadata as well as bytes. Blob content is checked separately. */
function descriptor(original: TripFileUploadAttempt) {
  return JSON.stringify([
    original.format,
    original.id,
    original.owner.source,
    original.owner.userId,
    original.owner.familyId,
    original.owner.personId,
    original.owner.tripId,
    original.storagePath,
    original.originalName,
    original.mimeType,
    original.sizeBytes,
    original.sha256,
  ]);
}
async function originalKey(original: TripFileUploadAttempt) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(descriptor(original)))),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
}

function checkedUploadRow(row: FamilyFileUploadRow, sourceOwner: SourceDatabaseOwner, owner: TripFileUploadOwner) {
  if (
    !row ||
    Object.keys(row).length !== keys.length ||
    keys.some((key) => !Object.prototype.hasOwnProperty.call(row, key)) ||
    row.format !== 'family.retained-trip-file.v1' ||
    !same(row.owner, sourceOwner) ||
    ![row.id, row.requestId, row.tripId].every((value) => typeof value === 'string' && uuid.test(value)) ||
    !Number.isSafeInteger(row.createdAt) ||
    row.createdAt < 1 ||
    !/^[a-f0-9]{64}$/.test(row.originalKey) ||
    !['retained', 'registered', 'confirmed'].includes(row.state)
  )
    fail();
  checkedUploadPayload(row, owner);
  if (row.state === 'retained') {
    if (row.result !== null) fail();
  } else if (
    !row.result ||
    Object.keys(row.result).length !== 2 ||
    !uuid.test(row.result.fileId) ||
    row.result.storagePath !== row.original.storagePath
  )
    fail();
  return row;
}
function checkedUploadPayload(row: FamilyFileUploadRow, owner: TripFileUploadOwner) {
  const original = row.original;
  if (
    !original ||
    original.format !== 'family.trip-file-upload.v1' ||
    row.id !== original.id ||
    row.tripId !== original.owner?.tripId ||
    !same(original.owner, { ...owner, tripId: row.tripId }) ||
    !(original.blob instanceof Blob) ||
    original.blob.size !== original.sizeBytes ||
    original.blob.type !== original.mimeType ||
    !Number.isSafeInteger(original.sizeBytes) ||
    original.sizeBytes < 1
  )
    fail();
}

/** No replay, deletion or remote write. All asynchronous checks occur outside short IDB transactions. */
export async function openTripFileUploadStore(repo: FamilyFrontendRepository, tripId: string) {
  const local = captureReadSession(),
    context = repo.captureContext(tripId, { revision: false });
  const check = () => {
    local.assertCurrent();
    context.assertCurrent();
  };
  const session = await context.perform(() => repo.session());
  check();
  const sourceOwner = offlineSourceOwner();
  if (
    !sourceOwner ||
    !uuid.test(tripId) ||
    sourceOwner.user_id !== session.userId ||
    sourceOwner.family_id !== session.familyId ||
    sourceOwner.person_id !== session.personId
  )
    fail('Open the verified source, Family and Trip before retaining an upload.');
  const owner: TripFileUploadOwner = Object.freeze({
    source: sourceOwner.source,
    userId: sourceOwner.user_id,
    familyId: sourceOwner.family_id,
    personId: sourceOwner.person_id,
    tripId,
  });
  const db = local.db,
    table = db.familyFileUploads;
  const write = () => {
    check();
    captureWriteSession().assertCurrent();
  };
  const checked = (row: FamilyFileUploadRow) => checkedUploadRow(row, sourceOwner, owner);
  const read = async (id: string) => {
    check();
    const row = checked(await table.get(id));
    check();
    if (row.tripId !== tripId) fail();
    await checkTripFileUploadAttempt(owner, row.original);
    if ((await originalKey(row.original)) !== row.originalKey) fail();
    check();
    return row;
  };
  return {
    owner,
    check,
    read,
    prepare: async (file: File) => {
      write();
      const original = await prepareTripFileUpload(owner, file);
      check();
      return original;
    },
    assertSettled: async () => {
      check();
      const rows = await table.toArray();
      for (const row of rows) {
        checked(row);
        if (row.tripId === tripId && row.state !== 'confirmed')
          throw new FamilyApiError(409, 'file_upload_pending', 'Resolve the retained upload before editing file metadata.');
      }
      check();
    },
    list: async () => {
      check();
      const ids = await table.where('tripId').equals(tripId).primaryKeys();
      const rows: FamilyFileUploadRow[] = [];
      for (const id of ids) rows.push(await read(id));
      check();
      return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    retain: async (requestId: string, value: TripFileUploadAttempt) => {
      write();
      if (!uuid.test(requestId)) fail();
      const original = await checkTripFileUploadAttempt(owner, value),
        key = await originalKey(original);
      write();
      const result = await db.transaction('rw', table, async () => {
        write();
        const rows = await table.toArray();
        for (const row of rows) checked(row); // Unknown generations forbid admission, never cleanup.
        const previous = rows.find((row) => row.requestId === requestId);
        if (previous) {
          if (
            previous.tripId !== tripId ||
            previous.originalKey !== key ||
            descriptor(previous.original) !== descriptor(original)
          )
            fail();
          return previous.id;
        }
        if (rows.some((row) => row.tripId === tripId && row.state !== 'confirmed'))
          fail('Resolve the retained upload before starting another file for this Trip.');
        if (
          rows.length >= FILE_UPLOAD_MAX_ORIGINALS ||
          rows.reduce((sum, row) => sum + row.original.blob.size, original.blob.size) > FILE_UPLOAD_MAX_RETAINED_BYTES
        )
          fail('Retained uploads have reached this device’s bound. Nothing was uploaded or removed.');
        await table.add({
          format: 'family.retained-trip-file.v1',
          id: original.id,
          requestId,
          owner: sourceOwner,
          tripId,
          createdAt: Date.now(),
          original,
          originalKey: key,
          state: 'retained',
          result: null,
        });
        write();
        return original.id;
      });
      return read(result); // Durable read-back and byte hash before any caller may send it.
    },
    ...outcomeMethods({ db, table, read, write, checked }),
  };
}
type OutcomeContext = {
  db: ReturnType<typeof captureReadSession>['db'];
  table: ReturnType<typeof captureReadSession>['db']['familyFileUploads'];
  read: (id: string) => Promise<FamilyFileUploadRow>;
  write: () => void;
  checked: (row: FamilyFileUploadRow) => FamilyFileUploadRow;
};
function outcomeMethods({ db, table, read, write, checked }: OutcomeContext) {
  return {
    registered: async (id: string, key: string, result: NonNullable<FamilyFileUploadRow['result']>) => {
      write();
      const before = await read(id);
      if (
        before.originalKey !== key ||
        !result ||
        Object.keys(result).length !== 2 ||
        !uuid.test(result.fileId) ||
        result.storagePath !== before.original.storagePath
      )
        fail();
      const captured = { fileId: result.fileId, storagePath: result.storagePath };
      write();
      await db.transaction('rw', table, async () => {
        write();
        const current = checked(await table.get(id));
        if (!same(current, before)) fail();
        if (current.state !== 'retained') {
          if (!same(current.result, captured)) fail();
          return;
        }
        await table.put({ ...current, state: 'registered', result: captured });
        write();
      });
      return read(id);
    },
    confirmed: async (id: string, key: string) => {
      write();
      const before = await read(id);
      if (before.originalKey !== key || before.state === 'retained') fail();
      write();
      await db.transaction('rw', table, async () => {
        write();
        const current = checked(await table.get(id));
        if (current.state === 'confirmed' && same({ ...current, state: before.state }, before)) return;
        if (!same(current, before)) fail();
        if (current.state === 'confirmed') return;
        await table.put({ ...current, state: 'confirmed' });
        write();
      });
      return read(id);
    },
  };
}
export type TripFileUploadStore = Awaited<ReturnType<typeof openTripFileUploadStore>>;
