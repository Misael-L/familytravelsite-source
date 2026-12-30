import { z } from 'zod';
const id = z.string().uuid(),
  hash = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((v) => BigInt(v) <= 9223372036854775807n);
const xid = z
  .string()
  .regex(/^[0-9]{1,20}$/)
  .refine((v) => BigInt(v) <= 18446744073709551615n);
const stamp = z
  .string()
  .refine(
    (v) =>
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19)
  );
const name = z.string().refine(
  (v) =>
    [...v].length > 0 &&
    [...v].length <= 50 &&
    !/^[ \t\r\n\f]|[ \t\r\n\f]$/.test(v) &&
    [...v].every((c) => {
      const n = c.codePointAt(0) ?? 0;
      return n > 31 && (n < 127 || n > 159);
    })
);
const base = {
  family_id: id,
  history_ref: hash,
  operation_id: id,
  actor_person_id: id,
  trip_id: id,
  status: z.enum(['committed', 'cancelled']),
  changed: z.boolean().nullable(),
  resulting_revision: revision.nullable(),
  recorded_at: stamp,
};
const own = {
  ...base,
  actor_user_id: id,
  original_session_id: id,
  cancelled_by_session_id: id.nullable(),
  expected_revision: revision,
  command_sha256: hash,
};
const membership = { subject_person_id: id, desired_active: z.boolean(), roster_id: id.nullable() };
const guest = {
  action: z.enum(['create', 'rename']),
  observed_guest_person_id: id.nullable(),
  result_guest_person_id: id.nullable(),
  result_roster_id: id.nullable(),
  requested_name: name,
  previous_name: name.nullable(),
};
const owner = {
  target_person_id: id,
  previous_owner_person_id: id.nullable(),
  previous_owner_source: z.enum(['explicit', 'creator_default', 'unassigned']).nullable(),
};
const peer = (result: z.ZodRawShape) =>
  z.union([
    z.object({ ...base, ...result, status: z.literal('committed') }).strict(),
    z.object({ ...base, status: z.literal('cancelled') }).strict(),
  ]);
export const tripIdentityExportSchemas = {
  trip_identity_trip_references_v1: z
    .object({
      id,
      family_id: id,
      revision,
      created_by_person_id: id.nullable(),
      archived_at: stamp.nullable(),
      deleted_at: stamp.nullable(),
      deleted_by_person_id: id.nullable(),
    })
    .strict(),
  trip_identity_roster_references_v1: z.object({ id, trip_id: id, person_id: id, family_id: id }).strict(),
  trip_identity_booking_references_v1: z.object({ id, trip_id: id, family_id: id }).strict(),
  trip_owners: z.object({ trip_id: id, family_id: id, owner_person_id: id }).strict(),
  trip_participation_states: z.object({ trip_id: id, person_id: id, family_id: id, is_active: z.boolean() }).strict(),
  trip_guests: z.object({ trip_id: id, person_id: id, family_id: id }).strict(),
  trip_membership_operations_v1: z.object({ ...own, ...membership, subject_sha256: hash }).strict(),
  trip_membership_operation_references_v1: peer(membership),
  trip_guest_operations_v1: z.object({ ...own, ...guest, subject_sha256: hash.nullable(), recorded_xid: xid }).strict(),
  trip_guest_operation_references_v1: z.union([
    z.object({ ...base, ...guest, status: z.literal('committed') }).strict(),
    z.object({ ...base, action: guest.action, status: z.literal('cancelled') }).strict(),
  ]),
  trip_owner_operations_v1: z.object({ ...own, ...owner, observation_sha256: hash }).strict(),
  trip_owner_operation_references_v1: peer(owner),
  trip_copy_identity_batches_v3: z
    .object({ copy_id: id, family_id: id, source_trip_id: id, destination_trip_id: id, source_people_sha256: hash })
    .strict(),
  trip_copy_person_mappings_v3: z
    .object({
      copy_id: id,
      family_id: id,
      source_person_id: id,
      destination_person_id: id,
      source_roster_id: id,
      destination_roster_id: id,
      identity_kind: z.enum(['family_person', 'trip_guest']),
      source_active: z.boolean(),
      source_explicit_participation: z.boolean().nullable(),
      source_roster_sha256: hash,
    })
    .strict(),
  trip_copy_booking_mappings_v3: z
    .object({ copy_id: id, family_id: id, source_reservation_id: id, destination_reservation_id: id })
    .strict(),
  trip_copy_booking_people_v3: z
    .object({
      copy_id: id,
      family_id: id,
      source_reservation_id: id,
      destination_reservation_id: id,
      source_person_id: id,
      destination_person_id: id,
    })
    .strict(),
  trip_copy_membership_history_v3: z.object({ copy_id: id, family_id: id, source_history_ref: hash }).strict(),
  trip_copy_guest_history_v3: z.object({ copy_id: id, family_id: id, source_history_ref: hash }).strict(),
  trip_copy_owner_history_v3: z.object({ copy_id: id, family_id: id, source_history_ref: hash }).strict(),
  trip_copy_cancellations_v3: z
    .object({ actor_user_id: id, operation_id: id, transaction_id: xid, history_ref: hash })
    .strict(),
  trip_copy_cancellation_references_v3: z
    .object({
      history_ref: hash,
      family_id: id,
      operation_id: id,
      actor_person_id: id,
      source_trip_id: id,
      cancelled_at: stamp,
    })
    .strict(),
};
export const TRIP_IDENTITY_EXPORT_TABLES = Object.freeze(
  Object.keys(tripIdentityExportSchemas) as (keyof typeof tripIdentityExportSchemas)[]
);
export const TRIP_IDENTITY_EXPORT_POLICY = Object.freeze({
  mode: 'preserve_only',
  format: 'family.trip-identity-export-policy.v1',
  snapshot: 'repeatable_read',
  ownership: 'separate_authorship_and_responsibility',
  attendance: 'retained_explicit_participation',
  copy_history: 'immutable_identity_maps_and_typed_source_lineage',
  other_history: 'typed_redacted_family_references',
  replay_allowed: false,
  command_history: 'requester_owned',
  trashed_targets: 'identity_references_only',
  canonical_people: 'shared_family_people_and_explicit_trip_guests',
  identity_revisions: 'decimal_strings',
});
