import { z } from 'zod';
import {
  metadataBytesDigest,
  parseTripMetadataScope,
  sameMetadataScope,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const purpose = z.enum(['public_read', 'trip_invite']);
export type TripLinkPurpose = z.infer<typeof purpose>;
const expiry = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  .refine((s) => Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s);
export const tripLinkPermissions = z
  .object({
    share_map: z.boolean(),
    share_bookings: z.boolean(),
    share_packing: z.boolean(),
    share_budget: z.boolean(),
    share_collab: z.boolean(),
    share_travel_only: z.boolean(),
    share_hide_images: z.boolean(),
  })
  .strict();
const scope = z.unknown().transform(parseTripMetadataScope);
const desired = z.union([
  z.object({ kind: z.literal('revoke') }).strict(),
  z
    .object({
      kind: z.literal('issue'),
      link_id: uuid,
      token_sha256: z.string().regex(/^[0-9a-f]{64}$/),
      expires_at: expiry,
      permissions: tripLinkPermissions.nullable(),
    })
    .strict(),
]);
const commandSchema = z
  .object({
    format: z.literal('family.trip-link-command.v1'),
    operation_id: uuid,
    scope,
    expected_trip_revision: revision.refine((n) => n > 0),
    expected_link_revision: revision,
    purpose,
    desired,
  })
  .strict()
  .refine((c) => c.desired.kind === 'revoke' || (c.purpose === 'trip_invite') === (c.desired.permissions === null));
export type TripLinkCommand = z.infer<typeof commandSchema>;
const fail = () => Error('The reviewed Trip link request or sign-in changed.');
function check(value: unknown): asserts value {
  if (!value) throw fail();
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
export function parseTripLinkCommand(raw: unknown): TripLinkCommand {
  const c = commandSchema.parse(raw);
  check(new TextEncoder().encode(JSON.stringify(c)).length < 11000);
  return freeze(c);
}
const current = z
  .object({ link_id: uuid, expires_at: expiry, expired: z.boolean(), permissions: tripLinkPermissions.nullable() })
  .strict();
const contextSchema = z
  .object({
    format: z.literal('family.trip-link-context.v1'),
    scope,
    purpose,
    expected_trip_revision: revision.refine((n) => n > 0),
    state: z.object({ revision, current: current.nullable() }).strict(),
    admission: z.object({ issue: z.boolean(), revoke: z.literal(true), website_controls: z.literal(false) }).strict(),
  })
  .strict();
export function parseTripLinkContext(raw: unknown, expected: { scope: TripMetadataScope; purpose: TripLinkPurpose }) {
  const c = contextSchema.parse(raw);
  check(sameMetadataScope(c.scope, expected.scope) && c.purpose === expected.purpose);
  check(
    c.state.current === null ||
      (c.state.revision > 0 && (c.purpose === 'trip_invite') === (c.state.current.permissions === null))
  );
  return freeze(c);
}
const ackSchema = z
  .object({
    format: z.literal('family.trip-link-ack.v1'),
    operation_id: uuid,
    trip_id: uuid,
    purpose,
    status: z.enum(['committed', 'cancelled']),
    changed: z.boolean().nullable(),
    link_revision: revision.nullable(),
    original_session_id: uuid,
    read_current_required: z.literal(true),
  })
  .strict();
export function parseTripLinkAcknowledgement(raw: unknown, original: TripLinkCommand) {
  const c = parseTripLinkCommand(original),
    a = ackSchema.parse(raw);
  check(
    a.operation_id === c.operation_id &&
      a.trip_id === c.scope.trip_id &&
      a.purpose === c.purpose &&
      a.original_session_id === c.scope.session_id
  );
  if (a.status === 'cancelled') check(a.changed === null && a.link_revision === null);
  else
    check(
      a.changed !== null &&
        a.link_revision === c.expected_link_revision + (a.changed ? 1 : 0) &&
        (c.desired.kind !== 'issue' || a.changed)
    );
  return freeze(a);
}
export function parseTripLinkOutcome(raw: unknown, original: TripLinkCommand, currentScope: TripMetadataScope) {
  const c = parseTripLinkCommand(original);
  const p = z
    .object({
      format: z.literal('family.trip-link-outcome.v1'),
      operation_id: uuid,
      current_scope: scope,
      status: z.enum(['committed', 'cancelled', 'unknown']),
      acknowledgement: z.unknown(),
    })
    .strict()
    .parse(raw);
  check(
    p.operation_id === c.operation_id &&
      sameMetadataScope(p.current_scope, currentScope) &&
      sameMetadataScope(p.current_scope, c.scope, true)
  );
  if (p.status === 'unknown') {
    check(p.acknowledgement === null);
    return freeze({ ...p, acknowledgement: null });
  }
  const a = parseTripLinkAcknowledgement(p.acknowledgement, c);
  check(a.status === p.status);
  return freeze({ ...p, acknowledgement: a });
}
const prefix = { public_read: 'pr1_', trip_invite: 'ti1_' } as const;
/** The raw bearer stays caller-owned; neither the database command nor private context contains it. */
export async function createTripLinkSecret(kind: TripLinkPurpose) {
  purpose.parse(kind);
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw =
    prefix[kind] +
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return Object.freeze({ token: raw, token_sha256: await digestTripLinkSecret(kind, raw) });
}
export async function digestTripLinkSecret(kind: TripLinkPurpose, raw: string) {
  purpose.parse(kind);
  check(raw.startsWith(prefix[kind]) && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(raw.slice(4)));
  return metadataBytesDigest(new TextEncoder().encode(raw).buffer);
}
