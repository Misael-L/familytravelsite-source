import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { z } from 'zod';
import { parseTripInvitationAcknowledgement, parseTripInvitationCommand } from './tripInvitationCommand';
import { parseFamilyPhotoTrackingExport } from './tripLinkExport';
import { metadataBytesDigest, metadataValueDigest } from './tripMetadataCommandContract';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z
  .string()
  .regex(/^[1-9][0-9]{0,15}$/)
  .refine((s) => BigInt(s) <= 9007199254740991n);
const stamp = z
  .string()
  .refine(
    (v) =>
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19)
  );
export const TRIP_INVITATION_EXPORT_TABLES = [
  'trip_invitation_acceptances_v1',
  'trip_invitation_acceptance_references_v1',
] as const;
export const TRIP_INVITATION_EXPORT_POLICY = Object.freeze({
  format: 'family.trip-invitation-export-policy.v1',
  mode: 'preserve_only',
  command_history: 'requester_owned',
  other_history: 'redacted_family_references',
  bearer_secrets: 'not_exported',
  restore: 'no_replay_or_attendance_or_capability_activation',
  replay_allowed: false,
  attendance_activation_allowed: false,
  capability_activation_allowed: false,
});
const common = {
  history_ref: hash,
  operation_id: uuid,
  family_id: uuid,
  actor_person_id: uuid,
  trip_id: uuid,
  link_id: uuid,
  status: z.enum(['committed', 'cancelled']),
  changed: z.boolean().nullable(),
  roster_id: uuid.nullable(),
  expected_revision: revision,
  resulting_revision: revision.nullable(),
  recorded_at: stamp,
};
const ownSchema = z
  .object({
    ...common,
    actor_user_id: uuid,
    original_session_id: uuid,
    token_sha256: hash,
    subject_sha256: hash,
    request_sha256: hash,
    cancelled_by_session_id: uuid.nullable(),
  })
  .strict();
const peerSchema = z.object(common).strict();
type Row = Record<string, unknown>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only Trip invitation export');
}
function object(raw: unknown): Row {
  check(raw && typeof raw === 'object' && !Array.isArray(raw));
  return raw as Row;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function index(raw: unknown, key: string) {
  check(Array.isArray(raw));
  const map = new Map<string, Row>();
  for (const item of raw) {
    const row = object(item);
    check(typeof row[key] === 'string' && !map.has(row[key]));
    map.set(row[key], row);
  }
  return map;
}
export async function tripInvitationHistoryRef(user: string, op: string) {
  uuid.parse(user);
  uuid.parse(op);
  return metadataBytesDigest(
    new TextEncoder().encode(
      '[' + ['family.trip-invitation-history.v1', user, op].map((s) => JSON.stringify(s)).join(', ') + ']'
    ).buffer
  );
}
type OwnInvitationRow = z.infer<typeof ownSchema>;
type InvitationRow = z.infer<typeof peerSchema>;
type InvitationReferences = {
  people: Map<string, Row>;
  trips: Map<string, Row>;
  rosters: Map<string, Row>;
  links: Map<string, Row>;
};
function validateInvitationReferences(
  row: InvitationRow,
  snapshot: Row,
  { people, trips, rosters, links }: InvitationReferences
) {
  const p = people.get(row.actor_person_id),
    t = trips.get(row.trip_id),
    l = links.get(row.link_id);
  check(
    row.family_id === snapshot.family_id &&
      p?.family_id === snapshot.family_id &&
      t &&
      l &&
      l.family_id === snapshot.family_id &&
      l.trip_id === row.trip_id &&
      l.purpose === 'trip_invite'
  );
  check(
    BigInt(row.expected_revision) <= BigInt(String(t.revision)) &&
      Date.parse(row.recorded_at) >= Date.parse(String(l.created_at))
  );
  if (row.status === 'cancelled')
    check(row.changed === null && row.roster_id === null && row.resulting_revision === null);
  else {
    check(
      typeof row.changed === 'boolean' &&
        row.roster_id !== null &&
        row.resulting_revision !== null &&
        BigInt(row.resulting_revision) === BigInt(row.expected_revision) + (row.changed ? 1n : 0n) &&
        BigInt(row.resulting_revision) <= BigInt(String(t.revision))
    );
    const roster = rosters.get(row.roster_id);
    check(
      roster &&
        roster.trip_id === row.trip_id &&
        roster.person_id === row.actor_person_id &&
        Date.parse(row.recorded_at) <= Date.parse(String(l.expires_at)) &&
        (l.revoked_at === null || Date.parse(row.recorded_at) <= Date.parse(String(l.revoked_at)))
    );
  }
}
async function validateInvitationOriginal(row: OwnInvitationRow, snapshot: Row, links: Map<string, Row>) {
  check(row.actor_user_id === snapshot.requester_user_id && row.actor_person_id === snapshot.requester_person_id);
  check(row.history_ref === (await tripInvitationHistoryRef(row.actor_user_id, row.operation_id)));
  const command = parseTripInvitationCommand({
    format: 'family.trip-invitation-command.v1',
    operation_id: row.operation_id,
    scope: {
      version: 1,
      layer: 'published',
      trip_id: row.trip_id,
      family_id: row.family_id,
      user_id: row.actor_user_id,
      person_id: row.actor_person_id,
      session_id: row.original_session_id,
    },
    link_id: row.link_id,
    token_sha256: row.token_sha256,
    expected_revision: Number(row.expected_revision),
    subject_sha256: row.subject_sha256,
  });
  check((await metadataValueDigest(command)) === row.request_sha256);
  check(row.status === 'cancelled' ? row.cancelled_by_session_id !== null : row.cancelled_by_session_id === null);
  const link = links.get(row.link_id);
  check(link && (link.token_sha256 === undefined || link.token_sha256 === row.token_sha256));
  parseTripInvitationAcknowledgement(
    {
      format: 'family.trip-invitation-ack.v1',
      operation_id: row.operation_id,
      trip_id: row.trip_id,
      person_id: row.actor_person_id,
      link_id: row.link_id,
      original_session_id: row.original_session_id,
      status: row.status,
      changed: row.changed,
      roster_id: row.roster_id,
      revision_before: Number(row.expected_revision),
      revision_after: row.resulting_revision === null ? null : Number(row.resulting_revision),
      read_current_required: true,
    },
    command
  );
}
/** A detached24 graph validates all predecessor domains. The untouched25 artifact
 * remains evidence only: no replay, rejoin, enrollment or capability activation. */
export async function parseFamilyTripInvitationExport(raw: unknown) {
  check(new TextEncoder().encode(JSON.stringify(raw)).length <= 8388608);
  const snapshot = structuredClone(object(raw)),
    tables = object(snapshot.tables),
    counts = object(snapshot.row_counts);
  check(
    snapshot.schema_version === 25 &&
      snapshot.financial_format === 'family.financial-export.v22' &&
      same(snapshot.trip_invitation_restore_policy, TRIP_INVITATION_EXPORT_POLICY)
  );
  check(same(Object.keys(tables).sort(), Object.keys(counts).sort()));
  for (const [key, rows] of Object.entries(tables)) check(Array.isArray(rows) && counts[key] === rows.length);
  check(
    Array.isArray(tables.trip_invitation_acceptances_v1) &&
      Array.isArray(tables.trip_invitation_acceptance_references_v1)
  );
  const own = tables.trip_invitation_acceptances_v1.map((r) => ownSchema.parse(r));
  const peers = tables.trip_invitation_acceptance_references_v1.map((r) => peerSchema.parse(r));
  const view = structuredClone(snapshot),
    priorTables = object(view.tables),
    priorCounts = object(view.row_counts);
  view.schema_version = 24;
  view.financial_format = 'family.financial-export.v21';
  delete view.trip_invitation_restore_policy;
  for (const key of TRIP_INVITATION_EXPORT_TABLES) {
    delete priorTables[key];
    delete priorCounts[key];
  }
  const previous = await parseFamilyPhotoTrackingExport(view);
  const people = index(tables.people, 'id'),
    trips = index(tables.trip_identity_trip_references_v1, 'id'),
    rosters = index(tables.trip_identity_roster_references_v1, 'id');
  check(Array.isArray(tables.trip_link_capabilities_v1) && Array.isArray(tables.trip_link_capability_references_v1));
  const links = index([...tables.trip_link_capabilities_v1, ...tables.trip_link_capability_references_v1], 'link_id');
  index([...own, ...peers], 'history_ref');
  const references = { people, trips, rosters, links };
  for (const row of [...own, ...peers]) validateInvitationReferences(row, snapshot, references);
  for (const row of own) await validateInvitationOriginal(row, snapshot, links);
  for (const row of peers) check(row.actor_person_id !== snapshot.requester_person_id);
  check(same(raw, snapshot));
  return freeze({
    ...previous,
    schemaVersion: 25 as const,
    snapshot,
    invitationEvidence: {
      format: 'family.trip-invitation-export-evidence.v1' as const,
      mode: 'preserve_only' as const,
      replayAllowed: false as const,
      attendanceActivationAllowed: false as const,
      capabilityActivationAllowed: false as const,
      tables: { trip_invitation_acceptances_v1: own, trip_invitation_acceptance_references_v1: peers },
    },
  });
}
export async function readFamilyTripInvitationExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= 8388608);
  return parseFamilyTripInvitationExport(JSON.parse(text));
}
