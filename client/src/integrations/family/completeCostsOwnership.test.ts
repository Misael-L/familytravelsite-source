import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { offlineSourceOwner, reopenForUser } from '../../db/offlineDb';
import { currentSourcePolicy } from '../../db/sourceDatabase';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureFamilyActor } from './actorContext';
import { acceptNativeSourceOwner, installFamilyNativeSourceOwnership } from './nativeSourceOwnership';
import { familyAuthStore } from './repository';
vi.mock('../../../corePrimaryProfiles.json', async (original) => {
  const { default: actual } = await original<{ default: Record<string, string> }>();
  return {
    default: {
      ...actual,
      originSha256: 'a1540b191966ecfda795d4b45fb8b14bb01b2129ca977afdc8062d365b07c4ad',
      previewSiteSha256: '981b6ce1fae9c1e3cc462f8c90a080651f4368f050473bbf4256685d63329fde',
      productionSiteSha256: 'b9c77cb813ca8d1ea1fa06a1fdfa3c55e1dee40349089d413bb0c0a1572988d6',
    },
  };
});
const source = ['https://costs-profile-fixture', '.supabase', '.co'].join('');
const owner = {
  format: 'family.native-owner.v1' as const,
  source,
  user_id: 'd3030000-0000-4000-8000-000000000001',
  family_id: 'd3030000-0000-4000-8000-000000000002',
  person_id: 'd3030000-0000-4000-8000-000000000003',
  native_user: 303,
};
let release = () => {};
beforeEach(async () => {
  resetAllStores();
  _resetNetworkMode();
  await resetOfflineTestDatabase();
  vi.stubEnv('VITE_DATA_PLANE', 'supabase');
  vi.stubEnv('VITE_SUPABASE_URL', source);
  vi.stubEnv('VITE_FAMILY_CORE_WRITER_PROFILE', 'primary-complete-costs-candidate-v1');
  vi.stubGlobal('location', { origin: 'https://costs-profile.example.invalid' });
  familyAuthStore.setState({
    isAuthenticated: true,
    authUserId: owner.user_id,
    familyId: owner.family_id,
    personId: owner.person_id,
    authGate: 'ok',
    authCheckFailed: false,
  });
  setAuthed(true);
});
afterEach(async () => {
  release();
  release = () => {};
  setAuthed(false);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await resetOfflineTestDatabase();
});
it.each([
  ['primary-complete-costs-candidate-v1', 'https://costs-profile.example.invalid'],
  ['primary-complete-costs-production-v1', 'https://costs-production.example.invalid'],
])('opens source-bound IDB and retires changed identity in %s', async (profile, site) => {
  vi.stubEnv('VITE_FAMILY_CORE_WRITER_PROFILE', profile);
  vi.stubGlobal('location', { origin: site });
  release = installFamilyNativeSourceOwnership();
  const policy = currentSourcePolicy();
  expect(policy).not.toBeNull();
  if (!policy) throw Error('Missing policy');
  await expect(policy.select(owner.native_user)).rejects.toThrow();
  acceptNativeSourceOwner(owner, captureFamilyActor());
  await reopenForUser(owner.native_user);
  expect(offlineSourceOwner()).toEqual(owner);
  const binding = await policy.select(owner.native_user);
  expect(binding.initialize()).toBe(true);
  expect(binding.writable()).toBe(true);
  setForcedOffline(true);
  expect(binding.initialize()).toBe(false);
  setForcedOffline(false);
  familyAuthStore.setState({ personId: 'd3030000-0000-4000-8000-000000000004' });
  expect(binding.current()).toBe(false);
  await expect(policy.select(owner.native_user)).rejects.toThrow();
});
