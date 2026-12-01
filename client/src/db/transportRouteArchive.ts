import { originalCommandDomains } from './originalCommandArchive';
export {
  ORIGINAL_COMMAND_ARCHIVE_KEY as TRANSPORT_ROUTE_ARCHIVE_KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES as TRANSPORT_ROUTE_ARCHIVE_MAX_BYTES,
  ORIGINAL_COMMAND_ARCHIVE_MAX_ROWS as TRANSPORT_ROUTE_ARCHIVE_MAX_ROWS,
  type OriginalCommandEntry as TransportRouteArchiveEntry,
} from './originalCommandArchive';
export const TRANSPORT_ROUTE_QUEUE_SCHEMA_VERSION = 3;
export const transportRouteArchiveEntries = (meta: unknown) => originalCommandDomains(meta)?.transport_route ?? null;
