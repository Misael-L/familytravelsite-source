import policy from '../../../corePrimaryProfiles.json';
import { primaryCoreMode } from './corePrimaryProfile';
import { localFinancialAppProfileEnabled } from './localFinancialAppProfile';
/** Complete booking profiles share one exact source/site and observed-command boundary. */
export function completeBookingProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  if (localFinancialAppProfileEnabled(env, site)) return true;
  return (
    [
      policy.bookingCandidate,
      policy.bookingProduction,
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
    ].includes(env[policy.field] as string) && primaryCoreMode(env, site) === 'write'
  );
}
