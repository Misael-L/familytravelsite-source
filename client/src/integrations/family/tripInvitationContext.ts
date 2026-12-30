import { z } from 'zod';
import { digestTripLinkSecret } from './tripLinkLifecycleContract';
import { metadataValueDigest, tripMetadataScopeSchema, type TripMetadataScope } from './tripMetadataCommandContract';

const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const identity = tripMetadataScopeSchema.pick({ family_id: true, user_id: true, person_id: true, session_id: true });
export type TripInvitationIdentity = Pick<TripMetadataScope, 'family_id' | 'user_id' | 'person_id' | 'session_id'>;
const expiry = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  .refine((s) => Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s);
const schema = z
  .object({
    format: z.literal('family.trip-invitation-context.v1'),
    scope: tripMetadataScopeSchema,
    trip: z
      .object({ trip_id: uuid, name: z.string().refine((s) => new TextEncoder().encode(s).length <= 2000) })
      .strict(),
    expected_revision: revision,
    link: z.object({ link_id: uuid, revision, token_sha256: digest, expires_at: expiry }).strict(),
    subject: z.object({ person_id: uuid, roster_id: uuid.nullable(), is_active: z.boolean() }).strict(),
    subject_sha256: digest,
    admission: z
      .object({
        eligible: z.literal(true),
        already_attending: z.boolean(),
        acceptance_enabled: z.literal(false),
        website_controls: z.literal(false),
      })
      .strict(),
  })
  .strict();

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** Hash a purpose-separated bearer locally. No raw token enters SQL or the context. */
export async function tripInvitationPreviewRequest(rawToken: string) {
  return Object.freeze({ p_token_sha256: await digestTripLinkSecret('trip_invite', rawToken) });
}

/** Preview only. A valid preview is never authority to mutate attendance or enroll a Family member. */
export async function parseTripInvitationContext(
  raw: unknown,
  expected: { identity: TripInvitationIdentity; token_sha256: string }
) {
  const actor = identity.parse(expected.identity);
  const hash = digest.parse(expected.token_sha256);
  const value = schema.parse(raw);
  const attending = value.subject.roster_id !== null;
  if (
    Object.entries(actor).some(([key, item]) => value.scope[key as keyof TripInvitationIdentity] !== item) ||
    value.trip.trip_id !== value.scope.trip_id ||
    value.subject.person_id !== value.scope.person_id ||
    value.link.token_sha256 !== hash ||
    value.subject.is_active !== attending ||
    value.admission.already_attending !== attending ||
    (await metadataValueDigest(value.subject)) !== value.subject_sha256
  ) {
    throw Error('The Trip invitation or signed-in Family identity changed.');
  }
  return freeze(value);
}
