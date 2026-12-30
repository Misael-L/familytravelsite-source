import { z } from 'zod';
import { sameMetadataScope, tripMetadataScopeSchema, type TripMetadataScope } from './tripMetadataCommandContract';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const command = z
  .object({
    format: z.literal('family.trip-invitation-command.v1'),
    operation_id: uuid,
    scope: tripMetadataScopeSchema,
    link_id: uuid,
    token_sha256: hash,
    expected_revision: revision,
    subject_sha256: hash,
  })
  .strict();
export type TripInvitationCommand = z.infer<typeof command>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('The reviewed Trip invitation original or sign-in changed.');
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Exact intent only; parsing an original never grants execution admission. */
export function parseTripInvitationCommand(raw: unknown): TripInvitationCommand {
  const value = command.parse(raw);
  check(new TextEncoder().encode(JSON.stringify(value)).length <= 4096);
  return freeze(value);
}
const acknowledgement = z
  .object({
    format: z.literal('family.trip-invitation-ack.v1'),
    operation_id: uuid,
    trip_id: uuid,
    person_id: uuid,
    link_id: uuid,
    original_session_id: uuid,
    status: z.enum(['committed', 'cancelled']),
    changed: z.boolean().nullable(),
    roster_id: uuid.nullable(),
    revision_before: revision,
    revision_after: revision.nullable(),
    read_current_required: z.literal(true),
  })
  .strict();
export function parseTripInvitationAcknowledgement(raw: unknown, original: TripInvitationCommand) {
  const c = parseTripInvitationCommand(original),
    a = acknowledgement.parse(raw);
  check(
    a.operation_id === c.operation_id &&
      a.trip_id === c.scope.trip_id &&
      a.person_id === c.scope.person_id &&
      a.link_id === c.link_id &&
      a.original_session_id === c.scope.session_id &&
      a.revision_before === c.expected_revision
  );
  if (a.status === 'cancelled') check(a.changed === null && a.roster_id === null && a.revision_after === null);
  else
    check(a.changed !== null && a.roster_id !== null && a.revision_after === c.expected_revision + (a.changed ? 1 : 0));
  return freeze(a);
}
export function parseTripInvitationOutcome(
  raw: unknown,
  original: TripInvitationCommand,
  currentScope: TripMetadataScope
) {
  const c = parseTripInvitationCommand(original);
  const value = z
    .object({
      format: z.literal('family.trip-invitation-outcome.v1'),
      operation_id: uuid,
      current_scope: tripMetadataScopeSchema,
      status: z.enum(['unknown', 'committed', 'cancelled']),
      acknowledgement: z.unknown(),
    })
    .strict()
    .parse(raw);
  check(
    value.operation_id === c.operation_id &&
      sameMetadataScope(value.current_scope, currentScope) &&
      sameMetadataScope(value.current_scope, c.scope, true)
  );
  if (value.status === 'unknown') {
    check(value.acknowledgement === null);
    return freeze({ ...value, acknowledgement: null });
  }
  const ack = parseTripInvitationAcknowledgement(value.acknowledgement, c);
  check(ack.status === value.status);
  return freeze({ ...value, acknowledgement: ack });
}
