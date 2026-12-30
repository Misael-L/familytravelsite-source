import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { z } from 'zod';
import { metadataExportValueDigest as digest } from './tripMetadataExportDigest';
import {
  metadataExportHash as hash,
  metadataExportId as id,
  metadataExportStamp as stamp,
} from './tripMetadataExportSchema';
type Row = Record<string, any>;
export const NEW_TRIP_EXPORT_TABLES = [
  'new_trip_operations_v1',
  'new_trip_covers_v1',
  'new_trip_countries_v1',
  'new_trip_places_v1',
  'new_trip_travelers_v1',
  'new_trip_cover_resolutions_v1',
  'new_trip_operation_references_v1',
  'new_trip_cover_resolution_references_v1',
  'new_trip_country_references_v1',
  'new_trip_place_references_v1',
  'new_trip_currency_references_v1',
] as const;
export const NEW_TRIP_EXPORT_POLICY = Object.freeze({
  format: 'family.new-trip-export-policy.v1',
  mode: 'preserve_only',
  command_history: 'requester_owned',
  other_history: 'redacted_family_references',
  pending_images: 'manifest_only',
  session_identity: 'historical_observation',
  restore: 'no_replay_or_creation_or_upload',
  replay_allowed: false,
  creation_allowed: false,
  upload_allowed: false,
});
const revision = z
  .string()
  .regex(/^[1-9][0-9]{0,15}$/)
  .refine((v) => BigInt(v) <= 9007199254740991n);
const text = z.string().refine((v) => !v.includes('\0') && new TextDecoder().decode(new TextEncoder().encode(v)) === v);
const bytes = (v: string) => new TextEncoder().encode(v).length;
const day = text.refine(
  (v) =>
    /^\d{4}-\d\d-\d\d$/.test(v) &&
    v.slice(0, 4) !== '0000' &&
    Number.isFinite(Date.parse(v + 'T00:00:00Z')) &&
    new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v
);
const mime = z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);
const base = {
  history_ref: hash,
  operation_id: id,
  family_id: id,
  actor_person_id: id,
  status: z.enum(['committed', 'cancelled']),
  trip_id: id.nullable(),
  proposal_id: id.nullable(),
  resulting_revision: revision.nullable(),
  recorded_at: stamp,
};
const resolution = {
  history_ref: hash,
  status: z.enum(['applied', 'cancelled']),
  file_id: id.nullable(),
  resulting_revision: revision.nullable(),
  recorded_at: stamp,
};
const schemas = {
  new_trip_operations_v1: z
    .object({
      ...base,
      actor_user_id: id,
      original_session_id: id,
      name: text.refine((v) => bytes(v) >= 1 && bytes(v) <= 2000 && v === v.replace(/^ +| +$/g, '')),
      notes: text.refine((v) => bytes(v) <= 100000).nullable(),
      start_date: day.nullable(),
      end_date: day.nullable(),
      day_count: z.number().int().min(1).max(3660),
      primary_country_id: id,
      occasion: z.enum(['trip', 'vacation', 'weekend', 'other']),
      reminder_days: z.number().int().min(0).max(30),
      currency_code: z.string().regex(/^[A-Z]{3}$/),
      command_sha256: hash,
      cancelled_by_session_id: id.nullable(),
    })
    .strict(),
  new_trip_covers_v1: z
    .object({
      history_ref: hash,
      kind: z.enum(['none', 'external', 'upload']),
      fact_id: id.nullable(),
      content_sha256: hash.nullable(),
      mime_type: mime.nullable(),
      byte_size: z.number().int().min(1).max(8388608).nullable(),
    })
    .strict(),
  new_trip_countries_v1: z.object({ history_ref: hash, country_id: id }).strict(),
  new_trip_places_v1: z.object({ history_ref: hash, place_id: id }).strict(),
  new_trip_travelers_v1: z.object({ history_ref: hash, person_id: id, family_id: id }).strict(),
  new_trip_cover_resolutions_v1: z.object({ ...resolution, decided_by_session_id: id }).strict(),
  new_trip_operation_references_v1: z.union([
    z.object({ ...base, status: z.literal('cancelled') }).strict(),
    z
      .object({
        ...base,
        status: z.literal('committed'),
        creation_kind: z.enum(['none', 'external', 'upload']),
        creation_fact_id: id.nullable(),
      })
      .strict(),
  ]),
  new_trip_cover_resolution_references_v1: z.object(resolution).strict(),
  new_trip_country_references_v1: z.object({ id, name: text, iso2: text.nullable(), iso3: text.nullable() }).strict(),
  new_trip_place_references_v1: z.object({ id, country_id: id, name: text }).strict(),
  new_trip_currency_references_v1: z.object({ code: z.string().regex(/^[A-Z]{3}$/), name: text }).strict(),
};
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only New Trip export');
}
function index(rows: Row[], key: string) {
  const map = new Map<string, Row>();
  for (const r of rows) {
    check(!map.has(r[key]));
    map.set(r[key], r);
  }
  return map;
}
export const newTripExportHistoryRef = (user: string, operation: string) =>
  digest(['family.new-trip-history.v1', id.parse(user), id.parse(operation)]);
/** Validates normalized history and returns additional provider/cover effects
 * for the enclosing complete graph. Historical commands are never executable. */
export async function validateNewTripExportLayer(d: Row) {
  check(
    [23, 24].includes(d.schema_version) &&
      d.financial_format ===
        (d.schema_version === 24 ? 'family.financial-export.v21' : 'family.financial-export.v20') &&
      same(d.new_trip_restore_policy, NEW_TRIP_EXPORT_POLICY)
  );
  const t = d.tables,
    section: Record<string, Row[]> = {};
  for (const key of NEW_TRIP_EXPORT_TABLES) {
    check(Array.isArray(t[key]));
    section[key] = t[key].map((r: unknown) => schemas[key].parse(r));
  }
  const own = index(section.new_trip_operations_v1, 'history_ref'),
    peers = index(section.new_trip_operation_references_v1, 'history_ref');
  index([...own.values(), ...peers.values()], 'history_ref');
  const covers = index(section.new_trip_covers_v1, 'history_ref'),
    resolutions = index(section.new_trip_cover_resolutions_v1, 'history_ref'),
    peerResolutions = index(section.new_trip_cover_resolution_references_v1, 'history_ref');
  check(same([...own.keys()].sort(), [...covers.keys()].sort()));
  const proposals = index(t.proposals, 'id');
  const countries = index(section.new_trip_country_references_v1, 'id'),
    places = index(section.new_trip_place_references_v1, 'id'),
    currencies = index(section.new_trip_currency_references_v1, 'code'),
    people = index(t.people, 'id'),
    trips = index(t.trip_metadata_snapshots_v1, 'trip_id'),
    files = index(t.trip_cover_files_v1, 'file_id'),
    facts = index(t.external_photo_facts_v1, 'id'),
    renditions = new Map<string, string>();
  for (const r of t.external_photo_renditions_v1) renditions.set(r.fact_id + ':' + r.role, r.url);
  const neededCountries = new Set<string>(),
    neededPlaces = new Set<string>(),
    neededCurrencies = new Set<string>(),
    neededFacts = new Set<string>();
  const effects: Array<{ trip_id: string; resulting_revision: string; state: Row }> = [],
    originals: Array<{ historyRef: string; command: Row; acknowledgement: Row; coverAcknowledgement: Row | null }> = [];
  function person(pid: string) {
    const r = people.get(pid);
    check(r && r.family_id === d.family_id);
    return r;
  }
  function groups(name: string, key: string) {
    const m = new Map<string, string[]>(),
      seen = new Set<string>();
    for (const r of section[name]) {
      check(own.has(r.history_ref));
      const k = r.history_ref + ':' + r[key];
      check(!seen.has(k));
      seen.add(k);
      if (name === 'new_trip_travelers_v1') check(r.family_id === d.family_id);
      const a = m.get(r.history_ref) ?? [];
      a.push(r[key]);
      m.set(r.history_ref, a);
    }
    for (const a of m.values()) a.sort();
    return m;
  }
  const countryGroups = groups('new_trip_countries_v1', 'country_id'),
    placeGroups = groups('new_trip_places_v1', 'place_id'),
    travelerGroups = groups('new_trip_travelers_v1', 'person_id');
  const external = (fid: string) => {
    const f = facts.get(fid);
    check(f);
    neededFacts.add(fid);
    return {
      kind: 'external',
      fact_id: fid,
      fact_sha256: f.metadata_sha256,
      provider: f.provider,
      photo_id: f.provider_photo_id,
      url: renditions.get(fid + ':regular'),
      thumb_url: renditions.get(fid + ':thumb'),
      author: { name: f.author_name, username: f.author_username },
    };
  };
  for (const r of [...own.values(), ...peers.values()]) {
    check(r.family_id === d.family_id);
    person(r.actor_person_id);
    if (r.status === 'cancelled') check(r.trip_id === null && r.proposal_id === null && r.resulting_revision === null);
    else {
      const trip = trips.get(r.trip_id),
        proposal = proposals.get(r.proposal_id);
      check(
        trip &&
          trip.family_id === d.family_id &&
          proposal &&
          proposal.family_id === d.family_id &&
          proposal.target_trip_id === r.trip_id &&
          proposal.proposed_by_person_id === r.actor_person_id &&
          proposal.proposal_type === 'trip' &&
          r.resulting_revision !== null &&
          BigInt(r.resulting_revision) <= BigInt(trip.revision)
      );
    }
  }
  for (const r of own.values()) {
    check(
      r.actor_user_id === d.requester_user_id &&
        r.actor_person_id === d.requester_person_id &&
        person(r.actor_person_id).user_id === r.actor_user_id
    );
    check((await newTripExportHistoryRef(r.actor_user_id, r.operation_id)) === r.history_ref);
    const cs = countryGroups.get(r.history_ref) ?? [],
      ps = placeGroups.get(r.history_ref) ?? [],
      ts = travelerGroups.get(r.history_ref) ?? [];
    check(
      cs.length >= 1 &&
        cs.length <= 250 &&
        ps.length <= 2000 &&
        ts.length >= 1 &&
        ts.length <= 1000 &&
        cs.includes(r.primary_country_id) &&
        ts.includes(r.actor_person_id)
    );
    for (const cid of cs) {
      check(countries.has(cid));
      neededCountries.add(cid);
    }
    for (const pid of ps) {
      const p = places.get(pid);
      check(p && cs.includes(p.country_id));
      neededPlaces.add(pid);
    }
    for (const pid of ts) person(pid);
    check(currencies.has(r.currency_code));
    neededCurrencies.add(r.currency_code);
    const c = covers.get(r.history_ref)!;
    let cover: Row = { kind: c.kind };
    check((c.kind === 'external') === (c.fact_id !== null));
    check(
      (c.kind === 'upload') === (c.content_sha256 !== null) &&
        (c.kind === 'upload') === (c.mime_type !== null) &&
        (c.kind === 'upload') === (c.byte_size !== null)
    );
    if (c.kind === 'external') {
      const f = facts.get(c.fact_id);
      check(f);
      neededFacts.add(f.id);
      cover = { kind: 'external', fact_id: f.id, fact_sha256: f.metadata_sha256 };
    }
    if (c.kind === 'upload')
      cover = { kind: 'upload', sha256: c.content_sha256, mime_type: c.mime_type, byte_size: c.byte_size };
    const shift = (v: string, n: number) => {
      const date = new Date(v + 'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() + n);
      const result = date.toISOString().slice(0, 10);
      day.parse(result);
      return result;
    };
    if (r.start_date !== null && r.end_date !== null) check(shift(r.start_date, r.day_count - 1) === r.end_date);
    const start = r.start_date ?? (r.end_date === null ? null : shift(r.end_date, 1 - r.day_count)),
      end = r.end_date ?? (r.start_date === null ? null : shift(r.start_date, r.day_count - 1));
    const fields = {
      name: r.name,
      notes: r.notes,
      start_date: r.start_date,
      end_date: r.end_date,
      day_count: r.day_count,
      country_ids: cs,
      place_ids: ps,
      traveler_person_ids: ts,
      primary_country_id: r.primary_country_id,
      occasion: r.occasion,
      reminder_days: r.reminder_days,
      currency_code: r.currency_code,
    };
    const command = {
      format: 'family.new-trip-command.v1',
      operation_id: r.operation_id,
      scope: {
        version: 1,
        layer: 'proposal',
        family_id: r.family_id,
        user_id: r.actor_user_id,
        person_id: r.actor_person_id,
        session_id: r.original_session_id,
      },
      fields,
      cover,
    };
    check(bytes(JSON.stringify(command)) <= 262144 && (await digest(command)) === r.command_sha256);
    check((r.status === 'cancelled') === (r.cancelled_by_session_id !== null));
    const acknowledgement = {
      format: 'family.new-trip-ack.v1',
      operation_id: r.operation_id,
      family_id: r.family_id,
      status: r.status,
      trip_id: r.trip_id,
      proposal_id: r.proposal_id,
      revision_after: r.resulting_revision === null ? null : Number(r.resulting_revision),
      original_session_id: r.original_session_id,
      calendar:
        r.status === 'committed'
          ? { start_date: start, end_date: end, day_count: r.day_count, currency_code: r.currency_code }
          : null,
      cover,
      read_current_required: true,
    };
    let coverAcknowledgement: Row | null = null;
    const resolution = resolutions.get(r.history_ref);
    if (resolution) {
      check(r.status === 'committed' && c.kind === 'upload');
      coverAcknowledgement = {
        format: 'family.new-trip-cover-ack.v1',
        operation_id: r.operation_id,
        trip_id: r.trip_id,
        status: resolution.status,
        file_id: resolution.file_id,
        revision_after: resolution.resulting_revision === null ? null : Number(resolution.resulting_revision),
        original_session_id: r.original_session_id,
        read_current_required: true,
      };
    }
    originals.push({ historyRef: r.history_ref, command, acknowledgement, coverAcknowledgement });
    if (r.status === 'committed')
      effects.push({
        trip_id: r.trip_id,
        resulting_revision: r.resulting_revision,
        state: c.kind === 'external' ? external(c.fact_id) : { kind: 'none' },
      });
  }
  for (const r of peers.values()) check(r.actor_person_id !== d.requester_person_id);
  for (const r of peers.values())
    if (r.status === 'committed') {
      check((r.creation_kind === 'external') === (r.creation_fact_id !== null));
      effects.push({
        trip_id: r.trip_id,
        resulting_revision: r.resulting_revision,
        state: r.creation_kind === 'external' ? external(r.creation_fact_id) : { kind: 'none' },
      });
    }
  const createdTrips = new Set<string>(),
    createdProposals = new Set<string>();
  for (const r of [...own.values(), ...peers.values()])
    if (r.status === 'committed') {
      check(!createdTrips.has(r.trip_id) && !createdProposals.has(r.proposal_id));
      createdTrips.add(r.trip_id);
      createdProposals.add(r.proposal_id);
    }
  for (const [map, parents] of [
    [resolutions, own],
    [peerResolutions, peers],
  ])
    for (const r of map.values()) {
      const p = parents.get(r.history_ref);
      check(
        p &&
          p.status === 'committed' &&
          (parents === own ? covers.get(r.history_ref)?.kind : p.creation_kind) === 'upload'
      );
      if (r.status === 'cancelled') check(r.file_id === null && r.resulting_revision === null);
      else {
        const file = files.get(r.file_id),
          trip = trips.get(p.trip_id);
        check(
          file &&
            file.trip_id === p.trip_id &&
            r.resulting_revision !== null &&
            BigInt(r.resulting_revision) > BigInt(p.resulting_revision) &&
            BigInt(r.resulting_revision) <= BigInt(trip!.revision)
        );
        if (parents === own) {
          const c = covers.get(r.history_ref)!;
          check(file.sha256 === c.content_sha256 && file.mime_type === c.mime_type && file.size_bytes === c.byte_size);
        }
        effects.push({
          trip_id: p.trip_id,
          resulting_revision: r.resulting_revision,
          state: {
            kind: 'private',
            file_id: r.file_id,
            sha256: file.sha256,
            mime_type: file.mime_type,
            byte_size: file.size_bytes,
          },
        });
      }
    }
  check(
    same([...countries.keys()].sort(), [...neededCountries].sort()) &&
      same([...places.keys()].sort(), [...neededPlaces].sort()) &&
      same([...currencies.keys()].sort(), [...neededCurrencies].sort())
  );
  return {
    format: 'family.new-trip-export-evidence.v1' as const,
    mode: 'preserve_only' as const,
    replayAllowed: false as const,
    creationAllowed: false as const,
    uploadAllowed: false as const,
    tables: section,
    originals,
    neededFacts: [...neededFacts],
    effects,
  };
}
