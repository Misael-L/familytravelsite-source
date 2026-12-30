import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
const same = (a: TripPeopleScope, b: TripPeopleScope) =>
  Object.entries(bookingCreationScope.parse(a)).every(
    ([k, v]) => v === bookingCreationScope.parse(b)[k as keyof TripPeopleScope]
  );
export type TripPeopleKind = 'membership' | 'guest' | 'owner';
export type TripPeopleScope = z.infer<typeof bookingCreationScope>;
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const stamp = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v)))
  .nullable();
const name = z.string().refine(
  (v) =>
    [...v].length >= 1 &&
    [...v].length <= 50 &&
    !/^[ \t\n\r\f]|[ \t\n\r\f]$/.test(v) &&
    [...v].every((c) => {
      const n = c.codePointAt(0)!;
      return n > 31 && (n < 127 || n > 159);
    })
);
const base = { operation_id: locationId, scope: bookingCreationScope, expected_revision: revision };
const membership = z
  .object({
    ...base,
    format: z.literal('family.trip-membership-command.v1'),
    person_id: locationId,
    is_active: z.boolean(),
    subject_sha256: digest,
  })
  .strict();
const guest = z
  .object({
    ...base,
    format: z.literal('family.trip-guest-command.v1'),
    action: z.enum(['create', 'rename']),
    guest_person_id: locationId.nullable(),
    name,
    subject_sha256: digest.nullable(),
  })
  .strict()
  .refine((p) =>
    p.action === 'create'
      ? p.guest_person_id === null && p.subject_sha256 === null
      : p.guest_person_id !== null && p.subject_sha256 !== null
  );
const owner = z
  .object({
    ...base,
    format: z.literal('family.trip-owner-command.v1'),
    target_person_id: locationId,
    observation_sha256: digest,
  })
  .strict();
const command = z.union([membership, guest, owner]);
export type TripPeopleCommand = z.infer<typeof command>;
export const parseTripPeopleCommand = (raw: unknown): TripPeopleCommand => command.parse(raw);
export const tripPeopleKind = (p: TripPeopleCommand): TripPeopleKind =>
  p.format === 'family.trip-membership-command.v1'
    ? 'membership'
    : p.format === 'family.trip-guest-command.v1'
      ? 'guest'
      : 'owner';
export const parseTripPeopleScope = (raw: unknown) => bookingCreationScope.parse(raw);
function fail(): never {
  throw Error('The original Trip people command or response changed.');
}
const subject = z
  .object({
    person_id: locationId,
    display_name: z.string(),
    user_id: locationId.nullable(),
    archived_at: stamp,
    guest_trip_id: locationId.nullable(),
    roster_id: locationId.nullable(),
    is_active: z.boolean(),
  })
  .strict();
const ownership = z
  .object({
    person_id: locationId.nullable(),
    source: z.enum(['explicit', 'creator_default', 'unassigned']),
    creator_person_id: locationId.nullable(),
  })
  .strict();
const admission = z.object({ manage: z.boolean(), website_controls: z.literal(false) }).strict();
const contextBase = { scope: bookingCreationScope, expected_revision: revision };
const context = z.union([
  z
    .object({
      ...contextBase,
      format: z.literal('family.trip-membership-context.v1'),
      subject,
      subject_sha256: digest,
      admission,
    })
    .strict(),
  z
    .object({
      ...contextBase,
      format: z.literal('family.trip-guest-context.v1'),
      subject: subject.nullable(),
      subject_sha256: digest.nullable(),
      admission,
    })
    .strict(),
  z
    .object({
      ...contextBase,
      format: z.literal('family.trip-owner-context.v1'),
      ownership,
      target: z
        .object({
          person_id: locationId,
          display_name: z.string(),
          user_id: locationId.nullable(),
          archived_at: stamp,
          eligible: z.boolean(),
        })
        .strict(),
      observation_sha256: digest,
      admission: admission.extend({ target_eligible: z.boolean() }).strict(),
    })
    .strict(),
]);
export type TripPeopleContext = z.infer<typeof context>;
export function parseTripPeopleContext(
  raw: unknown,
  kind: TripPeopleKind,
  scope: TripPeopleScope,
  person: string | null
) {
  const p = context.parse(raw);
  if (p.format !== `family.trip-${kind}-context.v1` || !same(p.scope, scope)) fail();
  if (p.format !== 'family.trip-owner-context.v1') {
    if ((p.subject?.person_id ?? null) !== person || (p.subject === null) !== (p.subject_sha256 === null)) fail();
    if (p.subject) {
      if (
        (p.subject.roster_id === null && p.subject.is_active) ||
        (p.subject.guest_trip_id !== null &&
          (p.subject.guest_trip_id !== scope.trip_id || p.subject.user_id !== null || p.subject.roster_id === null))
      )
        fail();
      if (kind === 'guest' && p.subject.guest_trip_id !== scope.trip_id) fail();
    }
  } else {
    if (
      p.target.person_id !== person ||
      p.target.eligible !== p.admission.target_eligible ||
      (p.target.eligible && (!p.target.user_id || p.target.archived_at !== null))
    )
      fail();
    if (
      (p.ownership.source === 'unassigned') !== (p.ownership.person_id === null) ||
      (p.ownership.source === 'creator_default' && p.ownership.person_id !== p.ownership.creator_person_id)
    )
      fail();
  }
  return p;
}
export type TripPeopleDesired =
  | { kind: 'membership'; person_id: string; is_active: boolean }
  | { kind: 'guest'; guest_person_id: string | null; name: string }
  | { kind: 'owner'; target_person_id: string };
export function prepareTripPeopleCommand(
  raw: unknown,
  desired: TripPeopleDesired,
  operation: string,
  scope: TripPeopleScope
): TripPeopleCommand {
  const person =
    desired.kind === 'membership'
      ? desired.person_id
      : desired.kind === 'guest'
        ? desired.guest_person_id
        : desired.target_person_id;
  const c = parseTripPeopleContext(raw, desired.kind, scope, person);
  if (!c.admission.manage) fail();
  const common = { operation_id: operation, scope: c.scope, expected_revision: c.expected_revision };
  if (desired.kind === 'membership' && c.format === 'family.trip-membership-context.v1') {
    if (
      Object.keys(desired).sort().join(',') !== 'is_active,kind,person_id' ||
      (desired.is_active && c.subject.archived_at !== null)
    )
      fail();
    return parseTripPeopleCommand({
      ...common,
      format: 'family.trip-membership-command.v1',
      person_id: desired.person_id,
      is_active: desired.is_active,
      subject_sha256: c.subject_sha256,
    });
  }
  if (desired.kind === 'guest' && c.format === 'family.trip-guest-context.v1') {
    if (Object.keys(desired).sort().join(',') !== 'guest_person_id,kind,name') fail();
    return parseTripPeopleCommand({
      ...common,
      format: 'family.trip-guest-command.v1',
      action: desired.guest_person_id === null ? 'create' : 'rename',
      guest_person_id: desired.guest_person_id,
      name: desired.name,
      subject_sha256: c.subject_sha256,
    });
  }
  if (desired.kind === 'owner' && c.format === 'family.trip-owner-context.v1') {
    if (Object.keys(desired).sort().join(',') !== 'kind,target_person_id' || !c.target.eligible) fail();
    return parseTripPeopleCommand({
      ...common,
      format: 'family.trip-owner-command.v1',
      target_person_id: desired.target_person_id,
      observation_sha256: c.observation_sha256,
    });
  }
  return fail();
}
const ackBase = {
  operation_id: locationId,
  trip_id: locationId,
  status: z.enum(['committed', 'cancelled']),
  changed: z.boolean().nullable(),
  revision_before: revision,
  revision_after: revision.nullable(),
  original_session_id: locationId,
  read_current_required: z.literal(true),
};
const ack = z.union([
  z
    .object({
      ...ackBase,
      format: z.literal('family.trip-membership-ack.v1'),
      person_id: locationId,
      is_active: z.boolean(),
      roster_id: locationId.nullable(),
    })
    .strict(),
  z
    .object({
      ...ackBase,
      format: z.literal('family.trip-guest-ack.v1'),
      action: z.enum(['create', 'rename']),
      name,
      guest_person_id: locationId.nullable(),
      roster_id: locationId.nullable(),
    })
    .strict(),
  z
    .object({
      ...ackBase,
      format: z.literal('family.trip-owner-ack.v1'),
      target_person_id: locationId,
      previous_owner_person_id: locationId.nullable(),
      previous_owner_source: z.enum(['explicit', 'creator_default', 'unassigned']).nullable(),
      owner_person_id: locationId.nullable(),
      owner_source: z.enum(['explicit', 'creator_default', 'unassigned']).nullable(),
    })
    .strict(),
]);
export type TripPeopleAck = z.infer<typeof ack>;
export function parseTripPeopleAck(raw: unknown, c: TripPeopleCommand): TripPeopleAck {
  const p = ack.parse(raw);
  if (
    p.format !== `family.trip-${tripPeopleKind(c)}-ack.v1` ||
    p.operation_id !== c.operation_id ||
    p.trip_id !== c.scope.trip_id ||
    p.original_session_id !== c.scope.session_id ||
    p.revision_before !== c.expected_revision
  )
    fail();
  if (
    p.status === 'cancelled'
      ? p.changed !== null || p.revision_after !== null
      : p.changed === null || p.revision_after !== c.expected_revision + (p.changed ? 1 : 0)
  )
    fail();
  if (p.format === 'family.trip-membership-ack.v1' && c.format === 'family.trip-membership-command.v1') {
    if (
      p.person_id !== c.person_id ||
      p.is_active !== c.is_active ||
      (p.status === 'committed' ? p.roster_id === null : p.roster_id !== null)
    )
      fail();
  } else if (p.format === 'family.trip-guest-ack.v1' && c.format === 'family.trip-guest-command.v1') {
    if (
      p.action !== c.action ||
      p.name !== c.name ||
      (p.status === 'committed'
        ? !p.guest_person_id || !p.roster_id || (c.action === 'rename' && p.guest_person_id !== c.guest_person_id)
        : p.guest_person_id !== null || p.roster_id !== null)
    )
      fail();
  } else if (p.format === 'family.trip-owner-ack.v1' && c.format === 'family.trip-owner-command.v1') {
    if (
      p.target_person_id !== c.target_person_id ||
      (p.status === 'committed'
        ? p.owner_person_id !== c.target_person_id ||
          p.previous_owner_source === null ||
          p.owner_source === null ||
          (p.changed
            ? p.owner_source !== 'explicit'
            : p.owner_source !== p.previous_owner_source || p.previous_owner_person_id !== c.target_person_id)
        : p.previous_owner_person_id !== null ||
          p.previous_owner_source !== null ||
          p.owner_person_id !== null ||
          p.owner_source !== null)
    )
      fail();
  } else fail();
  return p;
}
const outcome = z
  .object({
    format: z.enum([
      'family.trip-membership-outcome.v1',
      'family.trip-guest-outcome.v1',
      'family.trip-owner-outcome.v1',
    ]),
    operation_id: locationId,
    current_scope: bookingCreationScope,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: z.unknown(),
  })
  .strict();
export type TripPeopleOutcome = Omit<z.infer<typeof outcome>, 'acknowledgement'> & {
  acknowledgement: TripPeopleAck | null;
};
export function parseTripPeopleOutcome(raw: unknown, c: TripPeopleCommand): TripPeopleOutcome {
  const p = outcome.parse(raw);
  if (
    p.format !== `family.trip-${tripPeopleKind(c)}-outcome.v1` ||
    p.operation_id !== c.operation_id ||
    !same({ ...p.current_scope, session_id: c.scope.session_id }, c.scope)
  )
    fail();
  const acknowledgement = p.acknowledgement === null ? null : parseTripPeopleAck(p.acknowledgement, c);
  if (p.status === 'unknown' ? acknowledgement !== null : acknowledgement?.status !== p.status) fail();
  return { ...p, acknowledgement };
}

export const tripPeopleSubject = (c: TripPeopleCommand) =>
  c.format === 'family.trip-membership-command.v1'
    ? c.person_id
    : c.format === 'family.trip-guest-command.v1'
      ? c.guest_person_id
      : c.target_person_id;
