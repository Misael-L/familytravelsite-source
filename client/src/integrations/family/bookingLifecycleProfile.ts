import policy from '../../../corePrimaryProfiles.json';
import { completeBookingProfileEnabled } from './completeBookingProfile';
import { localFinancialAppProfileEnabled } from './localFinancialAppProfile';

/** Versioned native profiles; older booking profiles retain v6 and closed lifecycle controls. */
export function bookingLifecycleProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  if (localFinancialAppProfileEnabled(env, site)) return true;
  return (
    [
      policy.lifecycleCandidate,
      policy.lifecycleProduction,
      policy.filesCandidate,
      policy.filesProduction,
      policy.costsCandidate,
      policy.costsProduction,
      policy.tripLifecycleCandidate,
      policy.tripLifecycleProduction,
      policy.tripGovernanceCandidate,
      policy.tripGovernanceProduction,
    ].includes(env[policy.field] as string) && completeBookingProfileEnabled(env, site)
  );
}
