import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  checkTripFileUploadAttempt,
  type TripFileUploadAttempt,
  type TripFileUploadOwner,
} from '@family/backend/supabase/tripFileUploadAttempt';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import type { SourceDatabaseOwner } from '../../db/sourceDatabase';
import { FamilyApiError } from './errors';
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
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
export function checkedUploadRow(
  row: FamilyFileUploadRow,
  sourceOwner: SourceDatabaseOwner,
  owner: TripFileUploadOwner
) {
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
/** Fixed order binds metadata as well as bytes. Blob content is checked separately. */
export function descriptor(original: TripFileUploadAttempt) {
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
export async function originalKey(original: TripFileUploadAttempt) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(descriptor(original)))),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
}

export async function checkedUploadBytes(
  row: FamilyFileUploadRow,
  sourceOwner: SourceDatabaseOwner,
  owner: TripFileUploadOwner
) {
  checkedUploadRow(row, sourceOwner, owner);
  await checkTripFileUploadAttempt(owner, row.original);
  if ((await originalKey(row.original)) !== row.originalKey) fail();
  return row;
}
