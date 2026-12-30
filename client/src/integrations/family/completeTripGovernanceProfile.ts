import policy from '../../../corePrimaryProfiles.json';
import { completeCostsProfileEnabled, completeCostsSourceEnabled } from './completeCostsProfile';
import { tripGovernanceFallbackSelected } from './tripGovernanceFallbackProfile';

/** Configuration selects the reviewed web cohort; it grants no database authority.
 * Older cohorts and local fixtures keep their own source/site qualification. */
export function tripGovernanceHostedProfileSelected(env: Record<string, unknown> = import.meta.env): boolean {
  return [policy.tripGovernanceCandidate, policy.tripGovernanceProduction].includes(String(env[policy.field]));
}
export function completeTripGovernanceProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return tripGovernanceHostedProfileSelected(env) && completeCostsProfileEnabled(env, site);
}
export function tripGovernanceQualificationEnabled(local: () => boolean): boolean {
  if (tripGovernanceFallbackSelected()) return false;
  return tripGovernanceHostedProfileSelected() ? completeTripGovernanceProfileEnabled() : local();
}
export function tripGovernanceSourceEnabled(source: unknown): boolean {
  return completeTripGovernanceProfileEnabled() && completeCostsSourceEnabled(source);
}
