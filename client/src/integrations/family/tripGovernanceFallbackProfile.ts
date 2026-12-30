import policy from '../../../corePrimaryProfiles.json';
import { primaryCoreMode } from './corePrimaryProfile';

/** Separate recovery cohort. It never enables a complete writer capability. */
export function tripGovernanceFallbackSelected(env: Record<string, unknown> = import.meta.env): boolean {
  return env[policy.field] === policy.tripGovernanceFallback;
}
export function tripGovernanceFallbackQualified(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return tripGovernanceFallbackSelected(env) && primaryCoreMode(env, site) === 'read';
}
