import policy from '../../../corePrimaryProfiles.json';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { localFinancialAppProfileEnabled } from './localFinancialAppProfile';

/** Only the separately selected, source/site-bound Files profile installs the retained ports. */
export function completeFilesProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  if (localFinancialAppProfileEnabled(env, site)) return true;
  return (
    [
      policy.filesCandidate,
      policy.filesProduction,
      policy.costsCandidate,
      policy.costsProduction,
      policy.tripLifecycleCandidate,
      policy.tripLifecycleProduction,
      policy.tripGovernanceCandidate,
      policy.tripGovernanceProduction,
    ].includes(env[policy.field] as string) && bookingLifecycleProfileEnabled(env, site)
  );
}
