import policy from '../../../corePrimaryProfiles.json';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';

/** Only the separately selected, source/site-bound Files profile installs the retained ports. */
export function completeFilesProfileEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
): boolean {
  return (
    [policy.filesCandidate, policy.filesProduction].includes(env[policy.field] as string) &&
    bookingLifecycleProfileEnabled(env, site)
  );
}
