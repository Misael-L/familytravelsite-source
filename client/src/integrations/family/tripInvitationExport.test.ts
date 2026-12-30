import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import metadata from '../../../tests/fixtures/familyTripMetadataExport326.json';
import { NEW_TRIP_EXPORT_POLICY, NEW_TRIP_EXPORT_TABLES } from './newTripExportLayer';
import { PHOTO_TRACKING_EXPORT_POLICY, PHOTO_TRACKING_EXPORT_TABLES } from './photoTrackingExportLayer';
import { EXTERNAL_COVER_EXPORT_POLICY, EXTERNAL_COVER_EXPORT_TABLES } from './tripExternalCoverExportLayer';
import {
  parseTripInvitationAcknowledgement,
  parseTripInvitationCommand,
  parseTripInvitationOutcome,
} from './tripInvitationCommand';
import {
  TRIP_INVITATION_EXPORT_POLICY,
  TRIP_INVITATION_EXPORT_TABLES,
  readFamilyTripInvitationExportDocument,
} from './tripInvitationExport';
import { TRIP_LINK_EXPORT_POLICY, TRIP_LINK_EXPORT_TABLES } from './tripLinkExport';
function empty() {
  const d: Record<string, any> = structuredClone(metadata.documents.owner);
  d.schema_version = 25;
  d.financial_format = 'family.financial-export.v22';
  Object.assign(d, {
    new_trip_restore_policy: NEW_TRIP_EXPORT_POLICY,
    trip_link_restore_policy: TRIP_LINK_EXPORT_POLICY,
    external_cover_restore_policy: EXTERNAL_COVER_EXPORT_POLICY,
    photo_tracking_restore_policy: PHOTO_TRACKING_EXPORT_POLICY,
    trip_invitation_restore_policy: TRIP_INVITATION_EXPORT_POLICY,
  });
  for (const k of [
    ...NEW_TRIP_EXPORT_TABLES,
    ...TRIP_LINK_EXPORT_TABLES,
    ...EXTERNAL_COVER_EXPORT_TABLES,
    ...PHOTO_TRACKING_EXPORT_TABLES,
    ...TRIP_INVITATION_EXPORT_TABLES,
  ])
    d.tables[k] = [];
  for (const [k, v] of Object.entries(d.tables)) d.row_counts[k] = (v as unknown[]).length;
  return d;
}
it('preserves a complete predecessor graph in an empty25 envelope without execution authority', async () => {
  const d = empty(),
    text = JSON.stringify(d),
    v = await readFamilyTripInvitationExportDocument(text);
  expect(v.schemaVersion).toBe(25);
  expect(v.snapshot).toEqual(d);
  expect(JSON.stringify(d)).toBe(text);
  expect(v.invitationEvidence.attendanceActivationAllowed).toBe(false);
  expect(v.invitationEvidence.replayAllowed).toBe(false);
});
it.each([
  'version',
  'format',
  'missing-own',
  'missing-peer',
  'count',
  'replay',
  'join',
  'capability',
  'extra-policy',
  'predecessor-policy',
  'malformed-own',
  'malformed-peer',
  'extra-root',
])('refuses corrupt %s preservation envelope', async (kind) => {
  const d = empty();
  if (kind === 'version') d.schema_version = 24;
  if (kind === 'format') d.financial_format = 'family.financial-export.v21';
  if (kind === 'missing-own') {
    delete d.tables.trip_invitation_acceptances_v1;
    delete d.row_counts.trip_invitation_acceptances_v1;
  }
  if (kind === 'missing-peer') {
    delete d.tables.trip_invitation_acceptance_references_v1;
    delete d.row_counts.trip_invitation_acceptance_references_v1;
  }
  if (kind === 'count') d.row_counts.trip_invitation_acceptances_v1 = 1;
  if (kind === 'replay') d.trip_invitation_restore_policy = { ...TRIP_INVITATION_EXPORT_POLICY, replay_allowed: true };
  if (kind === 'join')
    d.trip_invitation_restore_policy = { ...TRIP_INVITATION_EXPORT_POLICY, attendance_activation_allowed: true };
  if (kind === 'capability')
    d.trip_invitation_restore_policy = { ...TRIP_INVITATION_EXPORT_POLICY, capability_activation_allowed: true };
  if (kind === 'extra-policy') d.trip_invitation_restore_policy = { ...TRIP_INVITATION_EXPORT_POLICY, allow: true };
  if (kind === 'predecessor-policy')
    d.photo_tracking_restore_policy = { ...PHOTO_TRACKING_EXPORT_POLICY, dispatch_allowed: true };
  if (kind === 'malformed-own') {
    d.tables.trip_invitation_acceptances_v1 = [{ token: 'secret' }];
    d.row_counts.trip_invitation_acceptances_v1 = 1;
  }
  if (kind === 'malformed-peer') {
    d.tables.trip_invitation_acceptance_references_v1 = [{ user_id: 'secret' }];
    d.row_counts.trip_invitation_acceptance_references_v1 = 1;
  }
  if (kind === 'extra-root') d.activate = true;
  await expect(readFamilyTripInvitationExportDocument(JSON.stringify(d))).rejects.toThrow();
});
const path = process.env.FAMILY_TRIP_INVITATION343_FIXTURES;
it.skipIf(!path)('validates genuine RPC originals/outcomes, compiled exports and tampered histories', async () => {
  if (!path) throw Error('Owned fixture path required');
  const f = JSON.parse(readFileSync(path, 'utf8')) as {
    vectors: Record<string, any>[];
    documents: string[];
    proof: string;
  };
  expect(f.vectors.length).toBeGreaterThanOrEqual(7);
  let originals = 0,
    acknowledgements = 0,
    outcomes = 0,
    tampered = 0;
  for (const v of f.vectors) {
    const c = parseTripInvitationCommand(v.command);
    originals++;
    if (v.ack) {
      parseTripInvitationAcknowledgement(v.ack, c);
      acknowledgements++;
    }
    if (v.outcome) {
      parseTripInvitationOutcome(v.outcome, c, v.outcome.current_scope);
      outcomes++;
    }
  }
  expect(f.documents.length).toBeGreaterThanOrEqual(3);
  const docs = [];
  for (const p of f.documents) {
    const text = readFileSync(p, 'utf8'),
      value = await readFamilyTripInvitationExportDocument(text);
    expect(value.snapshot).toEqual(JSON.parse(text));
    docs.push(JSON.parse(text));
  }
  const own = docs.find((d) => d.tables.trip_invitation_acceptances_v1.length),
    peer = docs.find((d) => d.tables.trip_invitation_acceptance_references_v1.length);
  expect(own).toBeTruthy();
  expect(peer).toBeTruthy();
  for (const kind of [
    'request-hash',
    'subject-hash',
    'token-hash',
    'actor',
    'session',
    'link',
    'trip',
    'person',
    'roster',
    'revision',
    'status',
    'cancel-session',
    'duplicate',
    'peer-secret',
    'peer-digest',
    'peer-scope',
  ]) {
    const d = structuredClone(kind.startsWith('peer-') ? peer : own),
      row =
        d.tables[
          kind.startsWith('peer-') ? 'trip_invitation_acceptance_references_v1' : 'trip_invitation_acceptances_v1'
        ][0];
    if (kind === 'request-hash') row.request_sha256 = '0'.repeat(64);
    if (kind === 'subject-hash') row.subject_sha256 = '0'.repeat(64);
    if (kind === 'token-hash') row.token_sha256 = '0'.repeat(64);
    if (kind === 'actor') row.actor_user_id = '00000000-0000-4000-8000-000000000099';
    if (kind === 'session') row.original_session_id = '00000000-0000-4000-8000-000000000099';
    if (kind === 'link') row.link_id = '00000000-0000-4000-8000-000000000099';
    if (kind === 'trip') row.trip_id = '00000000-0000-4000-8000-000000000099';
    if (kind === 'person') row.actor_person_id = '00000000-0000-4000-8000-000000000099';
    if (kind === 'roster') row.roster_id = '00000000-0000-4000-8000-000000000099';
    if (kind === 'revision') row.expected_revision = '9007199254740991';
    if (kind === 'status') row.status = 'other';
    if (kind === 'cancel-session')
      row.cancelled_by_session_id =
        row.cancelled_by_session_id === null ? '00000000-0000-4000-8000-000000000099' : null;
    if (kind === 'duplicate') {
      d.tables.trip_invitation_acceptances_v1.push({ ...row });
      d.row_counts.trip_invitation_acceptances_v1++;
    }
    if (kind === 'peer-secret') row.original_session_id = 'private';
    if (kind === 'peer-digest') row.token_sha256 = '0'.repeat(64);
    if (kind === 'peer-scope') row.family_id = '00000000-0000-4000-8000-000000000099';
    await expect(readFamilyTripInvitationExportDocument(JSON.stringify(d))).rejects.toThrow();
    tampered++;
  }
  writeFileSync(
    f.proof,
    JSON.stringify({ complete: true, originals, acknowledgements, outcomes, documents: docs.length, tampered })
  );
});
