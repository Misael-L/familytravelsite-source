import type { Session } from '@supabase/supabase-js';
import { FamilyApiError } from './errors';
import * as auth from './legacy/data/supabase/auth';
import { getSupabaseUrl } from './legacy/data/supabase/env';

// Local continuity only. GoTrue validates the JWT and authorizes the update.
// A Family/Person projection can finish loading without changing this session.
function sessionIdentity(session: Session | null): string | null {
  try {
    if (!session?.user.id) return null;
    const part = session.access_token.split('.');
    if (part.length !== 3) return null;
    const payload = JSON.parse(atob(part[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (
      payload.sub !== session.user.id ||
      typeof payload.session_id !== 'string' ||
      !payload.session_id ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() / 1000
    )
      return null;
    return JSON.stringify([session.user.id, payload.session_id]);
  } catch {
    return null;
  }
}

export async function updateFamilyRecoveredPassword(password: string): Promise<void> {
  if (password.length < 8) throw new auth.PasswordChangeError('too_short');
  const source = getSupabaseUrl();
  const identity = sessionIdentity(await auth.getSupabaseSession());
  if (!identity) throw new FamilyApiError(401, 'session_required', 'Open a valid password link before continuing.');
  let retired = false;
  const subscription = auth.onSupabaseAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || sessionIdentity(session) !== identity) retired = true;
  }).data.subscription;
  const assertCurrent = () => {
    if (retired || getSupabaseUrl() !== source)
      throw new FamilyApiError(409, 'stale_auth_session', 'The sign-in session changed. Reopen your password link.');
  };
  const validateCurrent = async () => {
    assertCurrent();
    const current = sessionIdentity(await auth.getSupabaseSession());
    assertCurrent();
    if (current !== identity) {
      retired = true;
      assertCurrent();
    }
  };
  try {
    await validateCurrent();
    try {
      await auth.updateRecoveredPassword(password);
    } catch (error) {
      await validateCurrent();
      throw error;
    }
    await validateCurrent();
  } finally {
    subscription.unsubscribe();
  }
}
