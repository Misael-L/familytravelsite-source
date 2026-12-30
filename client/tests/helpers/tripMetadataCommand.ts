import { parseTripMetadataCommand } from '../../src/integrations/family/tripMetadataCommandContract';
import sql from '../fixtures/familyTripMetadataExport326.json';
export const metadataId = (n: number) => `fc327000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const metadataGolden = [
  ...sql.documents.owner.tables.trip_header_operations_v1,
  ...sql.documents.owner.tables.trip_cover_operations_v1,
].map((r) => {
  const kind = 'requested_name' in r ? 'header' : 'cover';
  const c = {
    format: `family.trip-${kind}-command.v1`,
    operation_id: r.operation_id,
    scope: {
      version: 1,
      layer: 'published',
      trip_id: r.trip_id,
      family_id: r.family_id,
      user_id: r.actor_user_id,
      person_id: r.actor_person_id,
      session_id: r.original_session_id,
    },
    expected_revision: Number(r.expected_revision),
    ...('requested_name' in r
      ? {
          header_sha256: r.header_sha256,
          fields: {
            name: r.requested_name,
            notes: r.requested_notes,
            occasion: r.requested_occasion,
            reminder_days: r.requested_reminder_days,
          },
        }
      : {
          cover_sha256: r.cover_sha256,
          desired:
            r.requested_kind === 'clear'
              ? { kind: 'clear' }
              : r.requested_kind === 'remote'
                ? { kind: 'remote', url: r.requested_url }
                : {
                    kind: 'upload',
                    sha256: r.requested_sha256,
                    mime_type: r.requested_mime_type,
                    byte_size: r.requested_byte_size,
                  },
        }),
  };
  const ack = {
    format: `family.trip-${kind}-ack.v1`,
    operation_id: r.operation_id,
    trip_id: r.trip_id,
    status: r.status,
    changed: r.changed,
    revision_before: Number(r.expected_revision),
    revision_after: r.resulting_revision === null ? null : Number(r.resulting_revision),
    original_session_id: r.original_session_id,
    read_current_required: true,
    ...('result_file_id' in r ? { file_id: r.result_file_id } : {}),
  };
  return { command: parseTripMetadataCommand(c), ack, sha256: r.command_sha256 };
});
