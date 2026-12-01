import { originalCommandDomains } from './originalCommandArchive';
export {
  ORIGINAL_COMMAND_ARCHIVE_KEY as TRANSPORT_DOCUMENT_ARCHIVE_KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES as TRANSPORT_DOCUMENT_ARCHIVE_MAX_BYTES,
  ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS as TRANSPORT_DOCUMENT_ARCHIVE_MAX_ROWS,
  type OriginalCommandEntry as TransportDocumentArchiveEntry,
} from './originalCommandArchive';
/** Deliberately opaque to generic v2 and dedicated route-v3 queue readers. */
export const TRANSPORT_DOCUMENT_QUEUE_SCHEMA_VERSION = 4;
export const transportDocumentArchiveEntries = (meta: unknown) =>
  originalCommandDomains(meta)?.transport_document ?? null;
