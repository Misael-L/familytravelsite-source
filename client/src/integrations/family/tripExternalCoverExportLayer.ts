import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { z } from 'zod';
import { normalizeExternalPhoto } from '../../../../supabase/functions/_shared/externalPhoto';
import { validateNewTripExportLayer } from './newTripExportLayer';
import { validatePhotoTrackingExportLayer } from './photoTrackingExportLayer';
import { metadataExportValueDigest as externalCoverValueDigest } from './tripMetadataExportDigest';
import {
  metadataExportOperationBase as base,
  metadataExportHash as hash,
  metadataExportId as id,
  metadataRemoteUrlValid,
  metadataExportOwnOperation as own,
  metadataExportStamp as stamp,
} from './tripMetadataExportSchema';
type Row = Record<string, any>;
export const EXTERNAL_COVER_EXPORT_TABLES = [
  'trip_external_cover_refs_v1',
  'external_photo_facts_v1',
  'external_photo_renditions_v1',
  'trip_cover_operations_v2',
  'trip_cover_operation_references_v2',
] as const;
export const EXTERNAL_COVER_EXPORT_POLICY = Object.freeze({
  format: 'family.external-cover-export-policy.v1',
  mode: 'preserve_only',
  command_history: 'requester_owned',
  other_history: 'redacted_family_references',
  provider_facts: 'referenced_only',
  external_images: 'not_downloaded_or_rehosted',
  provider_tracking: 'not_replayed',
  restore: 'no_replay_or_cover_activation',
  replay_allowed: false,
  cover_activation_allowed: false,
  external_fetch_allowed: false,
});
const text = z.string().refine((v) => !v.includes('\0') && new TextDecoder().decode(new TextEncoder().encode(v)) === v);
const remote = text.refine(metadataRemoteUrlValid);
const selectionKind = z.enum(['clear', 'remote', 'upload', 'external']);
const previous = {
  previous_kind: z.enum(['none', 'remote', 'private', 'external']),
  previous_url: text.nullable(),
  previous_fact_id: id.nullable(),
  previous_file_id: id.nullable(),
};
const schemas = {
  trip_external_cover_refs_v1: z.object({ trip_id: id, fact_id: id }).strict(),
  external_photo_facts_v1: z
    .object({
      id,
      provider: z.literal('unsplash'),
      provider_photo_id: text,
      provider_author_id: text,
      author_name: text,
      author_username: text,
      width_px: z.number().int(),
      height_px: z.number().int(),
      download_location: text,
      metadata_sha256: hash,
      recorded_at: stamp,
    })
    .strict(),
  external_photo_renditions_v1: z.object({ fact_id: id, role: z.enum(['regular', 'thumb']), url: text }).strict(),
  trip_cover_operations_v2: z
    .object({
      ...own,
      cover_sha256: hash,
      requested_kind: selectionKind,
      requested_url: remote.nullable(),
      requested_fact_id: id.nullable(),
      requested_sha256: hash.nullable(),
      requested_mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']).nullable(),
      requested_byte_size: z.number().int().min(1).max(8388608).nullable(),
      ...previous,
      previous_kind: previous.previous_kind.nullable(),
      result_file_id: id.nullable(),
    })
    .strict(),
  trip_cover_operation_references_v2: z.union([
    z
      .object({
        ...base,
        status: z.literal('committed'),
        selection_kind: selectionKind,
        remote_url: remote.nullable(),
        fact_id: id.nullable(),
        file_id: id.nullable(),
        ...previous,
      })
      .strict(),
    z.object({ ...base, status: z.literal('cancelled') }).strict(),
  ]),
};
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only external cover export');
}
function index(rows: Row[], key: string) {
  const m = new Map<string, Row>();
  for (const r of rows) {
    check(!m.has(r[key]));
    m.set(r[key], r);
  }
  return m;
}
export { externalCoverValueDigest };
export const externalCoverHistoryRef = (user: string, operation: string) => {
  id.parse(user);
  id.parse(operation);
  return externalCoverValueDigest(['family.trip-cover-history.v2', user, operation]);
};
/** Complete22 layer validation. The caller also validates the predecessor graph;
 * this evidence never grants a URL fetch, Storage access, cover activation or replay. */
export async function validateExternalCoverExportLayer(d: Row) {
  check(
    [22, 23, 24].includes(d.schema_version) &&
      d.financial_format ===
        (d.schema_version === 24
          ? 'family.financial-export.v21'
          : d.schema_version === 23
            ? 'family.financial-export.v20'
            : 'family.financial-export.v19') &&
      same(d.external_cover_restore_policy, EXTERNAL_COVER_EXPORT_POLICY)
  );
  const t = d.tables,
    section: Record<string, Row[]> = {};
  for (const k of EXTERNAL_COVER_EXPORT_TABLES) {
    check(Array.isArray(t[k]));
    section[k] = t[k].map((r: unknown) => schemas[k].parse(r));
  }
  const facts = index(section.external_photo_facts_v1, 'id'),
    roles = new Map<string, string>(),
    digests = new Set<string>();
  for (const r of section.external_photo_renditions_v1) {
    const key = r.fact_id + ':' + r.role;
    check(facts.has(r.fact_id) && !roles.has(key));
    roles.set(key, r.url);
  }
  for (const f of facts.values()) {
    const photo = normalizeExternalPhoto({
      format: 'family.external-photo.v1',
      provider: f.provider,
      photo_id: f.provider_photo_id,
      author: { id: f.provider_author_id, name: f.author_name, username: f.author_username },
      width: f.width_px,
      height: f.height_px,
      download_location: f.download_location,
      renditions: ['regular', 'thumb'].map((role) => ({ role, url: roles.get(f.id + ':' + role) })),
    });
    check((await externalCoverValueDigest(photo)) === f.metadata_sha256 && !digests.has(f.metadata_sha256));
    digests.add(f.metadata_sha256);
  }
  check(roles.size === facts.size * 2);
  const trips = index(t.trip_metadata_snapshots_v1, 'trip_id'),
    files = index(t.trip_cover_files_v1, 'file_id'),
    people = index(t.people, 'id'),
    privateRefs = index(t.trip_cover_refs, 'trip_id'),
    refs = index(section.trip_external_cover_refs_v1, 'trip_id'),
    needed = new Set<string>();
  function selection(kind: unknown, url: unknown, fact: unknown, file: unknown, trip: string): Row {
    if (kind === 'none' || kind === 'clear') {
      check(url === null && fact === null && file === null);
      return { kind: 'none' };
    }
    if (kind === 'external') {
      check(url === null && file === null && typeof fact === 'string');
      const f = facts.get(fact);
      check(f);
      needed.add(fact);
      return {
        kind: 'external',
        fact_id: fact,
        fact_sha256: f.metadata_sha256,
        provider: f.provider,
        photo_id: f.provider_photo_id,
        url: roles.get(fact + ':regular'),
        thumb_url: roles.get(fact + ':thumb'),
        author: { name: f.author_name, username: f.author_username },
      };
    }
    check(fact === null);
    if (kind === 'remote') {
      check(typeof url === 'string' && file === null);
      return { kind: 'remote', url };
    }
    check((kind === 'private' || kind === 'upload') && url === null && typeof file === 'string');
    const f = files.get(file);
    check(f && f.trip_id === trip);
    return { kind: 'private', file_id: file, sha256: f.sha256, mime_type: f.mime_type, byte_size: f.size_bytes };
  }
  for (const r of refs.values()) {
    check(trips.has(r.trip_id) && !privateRefs.has(r.trip_id));
    selection('external', null, r.fact_id, null, r.trip_id);
    check(trips.get(r.trip_id)?.cover_url === roles.get(r.fact_id + ':regular'));
  }
  const creation = [23, 24].includes(d.schema_version) ? await validateNewTripExportLayer(d) : undefined;
  for (const fact of creation?.neededFacts ?? []) needed.add(fact);
  const tracking = d.schema_version === 24 ? validatePhotoTrackingExportLayer(d) : undefined;
  for (const fact of tracking?.neededFacts ?? []) needed.add(fact);
  const originals = section.trip_cover_operations_v2,
    peers = section.trip_cover_operation_references_v2;
  index([...originals, ...peers], 'history_ref');
  const effects: Array<{ trip_id: string; resulting_revision: string; state: Row }> = [];
  for (const r of [...originals, ...peers]) {
    const ownRecord = Object.prototype.hasOwnProperty.call(r, 'actor_user_id'),
      person = people.get(r.actor_person_id),
      trip = trips.get(r.trip_id);
    check(
      r.family_id === d.family_id &&
        person &&
        person.family_id === d.family_id &&
        trip &&
        trip.family_id === d.family_id
    );
    let desired: Row | undefined;
    if (ownRecord) {
      check(r.actor_user_id === d.requester_user_id && r.actor_person_id === d.requester_person_id);
      check(BigInt(r.expected_revision) <= BigInt(trip.revision));
      check((await externalCoverHistoryRef(r.actor_user_id, r.operation_id)) === r.history_ref);
      const kind = r.requested_kind;
      desired = { kind };
      check((kind === 'remote') === (r.requested_url !== null));
      check((kind === 'external') === (r.requested_fact_id !== null));
      check(
        (kind === 'upload') === (r.requested_sha256 !== null) &&
          (kind === 'upload') === (r.requested_mime_type !== null) &&
          (kind === 'upload') === (r.requested_byte_size !== null)
      );
      if (kind === 'external') {
        const f = facts.get(r.requested_fact_id);
        check(f);
        needed.add(f.id);
        Object.assign(desired, { fact_id: f.id, fact_sha256: f.metadata_sha256 });
      }
      if (kind === 'remote') desired.url = r.requested_url;
      if (kind === 'upload')
        Object.assign(desired, {
          sha256: r.requested_sha256,
          mime_type: r.requested_mime_type,
          byte_size: r.requested_byte_size,
        });
      check(
        (await externalCoverValueDigest({
          format: 'family.trip-cover-command.v2',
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
          cover_sha256: r.cover_sha256,
          desired,
        })) === r.command_sha256
      );
    }
    if (r.status === 'cancelled') {
      check(r.changed === null && r.resulting_revision === null);
      if (ownRecord)
        check(
          r.cancelled_by_session_id !== null &&
            [r.previous_kind, r.previous_url, r.previous_fact_id, r.previous_file_id, r.result_file_id].every(
              (v) => v === null
            )
        );
      continue;
    }
    check(
      typeof r.changed === 'boolean' &&
        r.resulting_revision !== null &&
        BigInt(r.resulting_revision) <= BigInt(trip.revision)
    );
    const before = selection(r.previous_kind, r.previous_url, r.previous_fact_id, r.previous_file_id, r.trip_id),
      after = selection(
        ownRecord ? r.requested_kind : r.selection_kind,
        ownRecord ? r.requested_url : r.remote_url,
        ownRecord ? r.requested_fact_id : r.fact_id,
        ownRecord ? r.result_file_id : r.file_id,
        r.trip_id
      );
    check(r.changed !== same(before, after));
    if (ownRecord) {
      check(r.cancelled_by_session_id === null && (await externalCoverValueDigest(before)) === r.cover_sha256);
      check(BigInt(r.resulting_revision) === BigInt(r.expected_revision) + (r.changed ? 1n : 0n));
      if (r.requested_kind === 'upload') {
        check(
          after.sha256 === r.requested_sha256 &&
            after.mime_type === r.requested_mime_type &&
            after.byte_size === r.requested_byte_size
        );
      }
    }
    effects.push({ trip_id: r.trip_id, resulting_revision: r.resulting_revision, state: after });
  }
  effects.push(...(creation?.effects ?? []));
  check(same([...needed].sort(), [...facts.keys()].sort()));
  // Combine v1 and v2 effects before checking current selection. Revisions can
  // tie within one SQL transaction; require a possible terminal effect rather
  // than guessing an ordering from timestamps.
  for (const r of [...t.trip_cover_operations_v1, ...t.trip_cover_operation_references_v1]) {
    if (r.status !== 'committed') continue;
    const ownRecord = Object.prototype.hasOwnProperty.call(r, 'actor_user_id');
    effects.push({
      trip_id: r.trip_id,
      resulting_revision: r.resulting_revision,
      state: selection(
        ownRecord ? r.requested_kind : r.selection_kind,
        ownRecord ? r.requested_url : r.remote_url,
        null,
        ownRecord ? r.result_file_id : r.file_id,
        r.trip_id
      ),
    });
  }
  for (const [trip, s] of trips) {
    const commits = effects.filter((r) => r.trip_id === trip);
    if (!commits.length) continue;
    const maximum = commits.reduce((n, r) => (BigInt(r.resulting_revision) > n ? BigInt(r.resulting_revision) : n), 0n);
    const pr = privateRefs.get(trip),
      er = refs.get(trip),
      current = pr
        ? selection('private', null, null, pr.file_id, trip)
        : er
          ? selection('external', null, er.fact_id, null, trip)
          : s.cover_url === null
            ? { kind: 'none' }
            : { kind: 'remote', url: s.cover_url };
    check(commits.some((r) => BigInt(r.resulting_revision) === maximum && same(r.state, current)));
  }
  return {
    format: 'family.external-cover-export-evidence.v1' as const,
    mode: 'preserve_only' as const,
    replayAllowed: false as const,
    coverActivationAllowed: false as const,
    externalFetchAllowed: false as const,
    tables: section,
    ...(creation ? { newTripEvidence: creation } : {}),
    ...(tracking ? { trackingEvidence: tracking.evidence } : {}),
  };
}
