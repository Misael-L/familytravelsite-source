import { originalCommandDomains } from './originalCommandArchive';
export {
  ORIGINAL_COMMAND_ARCHIVE_KEY as TRANSPORT_CONVERSION_ARCHIVE_KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES as TRANSPORT_CONVERSION_ARCHIVE_MAX_BYTES,
  ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS as TRANSPORT_CONVERSION_ARCHIVE_MAX_ROWS,
  type OriginalCommandEntry as TransportConversionArchiveEntry,
} from './originalCommandArchive';
/** Opaque to earlier generic, route and complete-document queue readers. */
export const TRANSPORT_CONVERSION_QUEUE_SCHEMA_VERSION = 5;
export const transportConversionArchiveEntries = (meta: unknown) =>
  originalCommandDomains(meta)?.transport_conversion ?? null;
