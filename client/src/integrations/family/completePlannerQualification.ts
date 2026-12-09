import { localFinancialAppProfileEnabled } from './localFinancialAppProfile';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { getSupabaseUrl } from './legacy/data/supabase/env';
/** Owned loopback or the separately bound primary candidate; never a default profile change. */
export function completePlannerQualificationEnabled(
  env: Record<string, unknown> = import.meta.env,
  site = globalThis.location?.origin
) {
  if (localFinancialAppProfileEnabled(env, site) || completePlannerProfileEnabled(env, site)) return true;
  if (
    env.VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION !== 'local-complete-v1' ||
    env.VITE_DATA_PLANE !== 'supabase' ||
    env.VITE_FAMILY_CORE_WRITER_PROFILE
  )
    return false;
  try {
    const api = new URL(getSupabaseUrl()),
      page = new URL(site ?? '');
    return (
      loopback(api) &&
      Number(api.port) >= 59840 &&
      Number(api.port) <= 59950 &&
      api.pathname === '/' &&
      !api.search &&
      !api.hash &&
      loopback(page) &&
      Number(page.port) >= 1024
    );
  } catch {
    return false;
  }
}
function loopback(url: URL) {
  return url.protocol === 'http:' && url.hostname === '127.0.0.1' && !url.username && !url.password;
}
