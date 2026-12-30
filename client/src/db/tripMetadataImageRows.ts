import type { SourceDatabaseOwner } from './sourceDatabase';
export const TRIP_METADATA_IMAGE_STORE = 'familyTripMetadataImages';
/** Immutable content, deduplicated per Trip in its private source-owner DB.
 * Commands retain their own operation/session; these bytes are never a replay job. */
export type TripMetadataImageRow = {
  format: 'family.trip-metadata-image.v1';
  id: string;
  owner: SourceDatabaseOwner;
  tripId: string;
  sha256: string;
  mime_type: string;
  byte_size: number;
  createdAt: number;
  bytes: ArrayBuffer;
};

export const TRIP_METADATA_IMAGE_MAX_ROWS = 32,
  TRIP_METADATA_IMAGE_MAX_BYTES = 128 * 1024 * 1024;
