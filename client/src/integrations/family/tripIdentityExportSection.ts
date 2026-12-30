import { expenseId, expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { parseGuestCopyAck, parseGuestCopyCommand } from './guestCopyContract';
import {
  TRIP_IDENTITY_EXPORT_POLICY,
  TRIP_IDENTITY_EXPORT_TABLES,
  tripIdentityExportSchemas,
} from './tripIdentityExportSchema';
type Row = Record<string, unknown>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid preserve-only Trip identity export section');
}
function object(raw: unknown): Row {
  check(raw && typeof raw === 'object' && !Array.isArray(raw));
  return raw as Row;
}
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
function index(rows: Row[], key: (r: Row) => string) {
  const result = new Map<string, Row>();
  for (const r of rows) {
    const k = key(r);
    check(!result.has(k));
    result.set(k, r);
  }
  return result;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const key = (...parts: unknown[]) => parts.map(expenseId).join(':');
function groups(values: Row[], field: string) {
  const result = new Map<string, Row[]>();
  for (const value of values) {
    const id = expenseId(value[field]),
      list = result.get(id) ?? [];
    list.push(value);
    result.set(id, list);
  }
  return result;
}

/** Validate only the version19 identity extension. This is not a whole-export reader,
 * file-delivery authorization, financial validator, restore instruction or command admission. */
function readEnvelope(raw: unknown) {
  check(new TextEncoder().encode(JSON.stringify(raw)).length <= 8388608);
  const d = object(raw),
    tables = object(d.tables),
    counts = object(d.row_counts);
  check(d.schema_version === 19 && d.financial_format === 'family.financial-export.v16');
  check(same(d.trip_identity_restore_policy, TRIP_IDENTITY_EXPORT_POLICY));
  check(same(Object.keys(tables).sort(), Object.keys(counts).sort()));
  const rows = (name: string): Row[] => {
    const values = tables[name];
    check(Array.isArray(values) && counts[name] === values.length);
    return values.map(object);
  };
  for (const name of Object.keys(tables)) rows(name);
  const section: Record<string, Row[]> = {};
  for (const name of TRIP_IDENTITY_EXPORT_TABLES)
    section[name] = rows(name).map((r) => tripIdentityExportSchemas[name].parse(r));
  const family = expenseId(d.family_id),
    user = expenseId(d.requester_user_id),
    requester = expenseId(d.requester_person_id);
  const people = index(rows('people'), (r) => expenseId(r.id));
  const person = (id: unknown) => {
    const p = people.get(expenseId(id));
    check(p && p.family_id === family);
    return p;
  };
  check(person(requester).user_id === user);
  for (const values of Object.values(section))
    for (const row of values) if ('family_id' in row) check(row.family_id === family);
  return { section, rows, family, user, requester, person };
}
type Envelope = ReturnType<typeof readEnvelope>;
function referenceGraph(c: Envelope) {
  const { section, rows, family, person } = c;
  const trips = index(section.trip_identity_trip_references_v1, (r) => expenseId(r.id));
  const trip = (id: unknown) => {
    const t = trips.get(expenseId(id));
    check(t);
    return t;
  };
  for (const row of trips.values()) {
    if (row.created_by_person_id !== null) person(row.created_by_person_id);
    if (row.deleted_at === null) check(row.deleted_by_person_id === null);
    else person(row.deleted_by_person_id);
  }
  for (const row of rows('trips')) {
    const ref = trip(row.id);
    check(ref.deleted_at === null && row.family_id === family && row.created_by_person_id === ref.created_by_person_id);
  }
  const rosters = index(section.trip_identity_roster_references_v1, (r) => expenseId(r.id));
  const rosterPeople = index([...rosters.values()], (r) => key(r.trip_id, r.person_id));
  const roster = (id: unknown, tripId: unknown, personId: unknown) => {
    const row = rosters.get(expenseId(id));
    check(row && row.trip_id === tripId && row.person_id === personId);
    return row;
  };
  for (const row of rosters.values()) {
    trip(row.trip_id);
    person(row.person_id);
  }
  for (const row of rows('trip_travelers')) roster(row.id, row.trip_id, row.person_id);
  const bookings = index(section.trip_identity_booking_references_v1, (r) => expenseId(r.id));
  const booking = (id: unknown, tripId: unknown) => {
    const row = bookings.get(expenseId(id));
    check(row && row.trip_id === tripId);
    return row;
  };
  for (const row of bookings.values()) trip(row.trip_id);
  for (const row of rows('trip_reservations')) booking(row.id, row.trip_id);
  const guests = index(section.trip_guests, (r) => expenseId(r.person_id));
  for (const row of guests.values()) {
    trip(row.trip_id);
    check(person(row.person_id).user_id === null);
    check(rosterPeople.has(key(row.trip_id, row.person_id)));
  }
  index(section.trip_owners, (r) => expenseId(r.trip_id));
  for (const row of section.trip_owners) {
    trip(row.trip_id);
    person(row.owner_person_id);
    check(!guests.has(expenseId(row.owner_person_id)));
  }
  index(section.trip_participation_states, (r) => key(r.trip_id, r.person_id));
  for (const row of section.trip_participation_states) {
    trip(row.trip_id);
    person(row.person_id);
    check(rosterPeople.has(key(row.trip_id, row.person_id)));
  }
  return { trip, roster, booking, guests };
}
type Context = Envelope & ReturnType<typeof referenceGraph>;
function managementGraph(c: Context) {
  const { section, user, requester, person, trip, roster, guests } = c;
  const management = new Map<string, Map<string, Row>>();
  for (const kind of ['membership', 'guest', 'owner']) {
    const own = section['trip_' + kind + '_operations_v1'],
      peer = section['trip_' + kind + '_operation_references_v1'];
    const map = index([...own, ...peer], (r) => String(r.history_ref));
    management.set(kind, map);
    index([...own, ...peer], (r) => key(r.actor_person_id, r.operation_id));
    for (const row of own) {
      check(row.actor_user_id === user && row.actor_person_id === requester);
      check(row.status === 'cancelled' ? row.cancelled_by_session_id !== null : row.cancelled_by_session_id === null);
      if (row.status === 'committed')
        check(
          BigInt(String(row.resulting_revision)) === BigInt(String(row.expected_revision)) + (row.changed ? 1n : 0n)
        );
    }
    for (const row of peer) check(row.actor_person_id !== requester);
    for (const row of map.values()) {
      person(row.actor_person_id);
      const current = trip(row.trip_id);
      if (row.status === 'cancelled') {
        check(row.changed === null && row.resulting_revision === null);
        if (kind === 'guest' && 'actor_user_id' in row)
          check(row.previous_name === null && row.result_guest_person_id === null && row.result_roster_id === null);
        continue;
      }
      check(
        typeof row.changed === 'boolean' &&
          typeof row.resulting_revision === 'string' &&
          BigInt(row.resulting_revision) <= BigInt(String(current.revision))
      );
      if (kind === 'membership') {
        person(row.subject_person_id);
        roster(row.roster_id, row.trip_id, row.subject_person_id);
      }
      if (kind === 'guest') {
        check(row.action === 'create' || row.action === 'rename');
        const id = expenseId(row.result_guest_person_id);
        check(guests.get(id)?.trip_id === row.trip_id);
        roster(row.result_roster_id, row.trip_id, id);
        if (row.action === 'create')
          check(row.observed_guest_person_id === null && row.previous_name === null && row.changed === true);
        else
          check(
            row.observed_guest_person_id === id &&
              typeof row.previous_name === 'string' &&
              row.changed === (row.requested_name !== row.previous_name)
          );
      }
      if (kind === 'owner') {
        person(row.target_person_id);
        check(!guests.has(expenseId(row.target_person_id)));
        if (row.previous_owner_person_id !== null) person(row.previous_owner_person_id);
        check(
          row.previous_owner_person_id === null
            ? row.previous_owner_source === 'unassigned'
            : ['explicit', 'creator_default'].includes(String(row.previous_owner_source))
        );
        check(
          row.changed ===
            (row.target_person_id !== row.previous_owner_person_id || row.previous_owner_source !== 'explicit')
        );
      }
    }
  }
  return management;
}
function copyGraph(c: Context & { management: ReturnType<typeof managementGraph> }) {
  const { section, rows, family, user, requester, person, trip, roster, booking, guests, management } = c;
  const batches = index(section.trip_copy_identity_batches_v3, (r) => expenseId(r.copy_id));
  index([...batches.values()], (r) => expenseId(r.destination_trip_id));
  const effects = index(rows('removal_copy_effects_v2'), (r) => expenseId(r.id));
  const ownCopies = index(rows('removal_copy_operations_v2'), (r) => expenseId(r.id));
  const booksByCopy = groups(section.trip_copy_booking_mappings_v3, 'copy_id'),
    allocationsByCopy = groups(section.trip_copy_booking_people_v3, 'copy_id');
  const mapsByCopy = new Map<string, Row[]>();
  const getBatch = (id: unknown) => {
    const b = batches.get(expenseId(id));
    check(b);
    return b;
  };
  for (const b of batches.values()) {
    trip(b.source_trip_id);
    trip(b.destination_trip_id);
    check(b.source_trip_id !== b.destination_trip_id);
    const e = effects.get(expenseId(b.copy_id));
    check(e && e.source_trip_id === b.source_trip_id && e.destination_trip_id === b.destination_trip_id);
    const ack = object(e.acknowledgement),
      receipt = object(ack.receipt),
      ids = object(receipt.identities),
      business = object(e.source_business),
      observation = object(business.observation);
    check(
      ack.format === 'family.trip-planning-copy-ack.v3' &&
        receipt.copy_format === 'family.trip-planning-copy.v3' &&
        ids.format === 'family.trip-copy-identities.v3'
    );
    check(ids.source_people_sha256 === b.source_people_sha256 && observation.people_sha256 === b.source_people_sha256);
    person(e.actor_person_id);
    check(receipt.trip_id === b.destination_trip_id && receipt.proposed_by_person_id === e.actor_person_id);
    check(e.requester_owned === true ? e.actor_person_id === requester : e.actor_person_id !== requester);
    check(
      ack.operation_id === e.operation_id &&
        ack.source_trip_id === b.source_trip_id &&
        ack.destination_trip_id === b.destination_trip_id
    );
    const own = ownCopies.get(expenseId(b.copy_id));
    if (e.requester_owned === true) {
      check(own && own.actor_user_id === user && own.actor_person_id === requester);
      check(
        own.family_id === family &&
          own.source_trip_id === b.source_trip_id &&
          own.operation_id === e.operation_id &&
          own.request_sha256 === e.command_sha256 &&
          own.recorded_at === e.recorded_at
      );
      const command = parseGuestCopyCommand(own.command);
      check(
        command.scope.user_id === user &&
          command.scope.person_id === requester &&
          command.scope.family_id === family &&
          command.scope.session_id === own.original_session_id &&
          command.operation_id === e.operation_id &&
          command.source_trip_id === b.source_trip_id
      );
      parseGuestCopyAck(ack, command);
    } else check(e.requester_owned === false && !own);
    mapsByCopy.set(expenseId(b.copy_id), []);
  }
  for (const e of effects.values())
    if (object(e.acknowledgement).format === 'family.trip-planning-copy-ack.v3') getBatch(e.id);
  const personMaps = index(section.trip_copy_person_mappings_v3, (r) => key(r.copy_id, r.source_person_id));
  for (const row of section.trip_copy_person_mappings_v3) {
    const b = getBatch(row.copy_id);
    person(row.source_person_id);
    person(row.destination_person_id);
    roster(row.source_roster_id, b.source_trip_id, row.source_person_id);
    roster(row.destination_roster_id, b.destination_trip_id, row.destination_person_id);
    check(row.source_roster_id !== row.destination_roster_id);
    if (row.identity_kind === 'trip_guest')
      check(
        guests.get(expenseId(row.source_person_id))?.trip_id === b.source_trip_id &&
          guests.get(expenseId(row.destination_person_id))?.trip_id === b.destination_trip_id &&
          row.source_person_id !== row.destination_person_id
      );
    else check(!guests.has(expenseId(row.source_person_id)) && row.source_person_id === row.destination_person_id);
    if (row.source_explicit_participation === false) check(row.source_active === false);
    const found = mapsByCopy.get(expenseId(row.copy_id));
    check(found);
    found.push(row);
  }
  const bookMaps = index(section.trip_copy_booking_mappings_v3, (r) => key(r.copy_id, r.source_reservation_id));
  for (const row of bookMaps.values()) {
    const b = getBatch(row.copy_id);
    booking(row.source_reservation_id, b.source_trip_id);
    booking(row.destination_reservation_id, b.destination_trip_id);
    check(row.source_reservation_id !== row.destination_reservation_id);
  }
  index([...bookMaps.values()], (r) => key(r.copy_id, r.destination_reservation_id));
  index(section.trip_copy_booking_people_v3, (r) => key(r.copy_id, r.source_reservation_id, r.source_person_id));
  for (const row of section.trip_copy_booking_people_v3) {
    getBatch(row.copy_id);
    const bookingMap = bookMaps.get(key(row.copy_id, row.source_reservation_id));
    check(bookingMap?.destination_reservation_id === row.destination_reservation_id);
    check(personMaps.get(key(row.copy_id, row.source_person_id))?.destination_person_id === row.destination_person_id);
  }
  for (const [id, maps] of mapsByCopy) {
    check(maps.length > 0);
    index(maps, (r) => expenseId(r.destination_person_id));
    index(maps, (r) => expenseId(r.destination_roster_id));
    const sourcePeople = new Set(maps.map((r) => r.source_person_id)),
      sourceRosters = new Set(maps.map((r) => r.source_roster_id));
    for (const row of maps) {
      check(!sourceRosters.has(row.destination_roster_id));
      if (row.identity_kind === 'trip_guest') check(!sourcePeople.has(row.destination_person_id));
    }
    const e = effects.get(id);
    check(e);
    const receipt = object(object(e.acknowledgement).receipt),
      ids = object(receipt.identities);
    const sorted = (values: unknown) => {
      check(Array.isArray(values));
      return [...values].sort((a, b) => expenseIdentity(a).localeCompare(expenseIdentity(b)));
    };
    const persons = maps.map((m) => ({
      source_person_id: m.source_person_id,
      destination_person_id: m.destination_person_id,
      source_roster_id: m.source_roster_id,
      destination_roster_id: m.destination_roster_id,
      identity_kind: m.identity_kind,
      is_active: m.source_active,
      explicit_participation: m.source_explicit_participation,
    }));
    const books = (booksByCopy.get(id) ?? []).map((r) => ({
      source_reservation_id: r.source_reservation_id,
      destination_reservation_id: r.destination_reservation_id,
    }));
    const allocations = (allocationsByCopy.get(id) ?? []).map((r) => ({
      source_reservation_id: r.source_reservation_id,
      destination_reservation_id: r.destination_reservation_id,
      source_person_id: r.source_person_id,
      destination_person_id: r.destination_person_id,
    }));
    check(
      same(sorted(persons), sorted(ids.person_mappings)) &&
        same(sorted(books), sorted(ids.booking_mappings)) &&
        same(sorted(allocations), sorted(ids.booking_people))
    );
  }
  for (const kind of ['membership', 'guest', 'owner']) {
    const history = section['trip_copy_' + kind + '_history_v3'];
    index(history, (r) => expenseId(r.copy_id) + ':' + String(r.source_history_ref));
    for (const row of history) {
      const b = getBatch(row.copy_id),
        source = management.get(kind)?.get(String(row.source_history_ref));
      check(source && source.trip_id === b.source_trip_id);
    }
  }
  return { effects };
}
function cancellationGraph(c: Context & ReturnType<typeof copyGraph>) {
  const { section, rows, user, requester, family, trip, person, effects } = c;
  const committed = new Set([...effects.values()].map((e) => key(e.actor_person_id, e.operation_id)));
  const cancellationIds = new Set<string>();
  const cancellations = index(rows('removal_copy_cancellations_v2'), (r) => key(r.actor_user_id, r.operation_id));
  index(section.trip_copy_cancellations_v3, (r) => key(r.actor_user_id, r.operation_id));
  index(section.trip_copy_cancellation_references_v3, (r) => key(r.actor_person_id, r.operation_id));
  for (const row of section.trip_copy_cancellations_v3) {
    check(row.actor_user_id === user);
    const r = cancellations.get(key(user, row.operation_id));
    check(r && r.actor_person_id === requester && r.family_id === family);
    trip(r.source_trip_id);
    check(!committed.has(key(requester, row.operation_id)));
    check(!cancellationIds.has(String(row.history_ref)));
    cancellationIds.add(String(row.history_ref));
  }
  for (const row of section.trip_copy_cancellation_references_v3) {
    person(row.actor_person_id);
    trip(row.source_trip_id);
    check(!committed.has(key(row.actor_person_id, row.operation_id)));
    check(row.actor_person_id !== requester && !cancellationIds.has(String(row.history_ref)));
    cancellationIds.add(String(row.history_ref));
  }
}
/** Checks the identity extension only. Full-file financial/history validation and authenticated delivery must be performed separately. */
export function parseTripIdentityExportSection(raw: unknown) {
  const envelope = readEnvelope(raw),
    context = { ...envelope, ...referenceGraph(envelope) },
    management = managementGraph(context),
    copies = copyGraph({ ...context, management });
  cancellationGraph({ ...context, ...copies });
  const { section, family, user, requester } = envelope;
  return freeze({
    format: 'family.trip-identity-export-evidence.v1' as const,
    schemaVersion: 19 as const,
    mode: 'preserve_only' as const,
    replayAllowed: false as const,
    familyId: family,
    requesterUserId: user,
    requesterPersonId: requester,
    tables: structuredClone(section),
  });
}
