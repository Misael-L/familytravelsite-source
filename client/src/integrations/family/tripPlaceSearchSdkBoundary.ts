import { z } from 'zod';
import { tripPlaceSearchQuery } from './tripPlaceSearchContract';
import { tripPlaceSearchQualified } from './tripPlaceSearchQualification';
const request = z
  .object({
    p_family_id: z
      .string()
      .uuid()
      .refine((value) => value === value.toLowerCase()),
    p_query: z.string(),
  })
  .strict();
/** Narrow read dispatch only. PostgreSQL still verifies current identity and visibility. */
export function allowsTripPlaceSearchRpc(body: BodyInit | null | undefined, primary: string | undefined): boolean {
  if (!tripPlaceSearchQualified() || !['read', 'write'].includes(primary ?? '') || typeof body !== 'string')
    return false;
  try {
    const args = request.parse(JSON.parse(body));
    return args.p_query === tripPlaceSearchQuery(args.p_query);
  } catch {
    return false;
  }
}
