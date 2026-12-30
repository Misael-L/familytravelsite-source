import policy from '../../../corePrimaryProfiles.json';
import { primaryCoreMode } from './corePrimaryProfile';
/** Complete planner profiles retain the exact source/site and command boundaries. */
export function completePlannerProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return (
    [
      policy.plannerCandidate,
      policy.plannerProduction,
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
