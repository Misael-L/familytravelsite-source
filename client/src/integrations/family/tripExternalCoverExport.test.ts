import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import metadata from '../../../tests/fixtures/familyTripMetadataExport326.json';
import {
  EXTERNAL_COVER_EXPORT_POLICY,
  EXTERNAL_COVER_EXPORT_TABLES,
  externalCoverHistoryRef,
  externalCoverValueDigest,
} from './tripExternalCoverExportLayer';
import {
  parseFamilyTripExternalCoverExport,
  parseFamilyTripLinkExport,
  readFamilyTripExternalCoverExportDocument,
  TRIP_LINK_EXPORT_POLICY,
  TRIP_LINK_EXPORT_TABLES,
} from './tripLinkExport';
function fixture() {
  const d: any = structuredClone(metadata.documents.owner);
  d.schema_version = 22;
  d.financial_format = 'family.financial-export.v19';
  d.trip_link_restore_policy = { ...TRIP_LINK_EXPORT_POLICY };
  d.external_cover_restore_policy = { ...EXTERNAL_COVER_EXPORT_POLICY };
  for (const k of [...TRIP_LINK_EXPORT_TABLES, ...EXTERNAL_COVER_EXPORT_TABLES]) {
    d.tables[k] = [];
    d.row_counts[k] = 0;
  }
  return d;
}
async function providerFixture() {
  const d = fixture(),
    t = d.tables,
    ref = t.trip_cover_refs[0],
    trip = ref.trip_id,
    snap = t.trip_metadata_snapshots_v1.find((r: any) => r.trip_id === trip),
    file = t.trip_cover_files_v1.find((r: any) => r.file_id === ref.file_id),
    expected = snap.revision,
    operation = 'aa335000-0000-4000-8000-000000000001',
    fact = 'aa335000-0000-4000-8000-000000000002',
    session = 'aa335000-0000-4000-8000-000000000003';
  const photo = {
    format: 'family.external-photo.v1',
    provider: 'unsplash',
    photo_id: 'Synthetic335',
    author: { id: 'Author335', name: 'Synthetic photographer', username: 'synthetic335' },
    width: 1200,
    height: 800,
    download_location: 'https://api.unsplash.com/photos/Synthetic335/download',
    renditions: [
      { role: 'regular', url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=1080' },
      { role: 'thumb', url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=200' },
    ],
  };
  const factHash = await externalCoverValueDigest(photo),
    before = {
      kind: 'private',
      file_id: ref.file_id,
      sha256: file.sha256,
      mime_type: file.mime_type,
      byte_size: file.size_bytes,
    },
    coverHash = await externalCoverValueDigest(before);
  const command = {
    format: 'family.trip-cover-command.v2',
    operation_id: operation,
    scope: {
      version: 1,
      layer: 'published',
      trip_id: trip,
      family_id: d.family_id,
      user_id: d.requester_user_id,
      person_id: d.requester_person_id,
      session_id: session,
    },
    expected_revision: Number(expected),
    cover_sha256: coverHash,
    desired: { kind: 'external', fact_id: fact, fact_sha256: factHash },
  };
  t.external_photo_facts_v1 = [
    {
      id: fact,
      provider: photo.provider,
      provider_photo_id: photo.photo_id,
      provider_author_id: photo.author.id,
      author_name: photo.author.name,
      author_username: photo.author.username,
      width_px: photo.width,
      height_px: photo.height,
      download_location: photo.download_location,
      metadata_sha256: factHash,
      recorded_at: '2026-12-10T12:00:00Z',
    },
  ];
  t.external_photo_renditions_v1 = photo.renditions.map((r) => ({ fact_id: fact, ...r }));
  t.trip_external_cover_refs_v1 = [{ trip_id: trip, fact_id: fact }];
  t.trip_cover_operations_v2 = [
    {
      history_ref: await externalCoverHistoryRef(d.requester_user_id, operation),
      operation_id: operation,
      family_id: d.family_id,
      actor_person_id: d.requester_person_id,
      actor_user_id: d.requester_user_id,
      trip_id: trip,
      original_session_id: session,
      expected_revision: expected,
      command_sha256: await externalCoverValueDigest(command),
      cover_sha256: coverHash,
      requested_kind: 'external',
      requested_url: null,
      requested_fact_id: fact,
      requested_sha256: null,
      requested_mime_type: null,
      requested_byte_size: null,
      previous_kind: 'private',
      previous_url: null,
      previous_file_id: ref.file_id,
      previous_fact_id: null,
      result_file_id: null,
      status: 'committed',
      changed: true,
      resulting_revision: String(BigInt(expected) + 1n),
      cancelled_by_session_id: null,
      recorded_at: '2026-12-10T12:00:01Z',
    },
  ];
  t.trip_cover_refs = t.trip_cover_refs.filter((r: any) => r.trip_id !== trip);
  snap.revision = String(BigInt(expected) + 1n);
  snap.cover_url = photo.renditions[0].url;
  t.trip_identity_trip_references_v1.find((r: any) => r.id === trip).revision = snap.revision;
  const listed = t.trips.find((r: any) => r.id === trip);
  if (listed) {
    listed.revision = Number(snap.revision);
    listed.cover_url = snap.cover_url;
  }
  for (const key of ['trip_cover_refs', ...EXTERNAL_COVER_EXPORT_TABLES]) d.row_counts[key] = t[key].length;
  return d;
}
const recount = (d: any, k: string) => (d.row_counts[k] = d.tables[k].length);
describe('complete preserve-only cover export22', () => {
  it('preserves earlier private-cover originals and complete graph without effects', async () => {
    const d = fixture(),
      before = structuredClone(d),
      result = await parseFamilyTripExternalCoverExport(d);
    expect(result.schemaVersion).toBe(22);
    expect(result.snapshot).toEqual(before);
    expect(d).toEqual(before);
    expect(result.externalCoverEvidence).toMatchObject({
      replayAllowed: false,
      externalFetchAllowed: false,
      coverActivationAllowed: false,
    });
    expect(result.linkEvidence.capabilityActivationAllowed).toBe(false);
    expect(Object.isFrozen(result.snapshot.tables.trip_cover_operations_v1)).toBe(true);
    expect(Object.isFrozen(result.externalCoverEvidence.tables)).toBe(true);
    expect((await readFamilyTripExternalCoverExportDocument(JSON.stringify(d))).snapshot).toEqual(before);
    await expect(parseFamilyTripLinkExport(d)).rejects.toThrow();
  });
  it('accepts a v2 provider selection after a retained v1 private selection', async () => {
    const d = await providerFixture(),
      result = await parseFamilyTripExternalCoverExport(d);
    expect(result.snapshot).toEqual(d);
    expect(result.externalCoverEvidence.tables.trip_cover_operations_v2).toHaveLength(1);
    expect(result.snapshot.tables.trip_cover_files_v1.length).toBeGreaterThan(0);
  });
  it.each(['credit', 'url', 'before-hash', 'session', 'current-ref', 'unused-fact', 'extra-original'])(
    'refuses a provider %s corruption',
    async (kind) => {
      const d = await providerFixture(),
        t = d.tables;
      if (kind === 'credit') t.external_photo_facts_v1[0].author_name += ' altered';
      if (kind === 'url') t.external_photo_renditions_v1[0].url = 'https://other.invalid/image';
      if (kind === 'before-hash') t.trip_cover_operations_v2[0].cover_sha256 = '0'.repeat(64);
      if (kind === 'session')
        t.trip_cover_operations_v2[0].original_session_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
      if (kind === 'current-ref') {
        t.trip_external_cover_refs_v1 = [];
        d.row_counts.trip_external_cover_refs_v1 = 0;
      }
      if (kind === 'unused-fact') {
        const f = structuredClone(t.external_photo_facts_v1[0]),
          id = 'aa335000-0000-4000-8000-000000000099';
        f.id = id;
        f.author_name += ' unreferenced';
        f.metadata_sha256 = await externalCoverValueDigest({
          format: 'family.external-photo.v1',
          provider: f.provider,
          photo_id: f.provider_photo_id,
          author: { id: f.provider_author_id, name: f.author_name, username: f.author_username },
          width: f.width_px,
          height: f.height_px,
          download_location: f.download_location,
          renditions: t.external_photo_renditions_v1.map((r: any) => ({ role: r.role, url: r.url })),
        });
        t.external_photo_facts_v1.push(f);
        t.external_photo_renditions_v1.push(...t.external_photo_renditions_v1.map((r: any) => ({ ...r, fact_id: id })));
        recount(d, 'external_photo_facts_v1');
        recount(d, 'external_photo_renditions_v1');
      }
      if (kind === 'extra-original') t.trip_cover_operations_v2[0].unreviewed = true;
      await expect(parseFamilyTripExternalCoverExport(d)).rejects.toThrow();
    }
  );
  it.each([
    'version',
    'format',
    'policy',
    'policy-extra',
    'omission',
    'extra-root',
    'extra-table',
    'count',
    'prior-graph',
    'prior-private-ref',
    'prior-link-policy',
  ])('refuses %s', async (kind) => {
    const d = fixture();
    if (kind === 'version') d.schema_version = 23;
    if (kind === 'format') d.financial_format = 'family.financial-export.v18';
    if (kind === 'policy') d.external_cover_restore_policy.external_fetch_allowed = true;
    if (kind === 'policy-extra') d.external_cover_restore_policy.extra = true;
    if (kind === 'omission') {
      delete d.tables.external_photo_facts_v1;
      delete d.row_counts.external_photo_facts_v1;
    }
    if (kind === 'extra-root') d.unsafe = true;
    if (kind === 'extra-table') {
      d.tables.extra = [];
      d.row_counts.extra = 0;
    }
    if (kind === 'count') d.row_counts.trip_cover_operations_v2++;
    if (kind === 'prior-graph') d.tables.trip_metadata_snapshots_v1[0].revision = '999';
    if (kind === 'prior-private-ref') {
      d.tables.trip_cover_refs = [];
      d.row_counts.trip_cover_refs = 0;
    }
    if (kind === 'prior-link-policy') d.trip_link_restore_policy.replay_allowed = true;
    await expect(parseFamilyTripExternalCoverExport(d)).rejects.toThrow();
  });
});
const inputPath = process.env.FAMILY_COVER_EXPORT335_READER_FIXTURES;
it.skipIf(!inputPath)('validates actual owner/peer/foreign22 archives and corruption refusals', async () => {
  if (!inputPath || !inputPath.startsWith('/private/tmp/family-cover-export335-'))
    throw Error('Owned fixture required');
  const input = JSON.parse(readFileSync(inputPath, 'utf8'));
  const results = [];
  let refused = 0;
  for (const path of input.documents) {
    expect(path.startsWith('/private/tmp/family-cover-export335-')).toBe(true);
    const bytes = readFileSync(path, 'utf8'),
      d = JSON.parse(bytes),
      before = JSON.stringify(d),
      result = await readFamilyTripExternalCoverExportDocument(bytes);
    expect(result.snapshot).toEqual(d);
    expect(JSON.stringify(d)).toBe(before);
    expect(result.externalCoverEvidence.replayAllowed).toBe(false);
    expect(Object.isFrozen(result.externalCoverEvidence.tables.external_photo_facts_v1[0])).toBe(true);
    const mutate: Array<[string, (d: any) => void]> = [
      ['credit', (d) => (d.tables.external_photo_facts_v1[0].author_name += ' changed')],
      ['fact-digest', (d) => (d.tables.external_photo_facts_v1[0].metadata_sha256 = '0'.repeat(64))],
      ['private-fact-field', (d) => (d.tables.external_photo_facts_v1[0].email = 'private@example.invalid')],
      [
        'duplicate-fact',
        (d) => {
          d.tables.external_photo_facts_v1.push(structuredClone(d.tables.external_photo_facts_v1[0]));
          recount(d, 'external_photo_facts_v1');
        },
      ],
      ['bad-role', (d) => (d.tables.external_photo_renditions_v1[0].role = 'raw')],
      ['foreign-url', (d) => (d.tables.external_photo_renditions_v1[0].url = 'https://example.invalid/image.jpg')],
      [
        'missing-role',
        (d) => {
          d.tables.external_photo_renditions_v1.pop();
          recount(d, 'external_photo_renditions_v1');
        },
      ],
      ['history-ref', (d) => (d.tables.trip_cover_operations_v2[0].history_ref = '0'.repeat(64))],
      ['command-sha', (d) => (d.tables.trip_cover_operations_v2[0].command_sha256 = '0'.repeat(64))],
      ['before-sha', (d) => (d.tables.trip_cover_operations_v2[0].cover_sha256 = '0'.repeat(64))],
      [
        'original-session',
        (d) => (d.tables.trip_cover_operations_v2[0].original_session_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
      ],
      [
        'foreign-user',
        (d) => (d.tables.trip_cover_operations_v2[0].actor_user_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
      ],
      [
        'foreign-person',
        (d) => (d.tables.trip_cover_operations_v2[0].actor_person_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
      ],
      [
        'foreign-family',
        (d) => (d.tables.trip_cover_operations_v2[0].family_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
      ],
      ['foreign-trip', (d) => (d.tables.trip_cover_operations_v2[0].trip_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')],
      ['invalid-status', (d) => (d.tables.trip_cover_operations_v2[0].status = 'pending')],
      [
        'changed',
        (d) => {
          const o = d.tables.trip_cover_operations_v2.find((r: any) => r.status === 'committed');
          o.changed = !o.changed;
        },
      ],
      [
        'result-revision',
        (d) => {
          const o = d.tables.trip_cover_operations_v2.find((r: any) => r.status === 'committed');
          o.resulting_revision = '9007199254740991';
        },
      ],
      ['unsafe-revision', (d) => (d.tables.trip_cover_operations_v2[0].expected_revision = '9007199254740992')],
      ['extra-original', (d) => (d.tables.trip_cover_operations_v2[0].token = 'withheld')],
      ['malformed-stamp', (d) => (d.tables.trip_cover_operations_v2[0].recorded_at = '2026-02-30T00:00:00Z')],
      [
        'irrelevant-upload-fields',
        (d) =>
          (d.tables.trip_cover_operations_v2.find((r: any) => r.requested_kind === 'external').requested_sha256 =
            'a'.repeat(64)),
      ],
    ];
    if (d.tables.trip_external_cover_refs_v1.length) {
      mutate.push([
        'foreign-current-trip',
        (d) => (d.tables.trip_external_cover_refs_v1[0].trip_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
      ]);
      mutate.push([
        'unknown-current-fact',
        (d) => (d.tables.trip_external_cover_refs_v1[0].fact_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
      ]);
      mutate.push([
        'lost-current-ref',
        (d) => {
          const i = d.tables.trip_external_cover_refs_v1.findIndex((r: any) =>
            [...d.tables.trip_cover_operations_v2, ...d.tables.trip_cover_operation_references_v2].some(
              (o: any) => o.trip_id === r.trip_id && o.status === 'committed'
            )
          );
          expect(i).toBeGreaterThanOrEqual(0);
          const [r] = d.tables.trip_external_cover_refs_v1.splice(i, 1);
          recount(d, 'trip_external_cover_refs_v1');
          d.tables.trip_metadata_snapshots_v1.find((s: any) => s.trip_id === r.trip_id).cover_url = null;
          const t = d.tables.trips.find((s: any) => s.id === r.trip_id);
          if (t) t.cover_url = null;
        },
      ]);
    }
    if (d.tables.trip_cover_operations_v2.some((r: any) => r.status === 'cancelled'))
      mutate.push([
        'cancelled-effect',
        (d) => (d.tables.trip_cover_operations_v2.find((r: any) => r.status === 'cancelled').changed = false),
      ]);
    if (d.tables.trip_cover_operation_references_v2.length) {
      mutate.push([
        'peer-auth',
        (d) => (d.tables.trip_cover_operation_references_v2[0].actor_user_id = d.requester_user_id),
      ]);
      mutate.push([
        'peer-before',
        (d) => {
          const o = d.tables.trip_cover_operation_references_v2.find((r: any) => r.status === 'committed');
          o.previous_kind = 'none';
          o.previous_url = null;
          o.previous_file_id = null;
          o.previous_fact_id = null;
          o.changed = false;
        },
      ]);
      mutate.push([
        'duplicate-peer-ref',
        (d) => {
          d.tables.trip_cover_operation_references_v2.push(
            structuredClone(d.tables.trip_cover_operation_references_v2[0])
          );
          recount(d, 'trip_cover_operation_references_v2');
        },
      ]);
      if (d.tables.trip_cover_operation_references_v2.some((r: any) => r.status === 'cancelled'))
        mutate.push([
          'peer-cancel-selection',
          (d) =>
            (d.tables.trip_cover_operation_references_v2.find((r: any) => r.status === 'cancelled').fact_id =
              d.tables.external_photo_facts_v1[0].id),
        ]);
    }
    for (const [name, change] of mutate) {
      const bad = structuredClone(d);
      change(bad);
      let rejected = false;
      try {
        await parseFamilyTripExternalCoverExport(bad);
      } catch {
        rejected = true;
      }
      expect(rejected, 'Must reject ' + name + ' in ' + path).toBe(true);
      refused++;
    }
    results.push({
      facts: d.tables.external_photo_facts_v1.length,
      originals: d.tables.trip_cover_operations_v2.length,
      peer_references: d.tables.trip_cover_operation_references_v2.length,
      refusals: mutate.length,
    });
  }
  writeFileSync(
    input.proof,
    JSON.stringify({
      complete: true,
      documents: results.length,
      results,
      corruption_refusals: refused,
      external_calls: 0,
      replay_admission: false,
    }) + '\n'
  );
});
