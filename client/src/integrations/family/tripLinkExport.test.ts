import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import old from '../../../tests/fixtures/familyTripMetadataExport326.json';
import {
  parseFamilyTripLinkExport,
  readFamilyTripLinkExportDocument,
  TRIP_LINK_EXPORT_POLICY,
  TRIP_LINK_EXPORT_TABLES,
  tripLinkExportHistoryRef,
} from './tripLinkExport';
import { metadataValueDigest } from './tripMetadataCommandContract';
async function fixture() {
  const doc: any = structuredClone(old.documents.owner);
  doc.schema_version = 21;
  doc.financial_format = 'family.financial-export.v18';
  doc.trip_link_restore_policy = { ...TRIP_LINK_EXPORT_POLICY };
  for (const key of TRIP_LINK_EXPORT_TABLES) {
    doc.tables[key] = [];
    doc.row_counts[key] = 0;
  }
  const trip = doc.tables.trip_identity_trip_references_v1[0],
    id = 'ac330000-0000-4000-8000-000000000001',
    operation = 'ac330000-0000-4000-8000-000000000002',
    session = 'ac330000-0000-4000-8000-000000000003';
  const permissions = {
    share_map: true,
    share_bookings: false,
    share_budget: false,
    share_packing: false,
    share_collab: false,
    share_travel_only: true,
    share_hide_images: true,
  };
  const command = {
    format: 'family.trip-link-command.v1',
    operation_id: operation,
    scope: {
      version: 1,
      layer: 'published',
      trip_id: trip.id,
      family_id: doc.family_id,
      user_id: doc.requester_user_id,
      person_id: doc.requester_person_id,
      session_id: session,
    },
    expected_trip_revision: 1,
    expected_link_revision: 0,
    purpose: 'public_read',
    desired: {
      kind: 'issue',
      link_id: id,
      token_sha256: 'a'.repeat(64),
      expires_at: '2026-12-17T12:00:00.000Z',
      permissions,
    },
  };
  doc.tables.trip_link_capabilities_v1.push({
    link_id: id,
    trip_id: trip.id,
    family_id: doc.family_id,
    purpose: 'public_read',
    revision: '1',
    token_sha256: 'a'.repeat(64),
    created_by_user_id: doc.requester_user_id,
    created_by_person_id: doc.requester_person_id,
    created_at: '2026-12-10T12:00:00.000Z',
    expires_at: command.desired.expires_at,
    revoked_at: null,
    permissions,
  });
  doc.tables.trip_link_operations_v1.push({
    actor_user_id: doc.requester_user_id,
    operation_id: operation,
    family_id: doc.family_id,
    actor_person_id: doc.requester_person_id,
    trip_id: trip.id,
    original_session_id: session,
    command,
    command_sha256: await metadataValueDigest(command),
    history_ref: await tripLinkExportHistoryRef(doc.requester_user_id, operation),
    status: 'committed',
    cancelled_by_session_id: null,
    changed: true,
    resulting_revision: '1',
    recorded_at: '2026-12-10T12:00:00.001Z',
  });
  for (const key of TRIP_LINK_EXPORT_TABLES) doc.row_counts[key] = doc.tables[key].length;
  return doc;
}
describe('preserve-only Trip link export21', () => {
  it('preserves the complete predecessor graph and exact original snapshot without activation', async () => {
    const doc = await fixture(),
      before = structuredClone(doc),
      result = await parseFamilyTripLinkExport(doc);
    expect(doc).toEqual(before);
    expect(result.snapshot).toEqual(before);
    expect(result.schemaVersion).toBe(21);
    expect(result.linkEvidence.replayAllowed).toBe(false);
    expect(result.linkEvidence.capabilityActivationAllowed).toBe(false);
    expect(Object.isFrozen(result.linkEvidence.tables.trip_link_operations_v1)).toBe(true);
    expect((await readFamilyTripLinkExportDocument(JSON.stringify(doc))).snapshot).toEqual(before);
  });
  it.each([
    'wrong-version',
    'wrong-format',
    'activation',
    'policy-extra',
    'missing-table',
    'counts',
    'unknown-table',
    'unknown-root',
    'raw-token',
    'wrong-digest',
    'foreign-Family',
    'foreign-user',
    'session-mismatch',
    'history-ref',
    'missing-cap',
    'missing-origin',
    'generation-gap',
    'unsafe-revision',
    'unknown-permission',
    'wrong-purpose',
    'expiry',
    'invalid-stamp',
    'duplicate-origin',
    'peer-Auth',
    'cancelled-effect',
  ])('refuses %s', async (kind) => {
    const d = await fixture(),
      cap = d.tables.trip_link_capabilities_v1[0],
      op = d.tables.trip_link_operations_v1[0];
    if (kind === 'wrong-version') d.schema_version = 20;
    if (kind === 'wrong-format') d.financial_format = 'family.financial-export.v17';
    if (kind === 'activation') d.trip_link_restore_policy.capability_activation_allowed = true;
    if (kind === 'policy-extra') d.trip_link_restore_policy.trusted = true;
    if (kind === 'missing-table') {
      delete d.tables.trip_link_operation_references_v1;
      delete d.row_counts.trip_link_operation_references_v1;
    }
    if (kind === 'counts') d.row_counts.trip_link_operations_v1++;
    if (kind === 'unknown-table') {
      d.tables.extra = [];
      d.row_counts.extra = 0;
    }
    if (kind === 'unknown-root') d.token = 'secret';
    if (kind === 'raw-token') cap.token = 'secret';
    if (kind === 'wrong-digest') op.command_sha256 = 'b'.repeat(64);
    if (kind === 'foreign-Family') cap.family_id = 'ac330000-0000-4000-8000-000000000099';
    if (kind === 'foreign-user') cap.created_by_user_id = 'ac330000-0000-4000-8000-000000000099';
    if (kind === 'session-mismatch') op.original_session_id = 'ac330000-0000-4000-8000-000000000099';
    if (kind === 'history-ref') op.history_ref = 'b'.repeat(64);
    if (kind === 'missing-cap') {
      d.tables.trip_link_capabilities_v1 = [];
      d.row_counts.trip_link_capabilities_v1 = 0;
    }
    if (kind === 'missing-origin') {
      d.tables.trip_link_operations_v1 = [];
      d.row_counts.trip_link_operations_v1 = 0;
    }
    if (kind === 'generation-gap') cap.revision = '3';
    if (kind === 'unsafe-revision') cap.revision = '9007199254740992';
    if (kind === 'unknown-permission') cap.permissions.include_private = true;
    if (kind === 'wrong-purpose') cap.purpose = 'trip_invite';
    if (kind === 'expiry') cap.expires_at = '2028-12-17T12:00:00.000Z';
    if (kind === 'invalid-stamp') cap.created_at = '2026-02-30T00:00:00Z';
    if (kind === 'duplicate-origin') {
      d.tables.trip_link_operations_v1.push(structuredClone(op));
      d.row_counts.trip_link_operations_v1++;
    }
    if (kind === 'peer-Auth') {
      d.tables.trip_link_capability_references_v1.push(structuredClone(cap));
      d.row_counts.trip_link_capability_references_v1++;
    }
    if (kind === 'cancelled-effect') {
      op.status = 'cancelled';
      op.cancelled_by_session_id = op.original_session_id;
    }
    await expect(parseFamilyTripLinkExport(d)).rejects.toThrow();
  });
});
const liveFile = process.env.FAMILY_TRIP_LINK_EXPORT330_FIXTURES;
it.skipIf(!liveFile)('validates genuine coherent SQL/worker artifacts and altered graph refusals', async () => {
  if (!liveFile) throw Error('Owned fixture path required');
  expect(liveFile.startsWith('/private/tmp/family-trip-link-export330-')).toBe(true);
  const input = JSON.parse(readFileSync(liveFile, 'utf8'));
  let count = 0;
  for (const path of input.documents) {
    const bytes = readFileSync(path, 'utf8'),
      doc = JSON.parse(bytes),
      result = await readFamilyTripLinkExportDocument(bytes);
    expect(result.snapshot).toEqual(doc);
    expect(result.linkEvidence.capabilityActivationAllowed).toBe(false);
    count++;
    const changed = structuredClone(doc);
    changed.trip_link_restore_policy.replay_allowed = true;
    await expect(parseFamilyTripLinkExport(changed)).rejects.toThrow();
    const rows = doc.tables.trip_link_operations_v1;
    if (rows.length) {
      const bad = structuredClone(doc);
      bad.tables.trip_link_operations_v1[0].command_sha256 = '0'.repeat(64);
      await expect(parseFamilyTripLinkExport(bad)).rejects.toThrow();
    }
  }
  writeFileSync(input.proof, JSON.stringify({ complete: true, genuine_documents: count }) + '\n');
});
