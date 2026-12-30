import { z } from 'zod';
import { FamilyApiError } from './errors';
const uuid = z
  .string()
  .uuid()
  .refine((v) => v === v.toLowerCase());
export const tripPlaceSearchScope = z
  .object({
    version: z.literal(1),
    family_id: uuid,
    user_id: uuid,
    person_id: uuid,
    session_id: uuid,
  })
  .strict();
export type TripPlaceSearchScope = z.infer<typeof tripPlaceSearchScope>;
const encoder = new TextEncoder();
export function tripPlaceSearchQuery(value: unknown): string {
  const query = z.string().trim().parse(value);
  if ([...query].length < 2 || [...query].length > 200 || encoder.encode(query).byteLength > 800)
    throw new FamilyApiError(422, 'trip_search_query', 'Enter 2 through 200 characters.');
  return query;
}
const name = z
  .string()
  .min(1)
  .max(2000)
  .refine((v) => Boolean(v.trim()) && encoder.encode(v).byteLength <= 8000);
const packet = z
  .object({
    format: z.literal('family.trip-place-search.v1'),
    scope: tripPlaceSearchScope,
    query: z.string(),
    complete: z.literal(true),
    count: z.number().int().min(0).max(10000),
    matches: z.array(z.object({ trip_id: uuid, places: z.array(name).min(1).max(3) }).strict()).max(10000),
  })
  .strict();
export type TripPlaceSearchPacket = z.infer<typeof packet>;
/** Search suggestions are complete scoped reads, never cached access or write authority. */
export function parseTripPlaceSearch(
  raw: unknown,
  expected: { scope: TripPlaceSearchScope; query: string }
): TripPlaceSearchPacket {
  try {
    if (encoder.encode(JSON.stringify(raw)).byteLength > 8388608) throw Error('Oversized search');
    const p = packet.parse(raw),
      scope = tripPlaceSearchScope.parse(expected.scope);
    if (
      p.query !== tripPlaceSearchQuery(expected.query) ||
      p.count !== p.matches.length ||
      Object.keys(scope).some((k) => p.scope[k as keyof typeof scope] !== scope[k as keyof typeof scope])
    )
      throw Error('Changed search');
    let bytes = 0;
    for (let i = 0; i < p.matches.length; i++) {
      const row = p.matches[i];
      if ((i > 0 && p.matches[i - 1].trip_id >= row.trip_id) || new Set(row.places).size !== row.places.length)
        throw Error('Duplicate or unordered search');
      for (const text of row.places) bytes += encoder.encode(text).byteLength;
    }
    if (bytes > 4194304) throw Error('Oversized search');
    return p;
  } catch {
    throw new FamilyApiError(502, 'trip_search_response', 'The complete Trip search response changed or is invalid.');
  }
}
