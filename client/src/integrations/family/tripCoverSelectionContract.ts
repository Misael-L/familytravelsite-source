import { z } from 'zod';
import { unsplashImageUrlValid } from '../../../../supabase/functions/_shared/externalPhoto';
import { metadataCommandFailure } from './tripMetadataCommandContract';
const id = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const photoId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const referral = '?utm_source=familytravelsite&utm_medium=referral';
const input = z.object({ trip_id: id, photo_id: photoId }).strict();
const name = z
  .string()
  .refine(
    (s) =>
      s.trim().length > 0 &&
      new TextEncoder().encode(s).length <= 512 &&
      !/\p{Cc}/u.test(s) &&
      new TextDecoder().decode(new TextEncoder().encode(s)) === s
  );
const selection = z
  .object({
    format: z.literal('family.external-photo-selection.v1'),
    trip_id: id,
    fact_id: id,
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
  .strict();
export type TripCoverPhotoSelection = Readonly<z.infer<typeof selection>>;
export const TRIP_COVER_SELECTION_ENDPOINT = 'verify-trip-cover-photo';
export function parseTripCoverPhotoSelectionRequest(raw: unknown) {
  return Object.freeze(input.parse(raw));
}
/** This minimal DTO carries verified display/identity facts, not save authority.
 * Its full immutable fact hash is checked by the server when a cover is saved. */
export function parseTripCoverPhotoSelection(raw: unknown, expected: unknown): TripCoverPhotoSelection {
  const request = parseTripCoverPhotoSelectionRequest(expected),
    p = selection.parse(raw);
  if (
    p.trip_id !== request.trip_id ||
    p.photo_id !== request.photo_id ||
    p.photo_url !== 'https://unsplash.com/photos/' + request.photo_id + referral
  )
    throw metadataCommandFailure();
  return Object.freeze({ ...p, author: Object.freeze({ ...p.author }) });
}
export function tripCoverPhotoSelectionDesired(raw: unknown, expected: unknown) {
  const p = parseTripCoverPhotoSelection(raw, expected);
  return Object.freeze({ kind: 'external' as const, fact_id: p.fact_id, fact_sha256: p.fact_sha256 });
}
