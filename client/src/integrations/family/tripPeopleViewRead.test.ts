import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { peopleView, peopleScope as scope } from '../../../tests/helpers/familyTripPeople';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { setForcedOffline } from '../../sync/networkMode';
import { FamilyFrontendRepository, familyReaders } from './repository';
import { createTripPeopleViewReader } from './tripPeopleRead';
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
it('returns complete UUID people and decimal revision without presentation projection', async () => {
  const value = await createTripPeopleViewReader(repo, { auth: auth as never, rpc })(scope.trip_id);
  expect(value).toEqual(peopleView());
  expect(value.revision).toBe('9007199254740993');
  expect(rpc).toHaveBeenCalledExactlyOnceWith(scope.trip_id);
});
it('refuses a raw management read after its layer changes', async () => {
  rpc.mockImplementation(async () => {
    repo.setLayer(scope.trip_id, 'myDraft');
    return peopleView();
  });
  await expect(createTripPeopleViewReader(repo, { auth: auth as never, rpc })(scope.trip_id)).rejects.toThrow();
});
