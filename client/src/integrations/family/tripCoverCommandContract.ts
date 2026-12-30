import { z } from 'zod';
import { unsplashImageUrlValid } from '../../../../supabase/functions/_shared/externalPhoto';
import {
  metadataCommandFailure,
  metadataValueDigest,
  parseTripMetadataScope,
  sameMetadataScope,
  tripMetadataScopeSchema,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
import { metadataRemoteUrlValid } from './tripMetadataExportSchema';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
  hash = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string().refine((s) => !s.includes('\0') && new TextDecoder().decode(new TextEncoder().encode(s)) === s);
const bounded = (n: number) => text.refine((s) => new TextEncoder().encode(s).length <= n);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  size = z.number().int().min(1).max(8388608);
const mime = z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const scope = tripMetadataScopeSchema;
const providerId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const desired = z.union([
  z.object({ kind: z.literal('clear') }).strict(),
  z.object({ kind: z.literal('remote'), url: bounded(4096).refine(metadataRemoteUrlValid) }).strict(),
  z.object({ kind: z.literal('upload'), sha256: hash, mime_type: mime, byte_size: size }).strict(),
  z.object({ kind: z.literal('external'), fact_id: uuid, fact_sha256: hash }).strict(),
]);
const cover = z.union([
  z.object({ kind: z.literal('none') }).strict(),
  z.object({ kind: z.literal('remote'), url: bounded(65536) }).strict(),
  z.object({ kind: z.literal('private'), file_id: uuid, sha256: hash, mime_type: mime, byte_size: size }).strict(),
  z
    .object({
      kind: z.literal('external'),
      fact_id: uuid,
      fact_sha256: hash,
      provider: z.literal('unsplash'),
      photo_id: providerId,
      url: text.refine(unsplashImageUrlValid),
      thumb_url: text.refine(unsplashImageUrlValid),
      author: z
        .object({
          name: bounded(512).refine((s) => s.trim().length > 0 && !/\p{Cc}/u.test(s)),
          username: providerId,
        })
        .strict(),
    })
    .strict(),
]);
const context = z
  .object({
    format: z.literal('family.trip-cover-context.v2'),
    scope,
    expected_revision: revision,
    cover,
    cover_sha256: hash,
    admission: z
      .object({ edit: z.boolean(), website_controls: z.literal(false), upload_edge_qualified: z.literal(false) })
      .strict(),
  })
  .strict();
const command = z
  .object({
    format: z.literal('family.trip-cover-command.v2'),
    operation_id: uuid,
    scope,
    expected_revision: revision,
    cover_sha256: hash,
    desired,
  })
  .strict();
export const parseTripCoverDesiredV2 = (raw: unknown) => desired.parse(raw);
export type TripCoverDesiredV2 = z.infer<typeof desired>;
export type TripCoverCommandV2 = z.infer<typeof command>;
export type TripCoverContextV2 = z.infer<typeof context>;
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
export function parseTripCoverCommandV2(raw: unknown): TripCoverCommandV2 {
  const c = command.parse(raw);
  check(new TextEncoder().encode(JSON.stringify(c)).length <= 32768);
  return freeze(c);
}
export async function parseTripCoverContextV2(raw: unknown, expected: TripMetadataScope) {
  const c = context.parse(raw);
  check(sameMetadataScope(c.scope, expected));
  check(
    new TextEncoder().encode(JSON.stringify(c.cover)).length <= 65536 &&
      (await metadataValueDigest(c.cover)) === c.cover_sha256
  );
  return freeze(c);
}
/** Review values are copied before awaiting their observation hash. No URL-only provider intent. */
export async function prepareTripCoverCommandV2(
  raw: unknown,
  wanted: TripCoverDesiredV2,
  operation: string,
  expected: TripMetadataScope
) {
  const selection = desired.parse(structuredClone(wanted)),
    observation = structuredClone(raw),
    binding = parseTripMetadataScope(expected);
  const c = await parseTripCoverContextV2(observation, binding);
  check(c.admission.edit);
  return parseTripCoverCommandV2({
    format: 'family.trip-cover-command.v2',
    operation_id: operation,
    scope: c.scope,
    expected_revision: c.expected_revision,
    cover_sha256: c.cover_sha256,
    desired: selection,
  });
}
const ack = z
  .object({
    format: z.literal('family.trip-cover-ack.v2'),
    operation_id: uuid,
    trip_id: uuid,
    status: z.enum(['committed', 'cancelled']),
    changed: z.boolean().nullable(),
    revision_before: revision,
    revision_after: revision.nullable(),
    file_id: uuid.nullable(),
    fact_id: uuid.nullable(),
    original_session_id: uuid,
    read_current_required: z.literal(true),
  })
  .strict();
export type TripCoverAckV2 = z.infer<typeof ack>;
export async function parseTripCoverAckV2(raw: unknown, original: TripCoverCommandV2) {
  const c = parseTripCoverCommandV2(original),
    p = ack.parse(raw),
    d = c.desired;
  check(
    p.operation_id === c.operation_id &&
      p.trip_id === c.scope.trip_id &&
      p.original_session_id === c.scope.session_id &&
      p.revision_before === c.expected_revision
  );
  check(p.fact_id === (d.kind === 'external' ? d.fact_id : null));
  if (p.status === 'cancelled') check(p.changed === null && p.revision_after === null && p.file_id === null);
  else {
    check(typeof p.changed === 'boolean' && p.revision_after === c.expected_revision + (p.changed ? 1 : 0));
    check(d.kind === 'upload' ? p.file_id !== null : p.file_id === null);
    // An external original carries immutable fact identity/hash, not the whole
    // provider fact. SQL validates that fact; confirmation must read current state.
    // Do not invent a changed/no-op result from just an image URL or partial DTO.
    if (d.kind !== 'external') {
      const state =
        d.kind === 'clear' ? { kind: 'none' } : d.kind === 'remote' ? d : { ...d, kind: 'private', file_id: p.file_id };
      check(p.changed === ((await metadataValueDigest(state)) !== c.cover_sha256));
    }
  }
  return freeze(p);
}
const outcome = z
  .object({
    format: z.literal('family.trip-cover-outcome.v2'),
    operation_id: uuid,
    current_scope: scope,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: z.unknown(),
  })
  .strict();
export async function parseTripCoverOutcomeV2(raw: unknown, original: TripCoverCommandV2, current: TripMetadataScope) {
  const c = parseTripCoverCommandV2(original),
    p = outcome.parse(raw);
  check(
    p.operation_id === c.operation_id &&
      sameMetadataScope(p.current_scope, current) &&
      sameMetadataScope(p.current_scope, c.scope, true)
  );
  const acknowledgement = p.acknowledgement === null ? null : await parseTripCoverAckV2(p.acknowledgement, c);
  check(p.status === 'unknown' ? acknowledgement === null : acknowledgement?.status === p.status);
  return freeze({ ...p, acknowledgement });
}
