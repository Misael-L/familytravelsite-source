import type { NewTripDraft } from '../integrations/family/newTripDraftContract';
import type { SourceDatabaseOwner } from './sourceDatabase';

export const NEW_TRIP_DRAFT_STORES = [
  'familyNewTripDrafts',
  'familyNewTripDraftRevisions',
  'familyNewTripDraftImages',
] as const;
export const NEW_TRIP_DRAFT_MAX_HEADS = 32;
export const NEW_TRIP_DRAFT_MAX_REVISIONS = 2048;
export const NEW_TRIP_DRAFT_MAX_METADATA_BYTES = 16 * 1024 * 1024;
export const NEW_TRIP_DRAFT_IMAGE_MAX_ROWS = 32;
export const NEW_TRIP_DRAFT_IMAGE_MAX_BYTES = 128 * 1024 * 1024;
/** Pre-Trip originals have their own keys. They never impersonate a Trip or a queued mutation. */
export type NewTripDraftHead = {
  format: 'family.new-trip-draft-head.v1';
  id: string;
  owner: SourceDatabaseOwner;
  revision: number;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
};
export type NewTripDraftRevision = {
  format: 'family.new-trip-draft-revision.v1';
  id: string;
  draftId: string;
  revision: number;
  owner: SourceDatabaseOwner;
  createdAt: number;
  draft: NewTripDraft;
  sha256: string;
};
export type NewTripDraftImage = {
  format: 'family.new-trip-draft-image.v1';
  id: string;
  draftId: string;
  owner: SourceDatabaseOwner;
  sha256: string;
  mime_type: string;
  byte_size: number;
  createdAt: number;
  bytes: ArrayBuffer;
};
