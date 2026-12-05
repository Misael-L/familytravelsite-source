import policy from '../../../corePrimaryProfiles.json';
import { primaryCoreMode } from './corePrimaryProfile';
/** Complete booking profiles share one exact source/site and observed-command boundary. */
export function completeBookingProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return (
    [policy.bookingCandidate, policy.bookingProduction, policy.lifecycleCandidate, policy.lifecycleProduction, policy.filesCandidate, policy.filesProduction].includes(
      env[policy.field] as string
    ) && primaryCoreMode(env, site) === 'write'
  );
}
