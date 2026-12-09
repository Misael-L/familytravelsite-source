import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from './legacy/data/supabase/auth';
import * as membership from './legacy/data/supabase/membership';
import * as avatars from './legacy/data/supabase/personAvatars';
import { useAuthStore } from './legacy/store/authStore';
import { isAuthed, setAuthed } from './legacy/sync/authGate';
vi.mock('./legacy/api/websocket', () => ({ connect: vi.fn(), disconnect: vi.fn() }));
const original = useAuthStore.getState();
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const user = id(1),
  person = id(2),
  family = id(3);
const pending: Promise<void>[] = [],
  releases: (() => void)[] = [];
function session(owner = user): Session {
  return {
    user: { id: owner, email: 'fixture@example.invalid', user_metadata: {}, created_at: '2026-01-01' },
  } as Session;
}
function snapshot(overrides: Partial<membership.MembershipSnapshot> = {}): membership.MembershipSnapshot {
  return {
    isSuperAdmin: false,
    role: 'patriarch',
    familyId: family,
    personId: person,
    membershipStatus: 'active',
    personLinked: true,
    hasVerifiedTotp: true,
    reviewerMfaRequired: true,
    gate: 'ok',
    bootstrap: null,
    ...overrides,
  };
}
function delayed() {
  let resolve!: (value: membership.MembershipSnapshot) => void;
  const promise = new Promise<membership.MembershipSnapshot>((done) => {
    resolve = done;
  });
  releases.push(() => resolve(snapshot()));
  return { promise, resolve };
}
function load() {
  const task = useAuthStore.getState().loadUser({ silent: true });
  pending.push(task);
  return task;
}
beforeEach(() => {
  vi.stubEnv('VITE_DATA_PLANE', 'supabase');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://fixture.invalid');
  useAuthStore.setState(
    {
      ...original,
      isAuthenticated: true,
      authUserId: user,
      familyId: family,
      personId: person,
      authGate: null,
      authCheckFailed: false,
      user: { id: 0 } as never,
    },
    true
  );
  setAuthed(false);
  vi.spyOn(auth, 'getSupabaseSession').mockResolvedValue(session());
  vi.spyOn(auth, 'signOutSupabase').mockResolvedValue();
  vi.spyOn(avatars, 'resolveCurrentPersonAvatarUrl').mockResolvedValue(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  for (const release of releases.splice(0)) release();
  await Promise.allSettled(pending.splice(0));
  useAuthStore.setState(original, true);
  setAuthed(false);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
describe('concurrent current Family startup validation', () => {
  it('never resolves an overlapping startup before current membership is validated', async () => {
    const first = delayed(),
      second = delayed();
    const read = vi
      .spyOn(membership, 'loadMembershipSnapshot')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const opening = load();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    const overlapping = load();
    await new Promise((done) => setTimeout(done, 0));
    first.resolve(snapshot());
    await opening;
    expect(useAuthStore.getState().authGate).toBe('ok');
    expect(useAuthStore.getState().authCheckFailed).toBe(false);
    await overlapping;
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('shares failure and permits a fresh explicit retry', async () => {
    const read = vi.spyOn(membership, 'loadMembershipSnapshot').mockRejectedValue(Error('Unavailable'));
    await Promise.all([load(), load()]);
    expect(useAuthStore.getState().authCheckFailed).toBe(true);
    expect(useAuthStore.getState().authGate).toBeNull();
    read.mockResolvedValue(snapshot());
    await load();
    expect(useAuthStore.getState().authCheckFailed).toBe(false);
    expect(useAuthStore.getState().authGate).toBe('ok');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('does not join or publish an old load after logout and a new account', async () => {
    const old = delayed();
    const read = vi
      .spyOn(membership, 'loadMembershipSnapshot')
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue(snapshot({ personId: id(12) }));
    const opening = load();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await useAuthStore.getState().logout();
    vi.mocked(auth.getSupabaseSession).mockResolvedValue(session(id(11)));
    useAuthStore.setState({ isAuthenticated: true, authUserId: id(11), personId: id(12), familyId: family });
    await load();
    old.resolve(snapshot());
    await opening;
    expect(useAuthStore.getState().authUserId).toBe(id(11));
    expect(useAuthStore.getState().personId).toBe(id(12));
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('never reopens sync from a validation that finishes after logout', async () => {
    const old = delayed();
    const read = vi.spyOn(membership, 'loadMembershipSnapshot').mockReturnValue(old.promise);
    const opening = load();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await useAuthStore.getState().logout();
    old.resolve(snapshot());
    await opening;
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().authGate).toBeNull();
    expect(isAuthed()).toBe(false);
  });
  it('cannot activate an old source when no replacement load has started', async () => {
    const old = delayed();
    const read = vi.spyOn(membership, 'loadMembershipSnapshot').mockReturnValue(old.promise);
    const opening = load();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    vi.stubEnv('VITE_SUPABASE_URL', 'https://other.invalid');
    old.resolve(snapshot());
    await opening;
    expect(useAuthStore.getState().authGate).toBeNull();
    expect(isAuthed()).toBe(false);
  });
  it('does not reuse validation from a different data source', async () => {
    const old = delayed();
    const read = vi
      .spyOn(membership, 'loadMembershipSnapshot')
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue(snapshot({ gate: 'suspended' }));
    const opening = load();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    vi.stubEnv('VITE_SUPABASE_URL', 'https://other.invalid');
    await load();
    old.resolve(snapshot());
    await opening;
    expect(useAuthStore.getState().authGate).toBe('suspended');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it.each(['mfa_challenge', 'suspended'] as const)('preserves the current %s refusal for all callers', async (gate) => {
    const read = vi.spyOn(membership, 'loadMembershipSnapshot').mockResolvedValue(snapshot({ gate }));
    await Promise.all([load(), load()]);
    expect(useAuthStore.getState().authGate).toBe(gate);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
