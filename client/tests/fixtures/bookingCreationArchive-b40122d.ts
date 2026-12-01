// Runtime parser preserved from production b40122d; only this type import is relocated.
import type { QueuedMutation } from '../../src/db/offlineDb';
/** Booking decisions retain their originals separately from the executable queue. */
export const BOOKING_CREATION_ARCHIVE_KEY = -4;
/** Generic queue readers understand up to v2. New booking originals must be opaque to them. */
export const BOOKING_CREATION_QUEUE_SCHEMA_VERSION = 3;
export const BOOKING_CREATION_ARCHIVE_MAX_ROWS = 1000;
export const BOOKING_CREATION_ARCHIVE_MAX_BYTES = 24 * 1024 * 1024;
export type BookingCreationArchiveEntry = {
  id: string;
  row: QueuedMutation;
  row_sha256: string;
  state: 'pending' | 'committed' | 'cancelled';
  proof: unknown;
};
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function entryValid(e: unknown) {
  return object(e) && Object.keys(e).sort().join(',') === 'id,proof,row,row_sha256,state' && typeof e.id === 'string' &&
    typeof e.row_sha256 === 'string' && /^[a-f0-9]{64}$/.test(e.row_sha256) && object(e.row) && e.row.id === e.id &&
    ['pending', 'committed', 'cancelled'].includes(String(e.state)) && (e.state === 'pending' ? e.proof === null : object(e.proof));
}
/** Unknown metadata stays opaque, retained and blocking; this never grants replay authority. */
export function bookingCreationArchiveEntries(meta: unknown): BookingCreationArchiveEntry[] | null {
  if (meta === undefined) return [];
  if (!object(meta) || Object.keys(meta).sort().join(',') !== 'familyBookingCreationArchive,filesCachedCount,lastSyncedAt,status,tilesBbox,tripId' ||
    meta.tripId !== BOOKING_CREATION_ARCHIVE_KEY || meta.lastSyncedAt !== null || meta.status !== 'idle' || meta.tilesBbox !== null || meta.filesCachedCount !== 0) return null;
  const a = meta.familyBookingCreationArchive;
  if (!object(a) || Object.keys(a).sort().join(',') !== 'entries,format' || a.format !== 'family.booking-creation-archive.v1' ||
    !Array.isArray(a.entries) || a.entries.length > BOOKING_CREATION_ARCHIVE_MAX_ROWS) return null;
  if (!a.entries.every(entryValid)) return null;
  if (new Set(a.entries.map((e) => e.id)).size !== a.entries.length) return null;
  return a.entries as BookingCreationArchiveEntry[];
}
export const hasPendingBookingCreation = (meta: unknown) => {
  const entries = bookingCreationArchiveEntries(meta);
  return entries === null || entries.some((e) => e.state === 'pending');
};
export const bookingCreationArchiveCount = (meta: unknown, rows: readonly QueuedMutation[] = []) => {
  const entries = bookingCreationArchiveEntries(meta);
  return entries === null ? 1 : entries.filter((e) => !rows.some((row) => row.id === e.id)).length;
};
