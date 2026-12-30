import { describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/familyTripMetadataExport326.json';
import { parseFamilyTripMetadataExport, readFamilyTripMetadataExportDocument } from './tripMetadataExport';
const docs = fixture.documents;
describe('complete preserve-only export20', () => {
  for (const [name, doc] of Object.entries(docs))
    it(`preserves the exact ${name} SQL capture and all predecessor graphs`, async () => {
      const original = structuredClone(doc),
        parsed = await parseFamilyTripMetadataExport(doc);
      expect(doc).toEqual(original);
      expect(parsed.snapshot).toEqual(doc);
      expect(parsed.schemaVersion).toBe(20);
      expect(parsed.metadataEvidence.replayAllowed).toBe(false);
      expect(parsed.identityEvidence.replayAllowed).toBe(false);
      expect(Object.isFrozen(parsed.snapshot.tables.trip_cover_files_v1)).toBe(true);
      expect((await readFamilyTripMetadataExportDocument(JSON.stringify(doc))).snapshot).toEqual(doc);
    });
});
const original = docs.owner;
const ownerOp = (d: any) => d.tables.trip_header_operations_v1.find((r: any) => r.status === 'committed');
const upload = (d: any) =>
  d.tables.trip_cover_operations_v1.find((r: any) => r.requested_kind === 'upload' && r.status === 'committed');
const cancel = (d: any) => d.tables.trip_cover_operations_v1.find((r: any) => r.status === 'cancelled');
const changed = (d: any, k: string) => {
  d.row_counts[k] = d.tables[k].length;
};
const bad: Array<[string, (d: any) => void]> = [
  [
    'wrong version',
    (d) => {
      d.schema_version = 19;
    },
  ],
  [
    'wrong format',
    (d) => {
      d.financial_format = 'family.financial-export.v16';
    },
  ],
  [
    'replay policy',
    (d) => {
      d.trip_metadata_restore_policy.replay_allowed = true;
    },
  ],
  [
    'extra policy key',
    (d) => {
      d.trip_metadata_restore_policy.extra = true;
    },
  ],
  [
    'missing metadata table',
    (d) => {
      delete d.tables.trip_cover_refs;
      delete d.row_counts.trip_cover_refs;
    },
  ],
  [
    'miscounted metadata',
    (d) => {
      d.row_counts.trip_cover_files_v1++;
    },
  ],
  [
    'unknown table',
    (d) => {
      d.tables.unknown = [];
      d.row_counts.unknown = 0;
    },
  ],
  [
    'unknown envelope Auth field',
    (d) => {
      d.session_token = 'synthetic';
    },
  ],
  [
    'duplicate snapshot',
    (d) => {
      d.tables.trip_metadata_snapshots_v1.push(structuredClone(d.tables.trip_metadata_snapshots_v1[0]));
      changed(d, 'trip_metadata_snapshots_v1');
    },
  ],
  [
    'missing Trip snapshot',
    (d) => {
      d.tables.trip_metadata_snapshots_v1.pop();
      changed(d, 'trip_metadata_snapshots_v1');
    },
  ],
  [
    'foreign snapshot',
    (d) => {
      d.tables.trip_metadata_snapshots_v1[0].family_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    },
  ],
  [
    'snapshot revision disagrees with identity',
    (d) => {
      d.tables.trip_metadata_snapshots_v1[0].revision = '99';
    },
  ],
  [
    'current header changed',
    (d) => {
      const t = d.tables.trips[0];
      d.tables.trip_metadata_snapshots_v1.find((r: any) => r.trip_id === t.id).notes = 'Unobserved';
    },
  ],
  [
    'remote/private mixed selection',
    (d) => {
      const r = d.tables.trip_cover_refs[0];
      d.tables.trip_metadata_snapshots_v1.find((s: any) => s.trip_id === r.trip_id).cover_url =
        'https://example.invalid/a';
    },
  ],
  [
    'missing current private selection',
    (d) => {
      d.tables.trip_cover_refs = [];
      d.row_counts.trip_cover_refs = 0;
    },
  ],
  [
    'duplicate private selection',
    (d) => {
      d.tables.trip_cover_refs.push(structuredClone(d.tables.trip_cover_refs[0]));
      changed(d, 'trip_cover_refs');
    },
  ],
  [
    'selected trashed File',
    (d) => {
      const r = d.tables.trip_cover_refs[0];
      d.tables.trip_cover_files_v1.find((f: any) => f.file_id === r.file_id).deleted_at = '2026-12-10T00:00:00Z';
    },
  ],
  [
    'selected purging File',
    (d) => {
      const r = d.tables.trip_cover_refs[0];
      d.tables.trip_cover_files_v1.find((f: any) => f.file_id === r.file_id).purge_enqueued_at = '2026-12-10T00:00:00Z';
    },
  ],
  [
    'missing retained original',
    (d) => {
      d.tables.trip_cover_files_v1 = d.tables.trip_cover_files_v1.filter(
        (r: any) => r.file_id !== upload(d).result_file_id
      );
      changed(d, 'trip_cover_files_v1');
    },
  ],
  [
    'duplicate retained original',
    (d) => {
      d.tables.trip_cover_files_v1.push(structuredClone(d.tables.trip_cover_files_v1[0]));
      changed(d, 'trip_cover_files_v1');
    },
  ],
  [
    'wrong retained digest',
    (d) => {
      d.tables.trip_cover_files_v1.find((r: any) => r.file_id === upload(d).result_file_id).sha256 = 'a'.repeat(64);
    },
  ],
  [
    'wrong retained MIME',
    (d) => {
      d.tables.trip_cover_files_v1.find((r: any) => r.file_id === upload(d).result_file_id).mime_type = 'image/jpeg';
    },
  ],
  [
    'wrong retained byte count',
    (d) => {
      d.tables.trip_cover_files_v1.find((r: any) => r.file_id === upload(d).result_file_id).size_bytes++;
    },
  ],
  [
    'retained File changed Trips',
    (d) => {
      const f = d.tables.trip_cover_files_v1[0];
      f.trip_id = d.tables.trip_metadata_snapshots_v1.find((s: any) => s.trip_id !== f.trip_id).trip_id;
    },
  ],
  [
    'Storage path exposed',
    (d) => {
      d.tables.trip_cover_files_v1[0].storage_path = 'private/path';
    },
  ],
  [
    'unsafe File size',
    (d) => {
      d.tables.trip_cover_files_v1[0].size_bytes = Number.MAX_SAFE_INTEGER + 1;
    },
  ],
  [
    'File description differs from current inventory',
    (d) => {
      const id = d.file_inventory[0].id;
      d.tables.trip_cover_files_v1.find((f: any) => f.file_id === id).description = 'Changed';
    },
  ],
  [
    'File uploader absent',
    (d) => {
      d.tables.trip_cover_files_v1[0].uploaded_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    },
  ],
  [
    'invalid capture timestamp',
    (d) => {
      d.tables.trip_cover_files_v1[0].retained_at = '2026-02-30T00:00:00Z';
    },
  ],
  [
    'own original belongs to peer',
    (d) => {
      ownerOp(d).actor_user_id = d.tables.people.find(
        (p: any) => p.user_id && p.user_id !== d.requester_user_id
      ).user_id;
    },
  ],
  [
    'own operation digest changed',
    (d) => {
      ownerOp(d).command_sha256 = '0'.repeat(64);
    },
  ],
  [
    'own history reference changed',
    (d) => {
      ownerOp(d).history_ref = '0'.repeat(64);
    },
  ],
  [
    'own header intent changed',
    (d) => {
      ownerOp(d).requested_name = 'Changed';
    },
  ],
  [
    'null notes changed to empty',
    (d) => {
      d.tables.trip_header_operations_v1.find((r: any) => r.requested_notes === null).requested_notes = '';
    },
  ],
  [
    'own original session changed',
    (d) => {
      ownerOp(d).original_session_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    },
  ],
  [
    'own observation digest changed',
    (d) => {
      ownerOp(d).header_sha256 = '0'.repeat(64);
    },
  ],
  [
    'unsafe command revision',
    (d) => {
      ownerOp(d).expected_revision = '9007199254740992';
    },
  ],
  [
    'committed original has cancellation session',
    (d) => {
      ownerOp(d).cancelled_by_session_id = ownerOp(d).original_session_id;
    },
  ],
  [
    'cancelled original pretends committed revision',
    (d) => {
      cancel(d).resulting_revision = '1';
    },
  ],
  [
    'cancelled original lacks fence session',
    (d) => {
      cancel(d).cancelled_by_session_id = null;
    },
  ],
  [
    'cancelled original has previous selection',
    (d) => {
      cancel(d).previous_kind = 'none';
    },
  ],
  [
    'future outcome revision',
    (d) => {
      ownerOp(d).resulting_revision = '9007199254740991';
    },
  ],
  [
    'duplicate own history',
    (d) => {
      d.tables.trip_header_operations_v1.push(structuredClone(ownerOp(d)));
      changed(d, 'trip_header_operations_v1');
    },
  ],
  [
    'own cover request changed',
    (d) => {
      upload(d).requested_sha256 = '0'.repeat(64);
    },
  ],
  [
    'cover previous state changed',
    (d) => {
      upload(d).previous_url = 'https://images.example.invalid/changed';
    },
  ],
  [
    'clear pretends file result',
    (d) => {
      d.tables.trip_cover_operations_v1.find((r: any) => r.requested_kind === 'clear').result_file_id =
        upload(d).result_file_id;
    },
  ],
  [
    'peer header leaks command hash',
    (d) => {
      d.tables.trip_header_operation_references_v1[0].command_sha256 = '0'.repeat(64);
    },
  ],
  [
    'peer cover leaks Auth session',
    (d) => {
      d.tables.trip_cover_operation_references_v1[0].original_session_id = ownerOp(d).original_session_id;
    },
  ],
  [
    'peer cancellation leaks abandoned URL',
    (d) => {
      d.tables.trip_cover_operation_references_v1.find((r: any) => r.status === 'cancelled').remote_url =
        'https://example.invalid/private';
    },
  ],
  [
    'peer committed effect omits URL',
    (d) => {
      d.tables.trip_cover_operation_references_v1.find((r: any) => r.status === 'committed').remote_url = null;
    },
  ],
  [
    'peer committed effect lies about change',
    (d) => {
      d.tables.trip_cover_operation_references_v1.find((r: any) => r.status === 'committed').changed = false;
    },
  ],
  [
    'published invalid remote URL',
    (d) => {
      d.tables.trip_cover_operation_references_v1.find((r: any) => r.status === 'committed').remote_url =
        'https://u:p@example.invalid/image';
    },
  ],
  [
    'prior financial graph corrupted',
    (d) => {
      d.tables.trip_expenses[0].total_amount = 'not money';
    },
  ],
  [
    'prior identity graph corrupted',
    (d) => {
      d.tables.trip_identity_trip_references_v1[0].created_by_person_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    },
  ],
];
for (const [name, mutate] of bad)
  it(`refuses ${name}`, async () => {
    const d = structuredClone(original);
    mutate(d);
    await expect(parseFamilyTripMetadataExport(d)).rejects.toBeDefined();
  });
it('refuses malformed and oversized documents without a raw downgrade', async () => {
  await expect(readFamilyTripMetadataExportDocument('{')).rejects.toBeDefined();
  await expect(readFamilyTripMetadataExportDocument(' '.repeat(8388609))).rejects.toBeDefined();
});
