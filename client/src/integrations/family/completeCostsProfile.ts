import policy from '../../../corePrimaryProfiles.json';
import { isNativeApp } from '../../native/platform';
import { primaryCoreMode } from './corePrimaryProfile';

function costsProfileSelected(profile: unknown): boolean {
  return [
    policy.costsCandidate,
    policy.costsProduction,
    policy.tripLifecycleCandidate,
    policy.tripLifecycleProduction,
    policy.tripGovernanceCandidate,
    policy.tripGovernanceProduction,
    policy.tripGovernanceFallback,
  ].includes(String(profile));
}

/** Source/site-bound web cohorts; SQL scope, feature rollout and permission checks still apply. */
export function completeCostsProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return (
    !isNativeApp() &&
    !env.VITE_FAMILY_LOCAL_APP_PROFILE &&
    costsProfileSelected(env[policy.field]) &&
    primaryCoreMode(env, site) === 'write'
  );
}
/** Bind retained upload work to this web profile's exact configured backend. */
export function completeCostsSourceEnabled(
  source: unknown,
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return completeCostsProfileEnabled(env, site) && source === env.VITE_SUPABASE_URL;
}

/** Additional source fence after FX qualification; a hosted cohort never falls back to loopback work. */
export function costsUploadSourceMatches(
  source: unknown,
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return costsProfileSelected(env[policy.field])
    ? completeCostsSourceEnabled(source, env, site)
    : source === 'http://127.0.0.1:58071';
}

/** Select the new cohort exclusively, so invalid/mixed candidate settings cannot use a legacy gate. */
export function costsQualificationEnabled(localQualification: () => boolean): boolean {
  return costsProfileSelected(import.meta.env[policy.field]) ? completeCostsProfileEnabled() : localQualification();
}
