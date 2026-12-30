import { z } from 'zod';
export const metadataExportId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
export const metadataExportHash = z.string().regex(/^[0-9a-f]{64}$/);
const id = metadataExportId,
  hash = metadataExportHash;
const text = z.string().refine((v) => !v.includes('\0') && new TextDecoder().decode(new TextEncoder().encode(v)) === v);
const revision = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((v) => BigInt(v) <= 9223372036854775807n);
export const metadataExportSafeRevision = revision.refine((v) => BigInt(v) <= 9007199254740991n);
const safeRevision = metadataExportSafeRevision;
export const metadataExportStamp = z
  .string()
  .refine(
    (v) =>
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19)
  );
const stamp = metadataExportStamp;
const occasion = z.enum(['trip', 'vacation', 'weekend', 'other']);
const reminder = z.number().int().min(0).max(30);
const name = text.refine(
  (v) =>
    new TextEncoder().encode(v).length > 0 &&
    new TextEncoder().encode(v).length <= 2000 &&
    !/^[ \t\r\n\f]|[ \t\r\n\f]$|\p{Cc}/u.test(v)
);
const notes = text.refine((v) => new TextEncoder().encode(v).length <= 100000).nullable();
export function metadataRemoteUrlValid(v: string): boolean {
  if (
    new TextEncoder().encode(v).length > 4096 ||
    !v.startsWith('https://') ||
    /[\s\p{Cc}#\\]/u.test(v) ||
    v.toLowerCase().includes('/storage/v1/object/')
  )
    return false;
  const authority = /^https:\/\/([^/?#]+)/.exec(v)?.[1];
  if (!authority || !/^[A-Za-z0-9.-]+(:[0-9]{1,5})?$/.test(authority)) return false;
  const [host, port] = authority.split(':');
  return (
    host.length <= 253 &&
    host.split('.').every((label) => /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label)) &&
    (port === undefined || (Number(port) > 0 && Number(port) <= 65535))
  );
}
const remote = text.refine(metadataRemoteUrlValid);
export const metadataExportOperationBase = {
  history_ref: hash,
  operation_id: id,
  family_id: id,
  actor_person_id: id,
  trip_id: id,
  status: z.enum(['committed', 'cancelled']),
  changed: z.boolean().nullable(),
  resulting_revision: safeRevision.nullable(),
  recorded_at: stamp,
};
const base = metadataExportOperationBase;
export const metadataExportOwnOperation = {
  ...base,
  actor_user_id: id,
  original_session_id: id,
  expected_revision: safeRevision,
  cancelled_by_session_id: id.nullable(),
  command_sha256: hash,
};
const own = metadataExportOwnOperation;
const header = { name, notes, occasion, reminder_days: reminder };
const peer = (fields: z.ZodRawShape) =>
  z.union([
    z.object({ ...base, ...fields, status: z.literal('committed') }).strict(),
    z.object({ ...base, status: z.literal('cancelled') }).strict(),
  ]);
export const tripMetadataExportSchemas = {
  trip_metadata_snapshots_v1: z
    .object({
      trip_id: id,
      family_id: id,
      revision,
      name: text,
      notes: text.nullable(),
      occasion: occasion.nullable(),
      reminder_days: reminder.nullable(),
      cover_url: text.nullable(),
    })
    .strict(),
  trip_cover_files_v1: z
    .object({
      file_id: id,
      trip_id: id,
      family_id: id,
      sha256: hash,
      origin: z.enum(['legacy_current', 'selected']),
      retained_at: stamp,
      original_name: text,
      mime_type: z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']),
      size_bytes: z.number().int().min(1).max(8388608),
      uploaded_by: id.nullable(),
      starred: z.boolean(),
      description: text.nullable(),
      created_at: stamp,
      deleted_at: stamp.nullable(),
      purge_enqueued_at: stamp.nullable(),
    })
    .strict(),
  trip_cover_refs: z.object({ trip_id: id, file_id: id }).strict(),
  trip_header_operations_v1: z
    .object({
      ...own,
      header_sha256: hash,
      requested_name: name,
      requested_notes: notes,
      requested_occasion: occasion,
      requested_reminder_days: reminder,
    })
    .strict(),
  trip_header_operation_references_v1: peer(header),
  trip_cover_operations_v1: z
    .object({
      ...own,
      cover_sha256: hash,
      requested_kind: z.enum(['clear', 'remote', 'upload']),
      requested_url: remote.nullable(),
      requested_sha256: hash.nullable(),
      requested_mime_type: z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']).nullable(),
      requested_byte_size: z.number().int().min(1).max(8388608).nullable(),
      previous_kind: z.enum(['none', 'remote', 'private']).nullable(),
      previous_url: text.nullable(),
      previous_file_id: id.nullable(),
      result_file_id: id.nullable(),
    })
    .strict(),
  trip_cover_operation_references_v1: peer({
    selection_kind: z.enum(['clear', 'remote', 'upload']),
    remote_url: remote.nullable(),
    file_id: id.nullable(),
    previous_kind: z.enum(['none', 'remote', 'private']),
    previous_url: text.nullable(),
    previous_file_id: id.nullable(),
  }),
};
export const TRIP_METADATA_EXPORT_TABLES = Object.keys(
  tripMetadataExportSchemas
) as (keyof typeof tripMetadataExportSchemas)[];
export const TRIP_METADATA_EXPORT_POLICY = {
  format: 'family.trip-metadata-export-policy.v1',
  mode: 'preserve_only',
  command_history: 'requester_owned',
  business_history: 'committed_effects_with_redacted_peer_cancellations',
  cover_inventory: 'retained_registered_metadata_including_trash',
  file_bytes: 'separate_private_storage_not_embedded',
  restore: 'no_automatic_replay_or_storage_access',
  replay_allowed: false,
} as const;
