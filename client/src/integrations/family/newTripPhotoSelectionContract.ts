import { z } from 'zod';
import { unsplashImageUrlValid } from '../../../../supabase/functions/_shared/externalPhoto';
import { parseNewTripScope, requireNewTrip, sameNewTripScope, type NewTripScope } from './newTripCommandContract';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const photoId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const referral = '?utm_source=familytravelsite&utm_medium=referral';
const name = z
  .string()
  .refine(
    (s) =>
      s.trim().length > 0 &&
      new TextEncoder().encode(s).length <= 512 &&
      !/\p{Cc}/u.test(s) &&
      new TextDecoder().decode(new TextEncoder().encode(s)) === s
  );
export const newTripPhotoRequestSchema = z.object({ family_id: uuid, draft_id: uuid, photo_id: photoId }).strict();
export const newTripPhotoSelectionSchema = z
  .object({
    format: z.literal('family.new-trip-photo-selection.v1'),
    scope: z.unknown().transform(parseNewTripScope),
    draft_id: uuid,
    fact_id: uuid,
    fact_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    provider: z.literal('unsplash'),
    photo_id: photoId,
    width: z.number().int().min(1).max(999999),
    height: z.number().int().min(1).max(999999),
    image_url: z.string().refine(unsplashImageUrlValid),
    thumb_url: z.string().refine(unsplashImageUrlValid),
    author: z
      .object({
        name,
        profile_url: z
          .string()
          .regex(/^https:\/\/unsplash\.com\/@[A-Za-z0-9_-]{1,64}\?utm_source=familytravelsite&utm_medium=referral$/),
      })
      .strict(),
    photo_url: z.string(),
    provider_url: z.literal('https://unsplash.com/' + referral),
  })
  .strict()
  .refine((p) => p.photo_url === 'https://unsplash.com/photos/' + p.photo_id + referral);
export type NewTripPhotoSelection = z.infer<typeof newTripPhotoSelectionSchema>;
export const NEW_TRIP_PHOTO_ENDPOINT = 'verify-new-trip-cover-photo';
export function parseNewTripPhotoRequest(raw: unknown) {
  return newTripPhotoRequestSchema.parse(structuredClone(raw));
}
/** Display metadata is retained with the immutable fact/hash. Only the server may authorize its use. */
export function parseNewTripPhotoSelection(raw: unknown, request: unknown, expected: NewTripScope) {
  const q = parseNewTripPhotoRequest(request),
    p = newTripPhotoSelectionSchema.parse(structuredClone(raw)),
    scope = parseNewTripScope(p.scope);
  requireNewTrip(
    p.draft_id === q.draft_id &&
      p.photo_id === q.photo_id &&
      q.family_id === expected.family_id &&
      sameNewTripScope(scope, expected)
  );
  return Object.freeze({ ...p, scope, author: Object.freeze({ ...p.author }) });
}
export function assertRetainedNewTripPhoto(selection: NewTripPhotoSelection, draftId: string, scope: NewTripScope) {
  const p = newTripPhotoSelectionSchema.parse(selection);
  requireNewTrip(p.draft_id === draftId && sameNewTripScope(parseNewTripScope(p.scope), scope, true));
  return p;
}
