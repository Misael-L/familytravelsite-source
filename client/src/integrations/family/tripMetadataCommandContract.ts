import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { metadataRemoteUrlValid } from './tripMetadataExportSchema';
const locationId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
export const tripMetadataScopeSchema = bookingCreationScope
  .extend({
    trip_id: locationId,
    family_id: locationId,
    user_id: locationId,
    person_id: locationId,
    session_id: locationId,
  })
  .strict();
const metadataScope = tripMetadataScopeSchema;
const text = z.string().refine((s) => !s.includes('\0') && new TextDecoder().decode(new TextEncoder().encode(s)) === s);
const bounded = (n: number) => text.refine((s) => new TextEncoder().encode(s).length <= n);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const mime = z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const size = z.number().int().min(1).max(8388608);
const occasion = z.enum(['trip', 'vacation', 'weekend', 'other']);
const reminder = z.number().int().min(0).max(30);
export type TripMetadataScope = z.infer<typeof metadataScope>;
export const parseTripMetadataScope = (raw: unknown) => metadataScope.parse(raw);
export type TripMetadataKind = 'header' | 'cover';
export const metadataCommandFailure = () => Error('The reviewed Trip header or cover request or sign-in changed.');
function check(ok: unknown): asserts ok {
  if (!ok) throw metadataCommandFailure();
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
export function sameMetadataScope(a: TripMetadataScope, b: TripMetadataScope, successor = false) {
  const left = metadataScope.parse(a),
    right = metadataScope.parse(b);
  return Object.entries(left).every(
    ([k, v]) => (successor && k === 'session_id') || v === right[k as keyof TripMetadataScope]
  );
}
/** Validated ASCII-key command grammar only. Exact PostgreSQL jsonb text, not JSON.stringify order. */
function canonical(v: unknown): string {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (typeof v === 'number') {
    check(Number.isSafeInteger(v));
    return JSON.stringify(v);
  }
  check(v && typeof v === 'object' && !Array.isArray(v));
  const row = v as Record<string, unknown>,
    keys = Object.keys(row);
  check(keys.every((k) => /^[a-z_][a-z_0-9]*$/.test(k)));
  keys.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return '{' + keys.map((k) => JSON.stringify(k) + ': ' + canonical(row[k])).join(', ') + '}';
}
export async function metadataBytesDigest(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const metadataValueDigest = (v: unknown) => metadataBytesDigest(new TextEncoder().encode(canonical(v)).buffer);
const headerFields = z
  .object({
    name: bounded(2000).refine((s) => s.length > 0 && !/^[ \t\r\n\f]|[ \t\r\n\f]$|\p{Cc}/u.test(s)),
    notes: bounded(100000).nullable(),
    occasion,
    reminder_days: reminder,
  })
  .strict();
export type TripHeaderFields = z.infer<typeof headerFields>;
export const parseTripHeaderFields = (v: unknown) => headerFields.parse(v);
const observedHeader = z
  .object({ name: text, notes: text.nullable(), occasion: occasion.nullable(), reminder_days: reminder.nullable() })
  .strict();
const upload = z.object({ kind: z.literal('upload'), sha256: hash, mime_type: mime, byte_size: size }).strict();
const remote = z.object({ kind: z.literal('remote'), url: bounded(4096).refine(metadataRemoteUrlValid) }).strict();
const desiredCover = z.union([z.object({ kind: z.literal('clear') }).strict(), remote, upload]);
export type TripCoverDesired = z.infer<typeof desiredCover>;
const observedCover = z.union([
  z.object({ kind: z.literal('none') }).strict(),
  z.object({ kind: z.literal('remote'), url: bounded(65536) }).strict(),
  z
    .object({ kind: z.literal('private'), file_id: locationId, sha256: hash, mime_type: mime, byte_size: size })
    .strict(),
]);
const base = { operation_id: locationId, scope: metadataScope, expected_revision: revision };
const command = z.union([
  z
    .object({ ...base, format: z.literal('family.trip-header-command.v1'), header_sha256: hash, fields: headerFields })
    .strict(),
  z
    .object({ ...base, format: z.literal('family.trip-cover-command.v1'), cover_sha256: hash, desired: desiredCover })
    .strict(),
]);
export type TripMetadataCommand = z.infer<typeof command>;
export const metadataCommandKind = (c: TripMetadataCommand): TripMetadataKind =>
  c.format === 'family.trip-header-command.v1' ? 'header' : 'cover';
export function parseTripMetadataCommand(raw: unknown): TripMetadataCommand {
  const p = command.parse(raw);
  check(new TextEncoder().encode(canonical(p)).length <= (metadataCommandKind(p) === 'header' ? 650000 : 32768));
  return freeze(p);
}
const contextBase = { scope: metadataScope, expected_revision: revision };
const admission = z.object({ edit: z.boolean(), website_controls: z.literal(false) }).strict();
const context = z.union([
  z
    .object({
      ...contextBase,
      format: z.literal('family.trip-header-context.v1'),
      header: observedHeader,
      header_sha256: hash,
      admission,
    })
    .strict(),
  z
    .object({
      ...contextBase,
      format: z.literal('family.trip-cover-context.v1'),
      cover: observedCover,
      cover_sha256: hash,
      admission: admission.extend({ upload_edge_qualified: z.literal(false) }).strict(),
    })
    .strict(),
]);
export type TripMetadataContext = z.infer<typeof context>;
export async function parseTripMetadataContext(raw: unknown, kind: TripMetadataKind, scope: TripMetadataScope) {
  const p = context.parse(raw);
  check(p.format === `family.trip-${kind}-context.v1` && sameMetadataScope(p.scope, scope));
  const state = p.format === 'family.trip-header-context.v1' ? p.header : p.cover;
  check(new TextEncoder().encode(canonical(state)).length <= (kind === 'header' ? 650000 : 65536));
  check(
    (await metadataValueDigest(state)) ===
      (p.format === 'family.trip-header-context.v1' ? p.header_sha256 : p.cover_sha256)
  );
  return freeze(p);
}
export type TripMetadataDesired =
  { kind: 'header'; fields: TripHeaderFields } | { kind: 'cover'; desired: TripCoverDesired };
export async function prepareTripMetadataCommand(
  raw: unknown,
  wanted: TripMetadataDesired,
  operation: string,
  scope: TripMetadataScope
) {
  // Copy the desired values before any await; review cannot silently follow a mutable form.
  const desired = structuredClone(wanted);
  check(Object.keys(desired).sort().join(',') === (desired.kind === 'header' ? 'fields,kind' : 'desired,kind'));
  const c = await parseTripMetadataContext(raw, desired.kind, scope);
  check(c.admission.edit);
  const common = { operation_id: operation, scope: c.scope, expected_revision: c.expected_revision };
  if (c.format === 'family.trip-header-context.v1' && desired.kind === 'header')
    return parseTripMetadataCommand({
      ...common,
      format: 'family.trip-header-command.v1',
      header_sha256: c.header_sha256,
      fields: desired.fields,
    });
  check(c.format === 'family.trip-cover-context.v1' && desired.kind === 'cover');
  return parseTripMetadataCommand({
    ...common,
    format: 'family.trip-cover-command.v1',
    cover_sha256: c.cover_sha256,
    desired: desired.desired,
  });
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
  z.object({ ...ackBase, format: z.literal('family.trip-header-ack.v1') }).strict(),
  z.object({ ...ackBase, format: z.literal('family.trip-cover-ack.v1'), file_id: locationId.nullable() }).strict(),
]);
export type TripMetadataAck = z.infer<typeof ack>;
export async function parseTripMetadataAck(raw: unknown, original: TripMetadataCommand) {
  const c = parseTripMetadataCommand(original),
    p = ack.parse(raw);
  check(
    p.format === `family.trip-${metadataCommandKind(c)}-ack.v1` &&
      p.operation_id === c.operation_id &&
      p.trip_id === c.scope.trip_id &&
      p.original_session_id === c.scope.session_id &&
      p.revision_before === c.expected_revision
  );
  if (p.status === 'cancelled') {
    check(
      p.changed === null && p.revision_after === null && (p.format !== 'family.trip-cover-ack.v1' || p.file_id === null)
    );
  } else {
    check(p.changed !== null && p.revision_after === c.expected_revision + (p.changed ? 1 : 0));
    if (c.format === 'family.trip-header-command.v1')
      check(p.changed === ((await metadataValueDigest(c.fields)) !== c.header_sha256));
    else {
      check(p.format === 'family.trip-cover-ack.v1');
      const d = c.desired;
      check(d.kind === 'upload' ? p.file_id !== null : p.file_id === null);
      const next =
        d.kind === 'clear' ? { kind: 'none' } : d.kind === 'remote' ? d : { ...d, kind: 'private', file_id: p.file_id };
      check(p.changed === ((await metadataValueDigest(next)) !== c.cover_sha256));
    }
  }
  return freeze(p);
}
const outcome = z
  .object({
    format: z.enum(['family.trip-header-outcome.v1', 'family.trip-cover-outcome.v1']),
    operation_id: locationId,
    current_scope: metadataScope,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: z.unknown(),
  })
  .strict();
export async function parseTripMetadataOutcome(
  raw: unknown,
  original: TripMetadataCommand,
  current: TripMetadataScope
) {
  const c = parseTripMetadataCommand(original),
    p = outcome.parse(raw);
  check(
    p.format === `family.trip-${metadataCommandKind(c)}-outcome.v1` &&
      p.operation_id === c.operation_id &&
      sameMetadataScope(p.current_scope, current) &&
      sameMetadataScope(p.current_scope, c.scope, true)
  );
  const acknowledgement = p.acknowledgement === null ? null : await parseTripMetadataAck(p.acknowledgement, c);
  check(p.status === 'unknown' ? acknowledgement === null : acknowledgement?.status === p.status);
  return freeze({ ...p, acknowledgement });
}

const uploadReceipt = z
  .object({
    format: z.literal('family.trip-cover-upload-response.v1'),
    status: z.literal('committed'),
    acknowledgement: z.unknown(),
    read_current_required: z.literal(true),
  })
  .strict();
export async function parseTripMetadataUploadReceipt(raw: unknown, original: TripMetadataCommand) {
  const c = parseTripMetadataCommand(original),
    p = uploadReceipt.parse(raw);
  check(c.format === 'family.trip-cover-command.v1' && c.desired.kind === 'upload');
  const acknowledgement = await parseTripMetadataAck(p.acknowledgement, c);
  check(acknowledgement.status === 'committed');
  return acknowledgement;
}
