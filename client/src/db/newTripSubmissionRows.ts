import type { NewTripCommand } from '../integrations/family/newTripCommandContract';
import type { NewTripSubmissionEventPayload } from '../integrations/family/newTripSubmissionState';
import type { SourceDatabaseOwner } from './sourceDatabase';
export const NEW_TRIP_SUBMISSION_STORES = ['familyNewTripSubmissions', 'familyNewTripSubmissionEvents'] as const;
export const NEW_TRIP_SUBMISSION_MAX_ORIGINALS = 256;
export const NEW_TRIP_SUBMISSION_MAX_EVENTS = 2048;
export const NEW_TRIP_SUBMISSION_MAX_BYTES = 8 * 1024 * 1024;
/** Immutable exact command and reviewed draft reference; never a generic replay item. */
export type NewTripSubmissionOriginal = {
  format: 'family.new-trip-submission.v1';
  id: string;
  draftId: string;
  draftRevision: number;
  draftSha256: string;
  owner: SourceDatabaseOwner;
  createdAt: number;
  command: NewTripCommand;
  sha256: string;
};
/** Append-only hash chain. An action is durable before dispatch; absence of a result is uncertain. */
export type NewTripSubmissionEvent = {
  format: 'family.new-trip-submission-event.v1';
  id: string;
  operationId: string;
  sequence: number;
  previousSha256: string;
  owner: SourceDatabaseOwner;
  createdAt: number;
  payload: NewTripSubmissionEventPayload;
  sha256: string;
};
