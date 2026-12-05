import type { BookingImportPreviewItem } from '@trek/shared';
import type { SourceDatabaseOwner } from './sourceDatabase';

/** Retained local review work, never a command or authority to replay one. */
export const FAMILY_IMPORT_STORES = ['familyImportJobs', 'familyImportDocuments', 'familyImportItems'] as const;
export type FamilyImportJobRow = {
  id: string;
  format: 'family.import-review.v1' | 'family.import-review.v2' | 'family.import-review.v3' | 'family.import-review.v4';
  owner: SourceDatabaseOwner;
  tripId: string;
  createdAt: number;
  /** v2: exact items with a frozen save. Missing links must never look like new work. */
  boundItemIds?: string[];
  /** v3: exact items with retained editable native drafts, independently of saved originals. */
  draftItemIds?: string[];
  /** v4: append-only review/attempt links. Earlier readers must refuse this generation. */
  continuations?: FamilyImportContinuation[];
  documentCount: number;
  itemCount: number | null;
  status: 'parsing' | 'ready' | 'error';
  warnings: string[];
  error: string | null;
};
export type FamilyImportContinuation = {
  parent_item_id: string;
  child_item_id: string;
  kind: 'source_review' | 'new_attempt';
  parent_revision: number;
  parent_draft_revision: number | null;
  terminal: { operation_id: string; status: 'cancelled' | 'rejected' } | null;
};
export type FamilyImportDocumentRow = {
  id: string;
  jobId: string;
  ordinal: number;
  fileName: string;
  mime: string;
  lastModified: number;
  bytes: number;
  sha256: string;
  blob: Blob;
};
export type FamilyImportFollowups = {
  attachDocumentIds: string[];
  createExpense: boolean;
  createStay: boolean;
};
export type FamilyImportItemRow = {
  id: string;
  jobId: string;
  ordinal: number;
  documentId: string;
  /** v4 continuation marker, cross-checked against the job's exact history index. */
  previousItemId?: string;
  original: BookingImportPreviewItem;
  revision: number;
  decision: 'unreviewed' | 'reviewed' | 'skipped';
  reviewed: BookingImportPreviewItem | null;
  followups: FamilyImportFollowups | null;
  /** Explicit source-field decisions, versioned and bound to the original facts/review revision. */
  sourceReview?: unknown;
  /** Editable local data only; never a queued command or permission to replay. */
  nativeDraft?: unknown;
  /** Opaque to older review readers. A bound original can only use its recovery protocol. */
  save?: unknown;
};
