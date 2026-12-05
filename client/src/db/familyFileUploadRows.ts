import type { TripFileUploadAttempt } from '@family/backend/supabase/tripFileUploadAttempt';
import type { SourceDatabaseOwner } from './sourceDatabase';

export const FAMILY_FILE_UPLOAD_STORE = 'familyFileUploads';
/** Separately durable bytes and registration outcome, never a generic replay command. */
export type FamilyFileUploadRow = {
  format: 'family.retained-trip-file.v1';
  id: string;
  requestId: string;
  owner: SourceDatabaseOwner;
  tripId: string;
  createdAt: number;
  original: TripFileUploadAttempt;
  originalKey: string;
  state: 'retained' | 'registered' | 'confirmed';
  result: { fileId: string; storagePath: string } | null;
};
