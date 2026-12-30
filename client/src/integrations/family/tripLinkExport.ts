import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { z } from 'zod';
import { parseTripLinkCommand, tripLinkPermissions } from './tripLinkLifecycleContract';
import { metadataBytesDigest, metadataValueDigest } from './tripMetadataCommandContract';
import {
  parseFamilyTripMetadataCoverExport,
  parseFamilyTripMetadataExport,
  parseFamilyTripMetadataNewTripExport,
  parseFamilyTripMetadataPhotoTrackingExport,
} from './tripMetadataExport';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,15})$/)
  .refine((v) => BigInt(v) <= 9007199254740991n);
const stamp = z
  .string()
  .refine(
    (v) =>
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19)
  );
const purpose = z.enum(['public_read', 'trip_invite']);
export const TRIP_LINK_EXPORT_TABLES = [
  'trip_link_capabilities_v1',
  'trip_link_capability_references_v1',
  'trip_link_operations_v1',
  'trip_link_operation_references_v1',
] as const;
export const TRIP_LINK_EXPORT_POLICY = Object.freeze({
  format: 'family.trip-link-export-policy.v1',
  mode: 'preserve_only',
  command_history: 'requester_owned',
  other_history: 'redacted_family_references',
  bearer_secrets: 'not_exported',
  restore: 'no_replay_or_capability_activation',
  replay_allowed: false,
  capability_activation_allowed: false,
});
const cap = {
  link_id: uuid,
  trip_id: uuid,
  family_id: uuid,
  purpose,
  revision: revision.refine((v) => v !== '0'),
  created_by_person_id: uuid,
  created_at: stamp,
  expires_at: stamp,
  revoked_at: stamp.nullable(),
  permissions: tripLinkPermissions.nullable(),
};
const operation = {
  history_ref: hash,
  operation_id: uuid,
  family_id: uuid,
  actor_person_id: uuid,
  trip_id: uuid,
  status: z.enum(['committed', 'cancelled']),
  changed: z.boolean().nullable(),
  resulting_revision: revision.nullable(),
  recorded_at: stamp,
};
const schemas = {
  trip_link_capabilities_v1: z.object({ ...cap, created_by_user_id: uuid, token_sha256: hash }).strict(),
  trip_link_capability_references_v1: z.object(cap).strict(),
  trip_link_operations_v1: z
    .object({
      ...operation,
      actor_user_id: uuid,
      original_session_id: uuid,
      command_sha256: hash,
      command: z.unknown().transform(parseTripLinkCommand),
      cancelled_by_session_id: uuid.nullable(),
    })
    .strict(),
  trip_link_operation_references_v1: z.union([
    z
      .object({
        ...operation,
        purpose,
        status: z.literal('committed'),
        effect_kind: z.enum(['issue', 'revoke']),
        link_id: uuid.nullable(),
      })
      .strict(),
    z.object({ ...operation, purpose, status: z.literal('cancelled') }).strict(),
  ]),
};
type Row = Record<string, any>;
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only Trip link export');
}
function object(v: unknown): Row {
  check(v && typeof v === 'object' && !Array.isArray(v));
  return v as Row;
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function index(rows: Row[], key: string) {
  const map = new Map<string, Row>();
  for (const row of rows) {
    check(!map.has(row[key]));
    map.set(row[key], row);
  }
  return map;
}
export async function tripLinkExportHistoryRef(user: string, operationId: string) {
  uuid.parse(user);
  uuid.parse(operationId);
  const text = '[' + ['family.trip-link-history.v1', user, operationId].map((v) => JSON.stringify(v)).join(', ') + ']';
  return metadataBytesDigest(new TextEncoder().encode(text).buffer);
}
/** The21 entry validates a detached20 predecessor view;22 composes the full
 * provider-aware metadata graph. Both retain the untouched original snapshot
 * and cannot grant access, activate a capability or dispatch an original command. */
async function parseLinkExport(raw: unknown, version: 21 | 22 | 23 | 24) {
  check(new TextEncoder().encode(JSON.stringify(raw)).length <= 8388608);
  const snapshot = structuredClone(object(raw)),
    tables = object(snapshot.tables),
    counts = object(snapshot.row_counts);
  check(
    snapshot.schema_version === version &&
      snapshot.financial_format ===
        (version === 24
          ? 'family.financial-export.v21'
          : version === 21
            ? 'family.financial-export.v18'
            : version === 23
              ? 'family.financial-export.v20'
              : 'family.financial-export.v19') &&
      same(snapshot.trip_link_restore_policy, TRIP_LINK_EXPORT_POLICY)
  );
  check(same(Object.keys(tables).sort(), Object.keys(counts).sort()));
  for (const [key, rows] of Object.entries(tables)) check(Array.isArray(rows) && counts[key] === rows.length);
  const section: Record<string, Row[]> = {};
  for (const key of TRIP_LINK_EXPORT_TABLES) {
    check(Array.isArray(tables[key]));
    section[key] = tables[key].map((r: unknown) => schemas[key].parse(r));
  }
  const view = structuredClone(snapshot);
  if (version === 21) {
    view.schema_version = 20;
    view.financial_format = 'family.financial-export.v17';
  }
  delete view.trip_link_restore_policy;
  for (const key of TRIP_LINK_EXPORT_TABLES) {
    delete view.tables[key];
    delete view.row_counts[key];
  }
  const previous =
    version === 24
      ? await parseFamilyTripMetadataPhotoTrackingExport(view)
      : version === 21
        ? await parseFamilyTripMetadataExport(view)
        : version === 23
          ? await parseFamilyTripMetadataNewTripExport(view)
          : await parseFamilyTripMetadataCoverExport(view);
  const people = index(tables.people, 'id'),
    trips = index(tables.trip_identity_trip_references_v1, 'id');
  const ownCaps = section.trip_link_capabilities_v1,
    peerCaps = section.trip_link_capability_references_v1,
    ownOps = section.trip_link_operations_v1,
    peerOps = section.trip_link_operation_references_v1;
  const caps = index([...ownCaps, ...peerCaps], 'link_id');
  index([...ownOps, ...peerOps], 'history_ref');
  const groups = new Map<string, { caps: Row[]; changes: bigint[]; commits: bigint[] }>();
  const group = (trip: string, p: string) => {
    const key = trip + ':' + p;
    let value = groups.get(key);
    if (!value) {
      value = { caps: [], changes: [], commits: [] };
      groups.set(key, value);
    }
    return value;
  };
  const person = (id: string) => {
    const p = people.get(id);
    check(p && p.family_id === snapshot.family_id);
    return p;
  };
  for (const c of caps.values()) {
    check(c.family_id === snapshot.family_id && trips.has(c.trip_id));
    person(c.created_by_person_id);
    check((c.purpose === 'trip_invite') === (c.permissions === null));
    const created = Date.parse(c.created_at),
      expires = Date.parse(c.expires_at),
      limit = (c.purpose === 'trip_invite' ? 720 : 2160) * 3600000;
    check(
      expires > created && expires - created <= limit && (c.revoked_at === null || Date.parse(c.revoked_at) >= created)
    );
    group(c.trip_id, c.purpose).caps.push(c);
  }
  for (const c of ownCaps)
    check(
      c.created_by_user_id === snapshot.requester_user_id && c.created_by_person_id === snapshot.requester_person_id
    );
  const issues = new Map<string, Row>();
  for (const o of [...ownOps, ...peerOps]) {
    check(o.family_id === snapshot.family_id && trips.has(o.trip_id));
    person(o.actor_person_id);
    const own = Object.prototype.hasOwnProperty.call(o, 'actor_user_id');
    const command = own ? parseTripLinkCommand(o.command) : null;
    const kind = command ? command.desired.kind : o.effect_kind,
      p = command ? command.purpose : o.purpose;
    if (own) {
      check(o.actor_user_id === snapshot.requester_user_id && o.actor_person_id === snapshot.requester_person_id);
      check(o.command_sha256 === (await metadataValueDigest(command)));
      check(o.history_ref === (await tripLinkExportHistoryRef(o.actor_user_id, o.operation_id)));
      check(
        command &&
          command.operation_id === o.operation_id &&
          command.scope.trip_id === o.trip_id &&
          command.scope.family_id === o.family_id &&
          command.scope.user_id === o.actor_user_id &&
          command.scope.person_id === o.actor_person_id &&
          command.scope.session_id === o.original_session_id
      );
      check(BigInt(command.expected_trip_revision) <= BigInt(trips.get(o.trip_id)?.revision ?? '-1'));
    }
    if (o.status === 'cancelled') {
      check(o.changed === null && o.resulting_revision === null);
      if (own) check(o.cancelled_by_session_id !== null);
      continue;
    }
    check(
      typeof o.changed === 'boolean' && o.resulting_revision !== null && (!own || o.cancelled_by_session_id === null)
    );
    const g = group(o.trip_id, p),
      result = BigInt(o.resulting_revision);
    g.commits.push(result);
    if (o.changed) g.changes.push(result);
    if (command) check(result === BigInt(command.expected_link_revision) + (o.changed ? 1n : 0n));
    if (kind === 'issue') {
      const id = command && command.desired.kind === 'issue' ? command.desired.link_id : o.link_id,
        c = caps.get(id);
      check(
        o.changed &&
          c &&
          c.trip_id === o.trip_id &&
          c.purpose === p &&
          c.created_by_person_id === o.actor_person_id &&
          BigInt(c.revision) >= result &&
          !issues.has(id)
      );
      issues.set(id, o);
      if (command && command.desired.kind === 'issue')
        check(
          same(c.permissions, command.desired.permissions) &&
            Date.parse(c.expires_at) === Date.parse(command.desired.expires_at) &&
            c.token_sha256 === command.desired.token_sha256
        );
    } else check(kind === 'revoke' && (own || o.link_id === null));
  }
  check(issues.size === caps.size);
  for (const g of groups.values()) {
    const revisions = g.caps.map((c) => BigInt(c.revision)),
      maximum = revisions.reduce((a, b) => (a > b ? a : b), 0n),
      open = g.caps.filter((c) => c.revoked_at === null);
    check(
      new Set(revisions.map(String)).size === revisions.length &&
        open.length <= 1 &&
        (!open.length || BigInt(open[0].revision) === maximum)
    );
    const changes = g.changes.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    check(
      BigInt(changes.length) === maximum &&
        changes.every((v, i) => v === BigInt(i) + 1n) &&
        g.commits.every((v) => v <= maximum)
    );
  }
  check(same(raw, snapshot));
  return freeze({
    ...previous,
    schemaVersion: version,
    snapshot,
    linkEvidence: {
      format: 'family.trip-link-export-evidence.v1' as const,
      mode: 'preserve_only' as const,
      replayAllowed: false as const,
      capabilityActivationAllowed: false as const,
      tables: section,
    },
  });
}
export async function parseFamilyTripLinkExport(raw: unknown) {
  const result = await parseLinkExport(raw, 21);
  return freeze({ ...result, schemaVersion: 21 as const });
}
/** Full22 parser: complete prior graphs plus merged cover originals and facts. */
export async function parseFamilyTripExternalCoverExport(raw: unknown) {
  const result = await parseLinkExport(raw, 22);
  check(result.externalCoverEvidence);
  return freeze({ ...result, schemaVersion: 22 as const, externalCoverEvidence: result.externalCoverEvidence });
}
export async function readFamilyTripExternalCoverExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= 8388608);
  return parseFamilyTripExternalCoverExport(JSON.parse(text));
}
export async function readFamilyTripLinkExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= 8388608);
  return parseFamilyTripLinkExport(JSON.parse(text));
}

/** Complete creation-aware archive; no server mutation or I/O is performed. */
export async function parseFamilyNewTripExport(raw: unknown) {
  const result = await parseLinkExport(raw, 23);
  check(result.externalCoverEvidence?.newTripEvidence);
  return freeze({
    ...result,
    schemaVersion: 23 as const,
    newTripEvidence: result.externalCoverEvidence.newTripEvidence,
  });
}
export async function readFamilyNewTripExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= 8388608);
  return parseFamilyNewTripExport(JSON.parse(text));
}

export async function parseFamilyPhotoTrackingExport(raw: unknown) {
  const result = await parseLinkExport(raw, 24);
  check(result.externalCoverEvidence?.trackingEvidence);
  return freeze({
    ...result,
    schemaVersion: 24 as const,
    trackingEvidence: result.externalCoverEvidence.trackingEvidence,
  });
}
export async function readFamilyPhotoTrackingExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= 8388608);
  return parseFamilyPhotoTrackingExport(JSON.parse(text));
}
