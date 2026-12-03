import policy from '../../../corePrimaryProfiles.json';
import { completeBookingProfileEnabled } from './completeBookingProfile';
/** Candidate startup only; deployed and fallback profiles keep their existing booking contracts. */
export function completeBookingCandidateProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return env[policy.field] === policy.bookingCandidate && completeBookingProfileEnabled(env, site);
}
