import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { NEW_TRIP_EXPORT_TABLES } from './newTripExportLayer';
import { PHOTO_TRACKING_EXPORT_TABLES } from './photoTrackingExportLayer';
import { EXTERNAL_COVER_EXPORT_TABLES, validateExternalCoverExportLayer } from './tripExternalCoverExportLayer';
import { parseFamilyTripIdentityExport } from './tripIdentityExport';
import { metadataExportValueDigest as digest } from './tripMetadataExportDigest';
import {
  TRIP_METADATA_EXPORT_POLICY,
  TRIP_METADATA_EXPORT_TABLES,
  tripMetadataExportSchemas,
} from './tripMetadataExportSchema';
type Row = Record<string, any>;
const MAX_BYTES = 8388608;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only Trip metadata export');
}
function object(v: unknown): Row {
  check(v && typeof v === 'object' && !Array.isArray(v));
  return v as Row;
}
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function index(rows: Row[], key: string) {
  const result = new Map<string, Row>();
  for (const r of rows) {
    check(!result.has(r[key]));
    result.set(r[key], r);
  }
  return result;
}
function fields(r: Row) {
  return {
    name: r.requested_name,
    notes: r.requested_notes,
    occasion: r.requested_occasion,
    reminder_days: r.requested_reminder_days,
  };
}
function scope(r: Row) {
  return {
    version: 1,
    layer: 'published',
    trip_id: r.trip_id,
    family_id: r.family_id,
    user_id: r.actor_user_id,
    person_id: r.actor_person_id,
    session_id: r.original_session_id,
  };
}
function selection(kind: unknown, url: unknown, file: unknown, files: Map<string, Row>, trip: string) {
  if (kind === 'none' || kind === 'clear') {
    check(url === null && file === null);
    return { kind: 'none' };
  }
  if (kind === 'remote') {
    check(typeof url === 'string' && file === null);
    return { kind: 'remote', url };
  }
  check(kind === 'private' || kind === 'upload');
  check(url === null && typeof file === 'string');
  const f = files.get(file);
  check(f && f.trip_id === trip);
  return { kind: 'private', file_id: file, sha256: f.sha256, mime_type: f.mime_type, byte_size: f.size_bytes };
}
async function metadata(raw: unknown, version: 20 | 22 | 23 | 24) {
  const d = object(raw),
    t = object(d.tables),
    counts = object(d.row_counts);
  check(
    d.schema_version === version &&
      d.financial_format ===
        (version === 24
          ? 'family.financial-export.v21'
          : version === 20
            ? 'family.financial-export.v17'
            : version === 23
              ? 'family.financial-export.v20'
              : 'family.financial-export.v19') &&
      same(d.trip_metadata_restore_policy, TRIP_METADATA_EXPORT_POLICY)
  );
  check(same(Object.keys(t).sort(), Object.keys(counts).sort()));
  for (const [k, v] of Object.entries(t)) check(Array.isArray(v) && counts[k] === v.length);
  const section: Record<string, Row[]> = {};
  for (const k of TRIP_METADATA_EXPORT_TABLES) {
    check(Array.isArray(t[k]));
    section[k] = t[k].map((r: unknown) => tripMetadataExportSchemas[k].parse(r));
  }
  const people = index(t.people, 'id'),
    trips = index(t.trip_identity_trip_references_v1, 'id'),
    snapshots = index(section.trip_metadata_snapshots_v1, 'trip_id'),
    files = index(section.trip_cover_files_v1, 'file_id');
  check(same([...trips.keys()].sort(), [...snapshots.keys()].sort()));
  const person = (id: string) => {
    const p = people.get(id);
    check(p && p.family_id === d.family_id);
    return p;
  };
  check(person(d.requester_person_id).user_id === d.requester_user_id);
  for (const [id, r] of snapshots) {
    const trip = trips.get(id);
    check(trip && r.family_id === d.family_id && r.revision === trip.revision);
  }
  for (const r of t.trips) {
    const s = snapshots.get(r.id);
    check(s);
    for (const k of ['name', 'notes', 'occasion', 'reminder_days', 'cover_url']) check(same(s[k], r[k]));
  }
  for (const f of files.values()) {
    check(f.family_id === d.family_id && snapshots.has(f.trip_id));
    if (f.uploaded_by !== null) person(f.uploaded_by);
  }
  const refs = index(section.trip_cover_refs, 'trip_id');
  for (const r of refs.values()) {
    const s = snapshots.get(r.trip_id),
      f = files.get(r.file_id);
    check(
      s && f && f.trip_id === r.trip_id && s.cover_url === null && f.deleted_at === null && f.purge_enqueued_at === null
    );
  }
  const inventory = index(d.file_inventory, 'id');
  for (const f of files.values()) {
    const trip = trips.get(f.trip_id),
      listed = inventory.get(f.file_id);
    check(trip);
    if (trip.deleted_at === null && f.deleted_at === null) {
      check(listed);
      for (const k of [
        'trip_id',
        'original_name',
        'mime_type',
        'size_bytes',
        'uploaded_by',
        'starred',
        'description',
        'created_at',
      ])
        check(same(f[k], listed[k]));
    } else check(!listed);
  }
  const externalCoverEvidence = version !== 20 ? await validateExternalCoverExportLayer(d) : undefined;
  for (const kind of ['header', 'cover'] as const) {
    const own = section[`trip_${kind}_operations_v1`],
      peer = section[`trip_${kind}_operation_references_v1`];
    index([...own, ...peer], 'history_ref');
    for (const r of [...own, ...peer]) {
      check(r.family_id === d.family_id);
      person(r.actor_person_id);
      const s = snapshots.get(r.trip_id);
      check(s);
      if (r.status === 'cancelled') check(r.changed === null && r.resulting_revision === null);
      else
        check(
          typeof r.changed === 'boolean' &&
            r.resulting_revision !== null &&
            BigInt(r.resulting_revision) <= BigInt(s.revision)
        );
    }
    for (const r of peer) {
      if (kind === 'cover' && r.status === 'committed') {
        const before = selection(r.previous_kind, r.previous_url, r.previous_file_id, files, r.trip_id),
          after = selection(r.selection_kind, r.remote_url, r.file_id, files, r.trip_id);
        check(r.changed !== same(before, after));
      }
    }
    if (kind === 'cover' && version === 20) {
      // Once a modern cover command commits, the legacy creation endpoint is
      // sealed. A private selection can change only through the closed cover
      // protocol. Equal-revision effects can share one SQL transaction, so keep
      // all possible terminal effects rather than inventing a timestamp order.
      for (const tripId of snapshots.keys()) {
        const commits = [...own, ...peer].filter((r) => r.trip_id === tripId && r.status === 'committed');
        if (!commits.length) continue;
        const maximum = commits.reduce(
          (n, r) => (BigInt(r.resulting_revision) > n ? BigInt(r.resulting_revision) : n),
          0n
        );
        const latest = commits.filter((r) => BigInt(r.resulting_revision) === maximum),
          ref = refs.get(tripId);
        check(
          latest.some((r) => {
            const ownRecord = Object.prototype.hasOwnProperty.call(r, 'actor_user_id'),
              kind = ownRecord ? r.requested_kind : r.selection_kind,
              file = ownRecord ? r.result_file_id : r.file_id;
            return kind === 'upload' ? ref?.file_id === file : !ref;
          })
        );
      }
    }
    for (const r of own) {
      check(r.actor_user_id === d.requester_user_id && r.actor_person_id === d.requester_person_id);
      check(
        (await digest(['family.trip-metadata-history.v1', kind, r.actor_user_id, r.operation_id])) === r.history_ref
      );
      if (r.status === 'committed')
        check(
          r.cancelled_by_session_id === null &&
            BigInt(r.resulting_revision) >= BigInt(r.expected_revision) &&
            BigInt(r.resulting_revision) <= BigInt(r.expected_revision) + 1n &&
            (r.changed || r.resulting_revision === r.expected_revision)
        );
      else check(r.cancelled_by_session_id !== null);
      if (kind === 'header') {
        const f = fields(r);
        check(
          (await digest({
            format: 'family.trip-header-command.v1',
            operation_id: r.operation_id,
            scope: scope(r),
            expected_revision: Number(r.expected_revision),
            header_sha256: r.header_sha256,
            fields: f,
          })) === r.command_sha256
        );
        if (r.status === 'committed') check(r.changed === ((await digest(f)) !== r.header_sha256));
      } else {
        const desired: Row = { kind: r.requested_kind };
        if (r.requested_kind === 'remote') {
          check(
            r.requested_url !== null &&
              r.requested_sha256 === null &&
              r.requested_mime_type === null &&
              r.requested_byte_size === null
          );
          desired.url = r.requested_url;
        } else if (r.requested_kind === 'upload') {
          check(
            r.requested_url === null &&
              r.requested_sha256 !== null &&
              r.requested_mime_type !== null &&
              r.requested_byte_size !== null
          );
          Object.assign(desired, {
            sha256: r.requested_sha256,
            mime_type: r.requested_mime_type,
            byte_size: r.requested_byte_size,
          });
        } else
          check(
            r.requested_url === null &&
              r.requested_sha256 === null &&
              r.requested_mime_type === null &&
              r.requested_byte_size === null
          );
        check(
          (await digest({
            format: 'family.trip-cover-command.v1',
            operation_id: r.operation_id,
            scope: scope(r),
            expected_revision: Number(r.expected_revision),
            cover_sha256: r.cover_sha256,
            desired,
          })) === r.command_sha256
        );
        if (r.status === 'cancelled')
          check(
            r.previous_kind === null &&
              r.previous_url === null &&
              r.previous_file_id === null &&
              r.result_file_id === null
          );
        else {
          const before = selection(r.previous_kind, r.previous_url, r.previous_file_id, files, r.trip_id),
            after = selection(r.requested_kind, r.requested_url, r.result_file_id, files, r.trip_id);
          check((await digest(before)) === r.cover_sha256 && r.changed !== same(before, after));
          if (r.requested_kind === 'upload') {
            const f = files.get(r.result_file_id);
            check(
              f &&
                f.sha256 === r.requested_sha256 &&
                f.mime_type === r.requested_mime_type &&
                f.size_bytes === r.requested_byte_size
            );
          }
        }
      }
    }
  }
  return { section, externalCoverEvidence };
}
/** Validate the complete20 or22 layers before the detached19 predecessor
 * checks. Both retain the untouched original snapshot and every metadata row. */
async function parseMetadataExport(raw: unknown, version: 20 | 22 | 23 | 24) {
  check(new TextEncoder().encode(JSON.stringify(raw)).length <= MAX_BYTES);
  const snapshot = structuredClone(object(raw)),
    { section, externalCoverEvidence } = await metadata(snapshot, version),
    view = structuredClone(snapshot);
  view.schema_version = 19;
  view.financial_format = 'family.financial-export.v16';
  delete view.trip_metadata_restore_policy;
  for (const k of TRIP_METADATA_EXPORT_TABLES) {
    delete view.tables[k];
    delete view.row_counts[k];
  }
  if (version !== 20) {
    delete view.external_cover_restore_policy;
    for (const k of EXTERNAL_COVER_EXPORT_TABLES) {
      delete view.tables[k];
      delete view.row_counts[k];
    }
  }
  if (version === 23 || version === 24) {
    delete view.new_trip_restore_policy;
    for (const k of NEW_TRIP_EXPORT_TABLES) {
      delete view.tables[k];
      delete view.row_counts[k];
    }
  }
  if (version === 24) {
    delete view.photo_tracking_restore_policy;
    for (const k of PHOTO_TRACKING_EXPORT_TABLES) {
      delete view.tables[k];
      delete view.row_counts[k];
    }
  }
  const previous = parseFamilyTripIdentityExport(view);
  check(same(raw, snapshot));
  return freeze({
    ...previous,
    schemaVersion: version,
    ...(externalCoverEvidence ? { externalCoverEvidence } : {}),
    snapshot,
    metadataEvidence: {
      format: 'family.trip-metadata-export-evidence.v1' as const,
      mode: 'preserve_only' as const,
      replayAllowed: false as const,
      tables: section,
    },
  });
}
export async function parseFamilyTripMetadataExport(raw: unknown) {
  const result = await parseMetadataExport(raw, 20);
  return freeze({ ...result, schemaVersion: 20 as const });
}
/** Internal22 composition still requires the complete provider layer; no validation bypass. */
export async function parseFamilyTripMetadataCoverExport(raw: unknown) {
  const result = await parseMetadataExport(raw, 22);
  check(result.externalCoverEvidence);
  return freeze({ ...result, schemaVersion: 22 as const, externalCoverEvidence: result.externalCoverEvidence });
}
export async function readFamilyTripMetadataExportDocument(text: string) {
  check(typeof text === 'string' && new TextEncoder().encode(text).length <= MAX_BYTES);
  return parseFamilyTripMetadataExport(JSON.parse(text));
}

/** Complete23 composition validates creation history before the predecessor graph. */
export async function parseFamilyTripMetadataNewTripExport(raw: unknown) {
  const result = await parseMetadataExport(raw, 23);
  check(result.externalCoverEvidence?.newTripEvidence);
  return freeze({
    ...result,
    schemaVersion: 23 as const,
    externalCoverEvidence: result.externalCoverEvidence,
    newTripEvidence: result.externalCoverEvidence.newTripEvidence,
  });
}

export async function parseFamilyTripMetadataPhotoTrackingExport(raw: unknown) {
  const result = await parseMetadataExport(raw, 24);
  check(result.externalCoverEvidence);
  return freeze({ ...result, schemaVersion: 24 as const, externalCoverEvidence: result.externalCoverEvidence });
}
