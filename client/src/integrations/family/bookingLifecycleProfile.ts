import policy from '../../../corePrimaryProfiles.json';
import { completeBookingProfileEnabled } from './completeBookingProfile';

/** Versioned native profiles; older booking profiles retain v6 and closed lifecycle controls. */
export function bookingLifecycleProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return (
    [policy.lifecycleCandidate, policy.lifecycleProduction, policy.filesCandidate, policy.filesProduction].includes(env[policy.field] as string) &&
    completeBookingProfileEnabled(env, site)
  );
}
