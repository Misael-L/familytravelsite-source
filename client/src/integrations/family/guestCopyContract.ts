import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseRemovalCopyAck,
  parseRemovalCopyCommand,
  type RemovalCopyCommand,
} from '@family/backend/lib/costs/removalCopy';
import { parseRemovalCopyCancellation } from '@family/backend/lib/costs/removalCopyCancellation';
import { parseRemovalCopyContext } from '@family/backend/lib/costs/removalCopyContext';
import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stamp = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v)))
  .nullable();
const kind = z.enum(['family_person', 'trip_guest']);
const rosterRow = z
  .object({
    roster_id: locationId,
    person_id: locationId,
    display_name: z.string().max(1048576),
    user_id: locationId.nullable(),
    archived_at: stamp,
    identity_kind: kind,
    destination_identity: z.enum(['shared_canonical_person', 'fresh_trip_guest']),
    is_active: z.boolean(),
    explicit_participation: z.boolean().nullable(),
    roster_sha256: digest,
  })
  .strict();
const bookingPerson = z.object({ reservation_id: locationId, person_id: locationId }).strict();
const peopleSchema = z
  .object({
    roster: z.array(rosterRow).max(10000),
    booking_travelers: z.array(bookingPerson).max(10000),
    ownership: z
      .object({
        creator_person_id: locationId.nullable(),
        explicit_owner_person_id: locationId.nullable(),
        effective_owner_person_id: locationId.nullable(),
      })
      .strict(),
    management_history: z
      .object({ membership_sha256: digest, guest_sha256: digest, ownership_sha256: digest })
      .strict(),
  })
  .strict();
const observation = z
  .object({
    trip_revision: z.number().int().positive().safe(),
    expense_collection_revision: z.string(),
    trip_sha256: digest,
    financial_sha256: digest,
    planning_sha256: digest,
    planning_rows_sha256: digest,
    currencies_sha256: digest,
    direct_history_sha256: digest,
    governance_history_sha256: digest,
    removal_history_sha256: digest,
    people_sha256: digest,
    source_sha256: digest,
  })
  .strict();
type Observation = z.infer<typeof observation>;
const policy = z
  .object({
    money: z.literal('fresh_unallocated'),
    fx: z.literal('historical_origin_only'),
    receipts: z.literal('excluded'),
    planning: z.literal('independent_destination_clock'),
    history: z.literal('source_lineage_without_replay'),
    removals: z.literal('immutable_source_lineage_without_replay'),
    trip_guests: z.literal('fresh_destination_person_and_roster'),
    family_people: z.literal('shared_canonical_person'),
    participation: z.literal('preserve_retained_state_without_reactivation'),
    booking_travelers: z.literal('map_to_destination_identity'),
    ownership: z.literal('new_proposal_author_without_source_permission_grant'),
    management_history: z.literal('source_lineage_without_replay'),
  })
  .strict();
const context = z
  .object({
    format: z.literal('family.trip-planning-copy-context.v3'),
    scope: bookingCreationScope,
    financial: z.unknown(),
    planning: z.array(z.unknown()).max(10000),
    observation,
    policy,
    people: peopleSchema,
    complete: z.literal(true),
    admission: z.object({ commands: z.literal(false), native_controls: z.literal(false) }).strict(),
  })
  .strict();
function fail(): never {
  throw new Error('Invalid original guest-aware Trip copy');
}
function check(v: unknown): asserts v {
  if (!v) fail();
}
function bounded(v: unknown) {
  check(new TextEncoder().encode(JSON.stringify(v)).length <= 8388608);
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
const unique = (v: readonly string[]) => check(new Set(v).size === v.length);
function fields(raw: unknown, names: string) {
  check(raw && typeof raw === 'object' && !Array.isArray(raw));
  const v = raw as Record<string, unknown>;
  check(Object.keys(v).sort().join(',') === names.split(' ').sort().join(','));
  return v;
}
/** Derived validation inputs only. They never become a request or replace a retained dialect/digest. */
function compatibleContext(c: z.infer<typeof context>) {
  const { people: _people, ...base } = c;
  const { people_sha256: _hash, ...observed } = base.observation as Observation;
  const {
    trip_guests: _g,
    family_people: _f,
    participation: _p,
    booking_travelers: _b,
    ownership: _o,
    management_history: _h,
    ...rules
  } = base.policy;
  return { ...base, format: 'family.trip-planning-copy-context.v2', observation: observed, policy: rules };
}
export function parseGuestCopyContext(raw: unknown) {
  bounded(raw);
  const c = context.parse(raw),
    old = parseRemovalCopyContext(compatibleContext(c)),
    p = c.people;
  unique(p.roster.map((r) => r.person_id));
  unique(p.roster.map((r) => r.roster_id));
  unique(p.booking_travelers.map((r) => r.reservation_id + ':' + r.person_id));
  const ids = new Set(p.roster.map((r) => r.person_id));
  for (const row of p.roster) {
    check(row.is_active === (row.explicit_participation ?? true));
    check(
      row.identity_kind === 'trip_guest'
        ? row.user_id === null && row.destination_identity === 'fresh_trip_guest'
        : row.destination_identity === 'shared_canonical_person'
    );
  }
  check(p.booking_travelers.every((row) => ids.has(row.person_id)));
  check(
    p.ownership.effective_owner_person_id === (p.ownership.explicit_owner_person_id ?? p.ownership.creator_person_id)
  );
  check(
    !p.roster.some(
      (row) =>
        row.identity_kind === 'trip_guest' &&
        [p.ownership.creator_person_id, p.ownership.explicit_owner_person_id].includes(row.person_id)
    )
  );
  return freeze({ ...c, financial: old.financial, planning: old.planning, observation: c.observation as Observation });
}
export type GuestCopyContext = ReturnType<typeof parseGuestCopyContext>;
const command = z
  .object({
    format: z.literal('family.trip-planning-copy-command.v3'),
    operation_id: locationId,
    source_trip_id: locationId,
    scope: bookingCreationScope,
    title: z.string(),
    context: z.unknown(),
  })
  .strict();
export function parseGuestCopyCommand(raw: unknown) {
  bounded(raw);
  const p = command.parse(raw),
    c = parseGuestCopyContext(p.context);
  parseRemovalCopyCommand({ ...p, format: 'family.trip-planning-copy-command.v2', context: compatibleContext(c) });
  return freeze({ ...p, context: c });
}
export type GuestCopyCommand = ReturnType<typeof parseGuestCopyCommand>;
const origin = z
  .string()
  .max(2048)
  .refine((v) => {
    try {
      const u = new URL(v);
      return ['http:', 'https:'].includes(u.protocol) && u.origin === v && !u.username && !u.password;
    } catch {
      return false;
    }
  });
export function parseGuestCopyOriginal(raw: unknown) {
  bounded(raw);
  const p = z
    .object({ format: z.literal('family.trip-planning-copy-original.v3'), source_url: origin, command: z.unknown() })
    .strict()
    .parse(raw);
  return freeze({ ...p, command: parseGuestCopyCommand(p.command) });
}
export type GuestCopyOriginal = ReturnType<typeof parseGuestCopyOriginal>;
export function parseGuestCopyWriteContext(raw: unknown) {
  bounded(raw);
  const w = z
    .object({
      format: z.literal('family.trip-guest-copy-write-context.v3'),
      context: z.unknown(),
      admission: z.object({ commands: z.boolean(), native_controls: z.literal(false) }).strict(),
    })
    .strict()
    .parse(raw);
  return freeze({ ...w, context: parseGuestCopyContext(w.context) });
}
export function prepareGuestCopyOriginal(i: {
  source_url: string;
  operation_id: string;
  title: string;
  write_context: unknown;
}) {
  const input = fields(i, 'source_url operation_id title write_context'),
    w = parseGuestCopyWriteContext(input.write_context);
  check(w.admission.commands); // A closed source can be inspected, never converted into execution admission.
  return parseGuestCopyOriginal({
    format: 'family.trip-planning-copy-original.v3',
    source_url: input.source_url,
    command: {
      format: 'family.trip-planning-copy-command.v3',
      operation_id: input.operation_id,
      source_trip_id: w.context.scope.trip_id,
      scope: w.context.scope,
      title: typeof input.title === 'string' ? input.title.trim() : input.title,
      context: w.context,
    },
  });
}
const identities = z
  .object({
    format: z.literal('family.trip-copy-identities.v3'),
    source_people_sha256: digest,
    person_mappings: z
      .array(
        z
          .object({
            source_person_id: locationId,
            destination_person_id: locationId,
            source_roster_id: locationId,
            destination_roster_id: locationId,
            identity_kind: kind,
            is_active: z.boolean(),
            explicit_participation: z.boolean().nullable(),
          })
          .strict()
      )
      .max(10000),
    booking_mappings: z
      .array(z.object({ source_reservation_id: locationId, destination_reservation_id: locationId }).strict())
      .max(10000),
    booking_people: z
      .array(
        z
          .object({
            source_reservation_id: locationId,
            source_person_id: locationId,
            destination_reservation_id: locationId,
            destination_person_id: locationId,
          })
          .strict()
      )
      .max(10000),
  })
  .strict();
/** Detached legacy validation view only; never use to submit or downgrade a V3 command. */
export function guestCopyLegacyValidationCommand(raw: unknown): RemovalCopyCommand {
  const p = parseGuestCopyCommand(raw);
  return parseRemovalCopyCommand({
    ...p,
    format: 'family.trip-planning-copy-command.v2',
    context: compatibleContext(p.context),
  });
}
export function parseGuestCopyAck(raw: unknown, original: GuestCopyCommand) {
  bounded(raw);
  const p = parseGuestCopyCommand(original),
    a = fields(
      raw,
      'format operation_id source_trip_id destination_trip_id source_sha256 receipt financial_origins planning_origins read_current_required'
    );
  check(a.format === 'family.trip-planning-copy-ack.v3');
  const r = fields(
    a.receipt,
    'trip_id occasion financial copy_format proposal_id reminder_days audience_branch_id proposed_by_person_id planning removals identities'
  );
  check(r.copy_format === 'family.trip-planning-copy.v3');
  const id = identities.parse(r.identities),
    { identities: _i, ...receipt } = r;
  const old = parseRemovalCopyAck(
    {
      ...a,
      format: 'family.trip-planning-copy-ack.v2',
      receipt: { ...receipt, copy_format: 'family.trip-planning-copy.v2' },
    },
    guestCopyLegacyValidationCommand(p)
  );
  check(id.source_people_sha256 === p.context.observation.people_sha256);
  const rows = p.context.people.roster,
    people = new Map(id.person_mappings.map((row) => [row.source_person_id, row]));
  check(people.size === rows.length && id.person_mappings.length === rows.length);
  unique(id.person_mappings.map((row) => row.destination_person_id));
  unique(id.person_mappings.map((row) => row.destination_roster_id));
  const sourcePeople = new Set([
      ...rows.map((row) => row.person_id),
      ...Object.values(p.context.people.ownership).filter((v): v is string => v !== null),
    ]),
    sourceRosters = new Set(rows.map((row) => row.roster_id));
  for (const row of rows) {
    const m = people.get(row.person_id);
    check(
      m &&
        m.source_roster_id === row.roster_id &&
        m.identity_kind === row.identity_kind &&
        m.is_active === row.is_active &&
        m.explicit_participation === row.explicit_participation &&
        !sourceRosters.has(m.destination_roster_id)
    );
    check(
      row.identity_kind === 'trip_guest'
        ? !sourcePeople.has(m.destination_person_id)
        : m.destination_person_id === row.person_id
    );
  }
  const bookings = new Map(
    id.booking_mappings.map((row) => [row.source_reservation_id, row.destination_reservation_id])
  );
  check(bookings.size === id.booking_mappings.length);
  unique([...bookings.values()]);
  check([...bookings.values()].every((v) => !bookings.has(v)));
  unique(id.booking_people.map((row) => row.source_reservation_id + ':' + row.source_person_id));
  const wanted = p.context.people.booking_travelers;
  check(id.booking_people.length === wanted.length);
  for (const row of wanted)
    check(
      id.booking_people.some(
        (m) =>
          m.source_reservation_id === row.reservation_id &&
          m.source_person_id === row.person_id &&
          m.destination_reservation_id === bookings.get(row.reservation_id) &&
          m.destination_person_id === people.get(row.person_id)?.destination_person_id
      )
    );
  return freeze({
    ...old,
    format: 'family.trip-planning-copy-ack.v3' as const,
    receipt: { ...old.receipt, copy_format: 'family.trip-planning-copy.v3' as const, identities: id },
  });
}
export type GuestCopyAck = ReturnType<typeof parseGuestCopyAck>;
export function parseGuestCopyOutcome(raw: unknown, original: GuestCopyOriginal) {
  bounded(raw);
  const p = parseGuestCopyOriginal(original),
    frame = z
      .object({
        format: z.literal('family.trip-planning-copy-outcome.v5'),
        operation_id: locationId,
        current_scope: bookingCreationScope,
        status: z.enum(['unknown', 'committed', 'cancelled']),
        acknowledgement: z.unknown(),
        cancellation: z.unknown(),
      })
      .strict()
      .parse(raw);
  check(
    frame.operation_id === p.command.operation_id &&
      same({ ...frame.current_scope, session_id: p.command.scope.session_id }, p.command.scope)
  );
  let ack: GuestCopyAck | null = null,
    cancellation: ReturnType<typeof parseRemovalCopyCancellation> | null = null;
  if (frame.status === 'committed') {
    check(frame.cancellation === null);
    ack = parseGuestCopyAck(frame.acknowledgement, p.command);
  } else if (frame.status === 'cancelled') {
    check(frame.acknowledgement === null);
    const c = fields(
      frame.cancellation,
      'format operation_id source_trip_id original_session_id command_sha256 cancelled_at read_current_required'
    );
    check(c.format === 'family.trip-planning-copy-cancelled.v3');
    cancellation = parseRemovalCopyCancellation({ ...c, format: 'family.trip-planning-copy-cancelled.v2' });
    check(
      cancellation.operation_id === p.command.operation_id &&
        cancellation.source_trip_id === p.command.source_trip_id &&
        cancellation.original_session_id === p.command.scope.session_id
    );
  } else check(frame.acknowledgement === null && frame.cancellation === null);
  return freeze({
    ...frame,
    acknowledgement: ack,
    cancellation: cancellation ? { ...cancellation, format: 'family.trip-planning-copy-cancelled.v3' as const } : null,
  });
}
export type GuestCopyOutcome = ReturnType<typeof parseGuestCopyOutcome>;
