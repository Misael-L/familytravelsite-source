import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { createFamilySettlementReader } from './settlementRead';
const config = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  auth: vi.fn(),
  rpc: vi.fn(),
  client: {} as any,
  native: false,
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => config.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => config.native }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, current: any, sid: string;
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  config.source = 'http://127.0.0.1:58071';
  config.native = false;
  current = structuredClone(wire.cohorts.after_quick.snapshot);
  sid = current.scope.session_id;
  vi.stubEnv('VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION', 'local-complete-v1');
  const s = current.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: config.source,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27502,
  });
  await fixture.repo.views();
  config.auth.mockReset().mockImplementation(async () => ({ user_id: current.scope.user_id, session_id: sid }));
  config.rpc.mockReset().mockImplementation(async () => ({ data: structuredClone(current), error: null }));
  config.client = { rpc: config.rpc };
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await resetOfflineTestDatabase();
});
it.each(Object.keys(wire.cohorts))(
  'retains the full %s cohort through one typed RPC without numeric display conversion',
  async (key) => {
    current = structuredClone((wire.cohorts as any)[key].snapshot);
    sid = current.scope.session_id;
    const s = current.scope;
    await fixture.switchTo({
      format: 'family.native-owner.v1',
      source: config.source,
      user_id: s.user_id,
      person_id: s.person_id,
      family_id: s.family_id,
      native_user: 27502,
    });
    await fixture.repo.views();
    const read = await createFamilySettlementReader(fixture.repo)(current.scope.trip_id);
    expect(read.settlement).toEqual(current);
    expect(read.snapshot).toEqual(current.expenses);
    await read.fence();
    expect(config.rpc).toHaveBeenCalledTimes(1);
    expect(config.rpc.mock.calls[0][0]).toBe('get_family_settlement_snapshot_v1');
  }
);
it('continues reading when new-write qualification closes', async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  vi.stubEnv('VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION', '');
  expect((await createFamilySettlementReader(fixture.repo)(current.scope.trip_id)).settlement).toEqual(current);
});
it('refuses closed qualification before Auth or RPC', async () => {
  vi.stubEnv('VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION', '');
  await expect(createFamilySettlementReader(fixture.repo)(current.scope.trip_id)).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  expect(config.auth).not.toHaveBeenCalled();
});
it.each(['source', 'session', 'Trip', 'layer', 'owner', 'abort', 'surface', 'partial', 'old-format'] as const)(
  'refuses changed %s without an older-read fallback',
  async (kind) => {
    const controller = new AbortController();
    config.rpc.mockImplementationOnce(async () => {
      if (kind === 'source') config.source = 'https://other.invalid';
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'Trip') useTripStore.setState({ trip: { id: 999 } as never });
      if (kind === 'layer') fixture.repo.setLayer(current.scope.trip_id, 'myDraft');
      if (kind === 'owner') invalidateOfflineSession();
      if (kind === 'abort') controller.abort();
      if (kind === 'surface') config.native = true;
      const bad = structuredClone(current);
      if (kind === 'partial') bad.payment_count++;
      if (kind === 'old-format') return { data: bad.expenses, error: null };
      return { data: bad, error: null };
    });
    await expect(
      createFamilySettlementReader(fixture.repo)(current.scope.trip_id, controller.signal)
    ).rejects.toThrow();
    expect(config.rpc).toHaveBeenCalledTimes(1);
  }
);
