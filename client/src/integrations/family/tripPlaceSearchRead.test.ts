import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { setAuthed } from '../../sync/authGate';
import { setForcedOffline } from '../../sync/networkMode';
import { FamilyFrontendRepository, familyReaders } from './repository';
import { createTripPlaceSearchReader } from './tripPlaceSearchRead';
const provider = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', client: {} }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
const id = (n: number) => `ac328000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = { version: 1 as const, family_id: id(1), user_id: id(2), person_id: id(3), session_id: id(4) };
const actor = {
  userId: scope.user_id,
  familyId: scope.family_id,
  personId: scope.person_id,
  user: { username: 'Reader', email: 'reader@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
};
let repo: FamilyFrontendRepository;
let auth = vi.fn(async () => ({ user_id: scope.user_id, session_id: scope.session_id }));
const packet = () => ({
  format: 'family.trip-place-search.v1',
  scope: { ...scope },
  query: 'Café',
  complete: true,
  count: 1,
  matches: [{ trip_id: id(5), places: ['Café retained'] }],
});
let rpc = vi.fn(async (_family: string, _query: string, _signal?: AbortSignal): Promise<unknown> => packet());
beforeEach(async () => {
  await resetOfflineTestDatabase();
  setAuthed(true);
  setForcedOffline(false);
  provider.source = 'http://127.0.0.1:58071';
  provider.client = {};
  vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', 'local-read-v1');
  repo = new FamilyFrontendRepository(
    async () => actor,
    familyReaders,
    () => ({ source: provider.source, userId: actor.userId, familyId: actor.familyId, personId: actor.personId })
  );
  await repo.session();
  auth = vi.fn(async () => ({ user_id: scope.user_id, session_id: scope.session_id }));
  rpc = vi.fn(async () => packet());
});
afterEach(() => {
  vi.unstubAllEnvs();
  setForcedOffline(false);
});
const reader = () => createTripPlaceSearchReader(repo, { auth: auth as never, rpc });
it('normalizes input, validates the full scope and maps canonical Trip identity', async () => {
  const result = await reader()('  Café  ');
  expect(result.matches[0].places).toEqual(['Café retained']);
  expect(repo.knownViews()?.ids.uuid('trip', result.matches[0].trip_id)).toBe(id(5));
  expect(rpc).toHaveBeenCalledExactlyOnceWith(scope.family_id, 'Café', undefined);
});
it.each(['profile', 'source', 'offline', 'aborted', 'query'])('refuses %s before the RPC', async (kind) => {
  const controller = new AbortController();
  if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', '');
  if (kind === 'source') provider.source = 'https://foreign.invalid';
  if (kind === 'offline') setForcedOffline(true);
  if (kind === 'aborted') controller.abort();
  await expect(reader()(kind === 'query' ? 'x' : 'Café', controller.signal)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it.each(['source', 'client', 'actor', 'session', 'private-session', 'profile', 'abort', 'offline'])(
  'discards a late result after %s changes',
  async (kind) => {
    const controller = new AbortController();
    rpc.mockImplementation(async () => {
      if (kind === 'source') provider.source += '/changed';
      if (kind === 'client') provider.client = {};
      if (kind === 'actor') repo.clear();
      if (kind === 'session') auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
      if (kind === 'private-session') invalidateOfflineSession();
      if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', '');
      if (kind === 'abort') controller.abort();
      if (kind === 'offline') setForcedOffline(true);
      return packet();
    });
    await expect(reader()('Café', controller.signal)).rejects.toThrow();
  }
);
it('preserves refusal instead of substituting empty or legacy data', async () => {
  rpc.mockRejectedValue(Error('Current membership refused'));
  await expect(reader()('Café')).rejects.toThrow('Current membership refused');
});
it('routes /trips/search before treating search as a Trip ID', async () => {
  const abortSignal = vi.fn().mockReturnValue(Promise.resolve({ data: packet(), error: null }));
  provider.client = { rpc: vi.fn(() => ({ abortSignal })) };
  auth.mockClear();
  vi.spyOn(await import('@family/backend/supabase/stayRpc'), 'stayAuthIdentity').mockImplementation(auth as never);
  const { createFamilyApplicationHandler } = await import('./applicationHandler');
  const controller = new AbortController();
  const result = (await createFamilyApplicationHandler(repo)({
    method: 'GET',
    pathname: '/trips/search',
    query: new URLSearchParams({ q: 'Café' }),
    body: undefined,
    signal: controller.signal,
  })) as { matches: unknown[] };
  expect(result.matches).toHaveLength(1);
  expect(abortSignal).toHaveBeenCalledExactlyOnceWith(controller.signal);
});
