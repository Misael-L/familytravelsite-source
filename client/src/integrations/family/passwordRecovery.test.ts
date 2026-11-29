import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from './legacy/data/supabase/auth';
import { updateFamilyRecoveredPassword } from './passwordRecovery';
import { familyAuthStore } from './repository';

const user = '10000000-0000-4000-8000-000000000001',
  sid = '10000000-0000-4000-8000-000000000002';
function session(id = user, sessionId = sid, expires = Date.now() / 1000 + 3600): Session {
  return {
    user: { id },
    access_token: 'header.' + btoa(JSON.stringify({ sub: id, session_id: sessionId, exp: expires })) + '.signature',
  } as Session;
}
let current: Session | null;
let event: ((name: string, value: Session | null) => void) | undefined;
const unsubscribe = vi.fn();
const original = familyAuthStore.getState();
beforeEach(() => {
  current = session();
  event = undefined;
  unsubscribe.mockReset();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://auth-fixture.invalid');
  vi.spyOn(auth, 'getSupabaseSession').mockImplementation(async () => current);
  vi.spyOn(auth, 'onSupabaseAuthStateChange').mockImplementation((callback) => {
    event = callback;
    return { data: { subscription: { unsubscribe } } };
  });
  vi.spyOn(auth, 'updateRecoveredPassword').mockResolvedValue();
});
afterEach(() => {
  familyAuthStore.setState(original, true);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

describe('password recovery Auth session continuity', () => {
  it('allows the initial Family projection to finish while its password update is in flight', async () => {
    const wait = deferred();
    vi.mocked(auth.updateRecoveredPassword).mockReturnValue(wait.promise);
    const pending = updateFamilyRecoveredPassword('Synthetic-pass-42!');
    await vi.waitFor(() => expect(auth.updateRecoveredPassword).toHaveBeenCalledOnce());
    familyAuthStore.setState({
      isAuthenticated: true,
      authUserId: user,
      familyId: sid,
      personId: user,
      authGate: 'ok',
    });
    event?.('USER_UPDATED', current);
    wait.resolve();
    await expect(pending).resolves.toBeUndefined();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it.each(['account', 'session', 'logout', 'source', 'silent-session'])(
    'does not publish completion after %s retirement',
    async (kind) => {
      const wait = deferred();
      vi.mocked(auth.updateRecoveredPassword).mockReturnValue(wait.promise);
      const pending = updateFamilyRecoveredPassword('Synthetic-pass-42!');
      const denied = expect(pending).rejects.toMatchObject({ status: 409, code: 'stale_auth_session' });
      await vi.waitFor(() => expect(auth.updateRecoveredPassword).toHaveBeenCalledOnce());
      if (kind === 'source') vi.stubEnv('VITE_SUPABASE_URL', 'https://other.invalid');
      else if (kind === 'logout') {
        current = null;
        event?.('SIGNED_OUT', null);
      } else {
        current = kind === 'account' ? session(sid, user) : session(user, user);
        if (kind !== 'silent-session') event?.('SIGNED_IN', current);
      }
      wait.resolve();
      await denied;
      expect(unsubscribe).toHaveBeenCalledOnce();
    }
  );
  it('remembers an account A/B/A switch even if the original session is restored', async () => {
    const wait = deferred();
    vi.mocked(auth.updateRecoveredPassword).mockReturnValue(wait.promise);
    const pending = updateFamilyRecoveredPassword('Synthetic-pass-42!');
    const denied = expect(pending).rejects.toMatchObject({ code: 'stale_auth_session' });
    await vi.waitFor(() => expect(auth.updateRecoveredPassword).toHaveBeenCalledOnce());
    event?.('SIGNED_IN', session(sid, user));
    event?.('SIGNED_IN', current);
    wait.resolve();
    await denied;
  });
  it('allows a refreshed token for the same real Auth session', async () => {
    vi.mocked(auth.updateRecoveredPassword).mockImplementation(async () => {
      current = session(user, sid, Date.now() / 1000 + 7200);
      event?.('TOKEN_REFRESHED', current);
    });
    await expect(updateFamilyRecoveredPassword('Synthetic-pass-42!')).resolves.toBeUndefined();
  });
  it('refuses a changed session before dispatch', async () => {
    vi.mocked(auth.getSupabaseSession).mockResolvedValueOnce(session()).mockResolvedValue(session(user, user));
    await expect(updateFamilyRecoveredPassword('Synthetic-pass-42!')).rejects.toMatchObject({
      code: 'stale_auth_session',
    });
    expect(auth.updateRecoveredPassword).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it.each([null, session(user, sid, 1), { ...session(), access_token: 'malformed' }])(
    'requires a live SDK session',
    async (value) => {
      current = value;
      await expect(updateFamilyRecoveredPassword('Synthetic-pass-42!')).rejects.toMatchObject({ status: 401 });
      expect(auth.updateRecoveredPassword).not.toHaveBeenCalled();
    }
  );
  it('keeps the backend failure while the Auth session remains current', async () => {
    const error = new auth.PasswordChangeError('update_failed');
    vi.mocked(auth.updateRecoveredPassword).mockRejectedValue(error);
    await expect(updateFamilyRecoveredPassword('Synthetic-pass-42!')).rejects.toBe(error);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it('preserves short-password validation before reading a session', async () => {
    await expect(updateFamilyRecoveredPassword('short')).rejects.toMatchObject({ code: 'too_short' });
    expect(auth.getSupabaseSession).not.toHaveBeenCalled();
  });
});
