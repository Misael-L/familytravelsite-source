import { originalCommandCount, originalCommandDomains, originalCommandPending } from './originalCommandArchive';
export {
  ORIGINAL_COMMAND_ARCHIVE_KEY as BOOKING_CREATION_ARCHIVE_KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES as BOOKING_CREATION_ARCHIVE_MAX_BYTES,
  ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS as BOOKING_CREATION_ARCHIVE_MAX_ROWS,
  type OriginalCommandEntry as BookingCreationArchiveEntry,
} from './originalCommandArchive';
/** Generic queue readers understand up to v2. Original commands remain opaque to them. */
export const BOOKING_CREATION_QUEUE_SCHEMA_VERSION = 3;
export const bookingCreationArchiveEntries = (meta: unknown) => originalCommandDomains(meta)?.booking_creation ?? null;
/** Compatibility names cover all protocols sharing this preservation key. */
export const hasPendingBookingCreation = originalCommandPending;
export const bookingCreationArchiveCount = originalCommandCount;
