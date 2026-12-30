import policy from '../../../corePrimaryProfiles.json';
import { completeCostsProfileEnabled } from './completeCostsProfile';
/** Versioned web cohorts coordinate observed lifecycle commands and retain export18 compatibility. */
export function tripLifecycleHostedProfileSelected(env: Record<string, unknown> = import.meta.env) {
  return [
    policy.tripLifecycleCandidate,
    policy.tripLifecycleProduction,
    policy.tripGovernanceCandidate,
    policy.tripGovernanceProduction,
  ].includes(String(env[policy.field]));
}
export function completeTripLifecycleProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
) {
  return tripLifecycleHostedProfileSelected(env) && completeCostsProfileEnabled(env, site);
}
