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
const env = {
  VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_FAMILY_LOCAL_APP_PROFILE: 'expense-receipts-v1', VITE_FAMILY_CORE_WRITER_PROFILE: '',
  VITE_FAMILY_OFFLINE_READ_QUALIFICATION: '', VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION: 'local-original-v1',
};
const owner = {format: 'family.native-owner.v1' as const, source: env.VITE_SUPABASE_URL,
  user_id: 'd2670000-0000-4000-8000-000000000001', family_id: 'd2670000-0000-4000-8000-000000000002',
  person_id: 'd2670000-0000-4000-8000-000000000003', native_user: 267};
let release = () => {};
beforeEach(async () => {
  resetAllStores(); _resetNetworkMode(); await resetOfflineTestDatabase();
  for (const [key,value] of Object.entries(env)) vi.stubEnv(key,value);
  vi.stubGlobal('location',{origin:'http://127.0.0.1:35000'});
  familyAuthStore.setState({isAuthenticated:true,authUserId:owner.user_id,familyId:owner.family_id,
    personId:owner.person_id,authGate:'ok',authCheckFailed:false});
  setAuthed(true);
});
afterEach(async () => {
  release(); release=()=>{}; setAuthed(false); vi.unstubAllEnvs(); vi.unstubAllGlobals();
  await resetOfflineTestDatabase();
});
function install(){release=installFamilyNativeSourceOwnership();const p=currentSourcePolicy();if(!p)throw Error('No selected ownership');return p;}
it('installs ownership but cannot select a database before real bootstrap acceptance',async()=>{
  const p=install();await expect(p.select(owner.native_user)).rejects.toThrow();
});
it('binds the immutable real owner only after acceptance and retires it on identity drift',async()=>{
  const p=install();acceptNativeSourceOwner(owner,captureFamilyActor());await reopenForUser(owner.native_user);
  expect(offlineSourceOwner()).toEqual(owner);const binding=await p.select(owner.native_user);
  expect(binding.initialize()).toBe(true);expect(binding.writable()).toBe(true);
  familyAuthStore.setState({personId:'d2670000-0000-4000-8000-000000000004'});
  expect(binding.current()).toBe(false);expect(binding.writable()).toBe(false);
  await expect(p.select(owner.native_user)).rejects.toThrow();
});
it('rejects the wrong native account, a stale bootstrap and offline initialization',async()=>{
  const p=install();await expect(p.select(999)).rejects.toThrow();
  const actor=captureFamilyActor();familyAuthStore.setState({authGate:'mfa_challenge'});
  expect(()=>acceptNativeSourceOwner(owner,actor)).toThrow();
  familyAuthStore.setState({authGate:'ok'});acceptNativeSourceOwner(owner,captureFamilyActor());
  const binding=await p.select(owner.native_user);setForcedOffline(true);expect(binding.initialize()).toBe(false);
});
it.each(['VITE_FAMILY_LOCAL_APP_PROFILE','VITE_FAMILY_EXPENSE_READ_QUALIFICATION',
 'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION','VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION',
 'VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION'])('missing %s does not install native ownership',key=>{
  vi.stubEnv(key,'');release=installFamilyNativeSourceOwnership();expect(currentSourcePolicy()).toBeNull();
});
it('a hosted website cannot select this loopback-only owner profile',()=>{
  vi.stubGlobal('location',{origin:'https://familytravelsite.lmisael0721.workers.dev'});
  release=installFamilyNativeSourceOwnership();expect(currentSourcePolicy()).toBeNull();
});
