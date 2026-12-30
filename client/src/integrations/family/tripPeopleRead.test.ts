import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { peopleView, peopleScope as scope } from '../../../tests/helpers/familyTripPeople';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { setForcedOffline } from '../../sync/networkMode';
import { FamilyFrontendRepository, familyReaders } from './repository';
import { createTripPeopleReader } from './tripPeopleRead';
const fixture = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071' }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => fixture.source }));
vi.mock('@family/backend/supabase/client', () => ({
  getSupabaseBrowserClient: () => ({
    rpc: async (_name: string, args: { p_trip_id: string }) => ({ data: await rpc(args.p_trip_id), error: null }),
  }),
}));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => auth() }));
let repo: FamilyFrontendRepository;
let auth: ReturnType<typeof vi.fn<() => Promise<{ user_id: string; session_id: string }>>>;
let rpc: ReturnType<typeof vi.fn<(trip: string) => Promise<unknown>>>;
const actor = {
  userId: scope.user_id,
  familyId: scope.family_id,
  personId: scope.person_id,
  user: { username: 'Reader', email: 'reader@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
};
beforeEach(async () => {
  await resetOfflineTestDatabase();
  setAuthed(true);
  setForcedOffline(false);
  fixture.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  useTripStore.setState({ trip: null });
  repo = new FamilyFrontendRepository(
    async () => actor,
    familyReaders,
    () => ({ source: fixture.source, userId: actor.userId, familyId: actor.familyId, personId: actor.personId })
  );
  await repo.session();
  auth = vi.fn(async () => ({ user_id: scope.user_id, session_id: scope.session_id }));
  rpc = vi.fn(async (_trip: string): Promise<unknown> => peopleView());
});
afterEach(() => {
  vi.unstubAllEnvs();
  setForcedOffline(false);
});
const reader = () => createTripPeopleReader(repo, { auth: auth as never, rpc });
it('publishes active choices, retained history and directory in the original session', async () => {
  const result = await reader()(scope.trip_id);
  expect(result.members).toHaveLength(2);
  expect(result.members.filter((v) => v.selectable)).toHaveLength(1);
  expect(result.directory).toHaveLength(2);
  expect(result.owner?.selectable).toBe(false);
  expect(rpc).toHaveBeenCalledExactlyOnceWith(scope.trip_id);
});
it.each(['profile', 'source', 'layer', 'session', 'offline'] as const)(
  'refuses %s before requesting private data',
  async (kind) => {
    if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
    if (kind === 'source') fixture.source = 'https://another.invalid';
    if (kind === 'layer') repo.setLayer(scope.trip_id, 'myDraft');
    if (kind === 'session')
      auth.mockResolvedValue({ user_id: scope.user_id, session_id: 'ab320000-0000-4000-8000-000000000099' });
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'session') {
      // A foreign response scope is rejected even if it is the opening local session.
      await expect(reader()(scope.trip_id)).rejects.toThrow();
    } else await expect(reader()(scope.trip_id)).rejects.toThrow();
    if (kind !== 'session') expect(rpc).not.toHaveBeenCalled();
  }
);
it.each(['session', 'source', 'actor', 'profile', 'selection'] as const)(
  'discards a late result after %s changes',
  async (kind) => {
    rpc.mockImplementation(async () => {
      if (kind === 'session')
        auth.mockResolvedValue({ user_id: scope.user_id, session_id: 'ab320000-0000-4000-8000-000000000099' });
      if (kind === 'source') fixture.source = 'http://127.0.0.1:58072';
      if (kind === 'actor') repo.clear();
      if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
      if (kind === 'selection') useTripStore.setState({ trip: { id: 99 } as never });
      return peopleView();
    });
    await expect(reader()(scope.trip_id)).rejects.toThrow();
  }
);
it('keeps the backend refusal and never substitutes table data', async () => {
  rpc.mockRejectedValue(new Error('Current membership refused'));
  await expect(reader()(scope.trip_id)).rejects.toThrow('Current membership refused');
});

it('uses the complete people RPC in the actual Family members route', async () => {
  const result = await repo.members(scope.trip_id);
  if (!('owner' in result)) throw new Error('Complete people route required');
  expect(result.owner).toMatchObject({ selectable: false });
  expect(result.members).toHaveLength(2);
  expect(rpc).toHaveBeenCalledExactlyOnceWith(scope.trip_id);
});

it('refuses an unreviewed selected cohort instead of reading legacy tables', async () => {
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'unreviewed');
  await expect(repo.members(scope.trip_id)).rejects.toMatchObject({ code: 'trip_people_changed' });
  expect(rpc).not.toHaveBeenCalled();
});
