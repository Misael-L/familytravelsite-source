import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, render, screen } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import CostsPanel from '../../components/Budget/CostsPanel';
import { FamilyCostsView } from '../../components/Budget/FamilyCostsView';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { parseRetainedPayment, paymentOriginalQueue } from './paymentOriginal';
import { PlannerBoundaryOwner } from './plannerBoundaryOwner';
import { PlannerCohortReads } from './plannerCohortReads';
import { projectSettlementExpenses } from './settlementProjection';
import { prepareFamilyCosts } from './settlementPublication';
const config = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', auth: vi.fn(), rpc: vi.fn(), client: {} as any }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => config.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('../../components/Budget/useCostsLedger', () => ({
  useCostsLedger: () => {
    throw Error('Legacy ledger fallback');
  },
}));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  reads: PlannerCohortReads,
  boundary: PlannerBoundaryOwner,
  current: any,
  native: number,
  sid: string,
  active: boolean;
const load = vi.fn();
const original = () =>
  parseRetainedPayment({
    format: 'family.settlement-batch-original.v1',
    source_url: config.source,
    command: wire.records.quick_command,
  });
async function bundle() {
  const views = await fixture.repo.views(),
    members = [{ id: views.ids.register('person', current.scope.person_id), username: 'Current traveler' }];
  return {
    trip: {
      id: native,
      family_uuid: current.scope.trip_id,
      family_id: current.scope.family_id,
      currency: current.currency?.currency_code ?? 'USD',
      family_calendar: { trip_revision: current.trip_revision },
    },
    days: [],
    places: [],
    assignments: {},
    dayNotes: {},
    packingItems: [],
    todoItems: [],
    reservations: [],
    familyBookingLifecycle: null,
    familyFileWorkspace: null,
    files: [],
    tags: [],
    categories: [],
    members,
    familyExpenseSnapshot: current.expenses,
    familyCosts: prepareFamilyCosts(current, views, members),
    budgetItems: projectSettlementExpenses(current.expenses, views, []),
  };
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  config.source = 'http://127.0.0.1:58071';
  active = true;
  current = structuredClone(wire.cohorts.after_quick.snapshot);
  sid = current.scope.session_id;
  for (const [k, v] of Object.entries({
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  }))
    vi.stubEnv(k, v);
  const s = current.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: config.source,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27503,
  });
  native = (await fixture.repo.views()).ids.register('trip', s.trip_id);
  config.auth.mockReset().mockImplementation(async () => ({ user_id: s.user_id, session_id: sid }));
  config.rpc.mockReset().mockImplementation(async (name) => {
    if (name === 'get_family_settlement_batch_outcome_v1')
      return { data: { ...wire.records.successor_outcome, current_scope: { ...s, session_id: sid } }, error: null };
    if (name === 'get_family_settlement_snapshot_v1')
      return {
        data: {
          ...current,
          scope: { ...current.scope, session_id: sid },
          expenses: { ...current.expenses, scope: { ...s, session_id: sid } },
        },
        error: null,
      };
    throw Error('Unexpected request ' + name);
  });
  config.client = { rpc: config.rpc };
  boundary = new PlannerBoundaryOwner(fixture.repo, {} as never);
  load.mockReset().mockImplementation(async (_trip, _signal, guard) => {
    await guard.check();
    return bundle();
  });
  reads = new PlannerCohortReads(fixture.repo, {} as never, load as never, {
    boundary,
    payments: true,
    disposed: () => !active,
    source: () => config.source,
    reset: () => {},
    tasks: () => {},
  });
});
afterEach(async () => {
  cleanup();
  reads.cancel();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await resetOfflineTestDatabase();
});
const need = <T,>(v: T | null | undefined): T => {
  if (v == null) throw Error('missing fixture');
  return v;
};
async function recovery() {
  await paymentOriginalQueue.retain(captureWriteSession(), original(), native);
  await expect(reads.load(current.scope.trip_id)).rejects.toThrow();
  return need(need(boundary.getProblem()).taskRecovery);
}
it('normal complete publication drives the real Costs entry without a legacy ledger read', async () => {
  await reads.load(current.scope.trip_id);
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
  expect(boundary.get()?.trip).toBe(current.scope.trip_id);
  render(createElement(CostsPanel, { tripId: native }));
  expect(screen.getByRole('region', { name: 'Trip Costs' })).toBeTruthy();
});
it('cold recovery uses the actual cohort publisher before retiring the original', async () => {
  const recover = await recovery();
  const task = need(await recover.inspect());
  expect(useTripStore.getState().familyCosts).toBeNull();
  expect(await task.check()).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
  expect(boundary.getProblem()).toBeNull();
  expect(boundary.get()?.trip).toBe(current.scope.trip_id);
  expect(need(originalCommandDomains(await offlineDb.syncMeta.get(KEY))).settlement_batches[0].state).toBe('committed');
  render(createElement(FamilyCostsView, { tripId: native }));
  expect(screen.getByRole('region', { name: 'Balances' })).toBeTruthy();
});
it('closed new-write qualification still permits complete-current recovery publication', async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  vi.stubEnv('VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION', '');
  const recover = await recovery();
  expect(await need(await recover.inspect()).check()).toBe('committed');
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
});
it.each([
  'missing-financial',
  'partial-payments',
  'wrong-people',
  'failed-read',
  'source',
  'concurrent-financial',
] as const)('refuses %s replacement and preserves the retained original', async (kind) => {
  const recover = await recovery(),
    task = need(await recover.inspect());
  load.mockImplementationOnce(async () => {
    if (kind === 'failed-read') throw Error('Complete read refused');
    const b: any = await bundle();
    if (kind === 'missing-financial') b.familyCosts = null;
    if (kind === 'partial-payments') {
      const s = structuredClone(b.familyCosts.snapshot);
      s.payments = [];
      s.payment_count = 0;
      b.familyCosts = { ...b.familyCosts, snapshot: s };
    }
    if (kind === 'wrong-people') b.familyCosts.people[0].name = 'Wrong label';
    if (kind === 'source') config.source = 'https://other.invalid';
    if (kind === 'concurrent-financial') useTripStore.setState({ familyCosts: { ...b.familyCosts } });
    return b;
  });
  await expect(task.check()).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(boundary.get()).toBeNull();
});
it('publishing another bundle without finances clears the earlier financial head', async () => {
  await reads.load(current.scope.trip_id);
  load.mockImplementationOnce(async () => {
    const b: any = await bundle();
    delete b.familyCosts;
    return b;
  });
  await reads.hydrate(current.scope.trip_id);
  expect(useTripStore.getState().familyCosts).toBeNull();
});
it('a later financial state invalidates the prior ready boundary', async () => {
  await reads.load(current.scope.trip_id);
  expect(boundary.get()).not.toBeNull();
  const p = need(useTripStore.getState().familyCosts);
  useTripStore.setState({ familyCosts: { ...p } });
  expect(boundary.get()).toBeNull();
});

it.each(Object.keys(wire.cohorts))('normal planner publication accepts the complete %s exact graph', async (key) => {
  current = structuredClone(wire.cohorts[key as keyof typeof wire.cohorts].snapshot);
  native = (await fixture.repo.views()).ids.register('trip', current.scope.trip_id);
  await reads.load(current.scope.trip_id);
  expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
  const rows = useTripStore.getState().budgetItems;
  expect(rows).toHaveLength(current.expenses.entries.length);
  expect(rows.every((row) => typeof row.total_price === 'string' && !!row.family_exact)).toBe(true);
});
it.each(['wide_minor', 'three_decimal'] as const)(
  'cold recovery publishes a later %s cohort before retirement',
  async (key) => {
    const recover = await recovery(),
      task = need(await recover.inspect()),
      old = current;
    current = structuredClone(wire.cohorts[key].snapshot);
    current.payment_collection_revision = old.payment_collection_revision;
    current.payments = old.payments;
    current.payment_count = old.payment_count;
    current.trip_revision = current.expenses.trip_revision = 2000;
    current.expenses.collection_revision = '2000';
    current.scope.trip_id = current.expenses.scope.trip_id = old.scope.trip_id;
    for (const e of current.expenses.entries) e.state.trip_id = e.fx.trip_id = old.scope.trip_id;
    expect(await task.check()).toBe('committed');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(useTripStore.getState().familyCosts?.snapshot).toEqual(current);
    expect(useTripStore.getState().budgetItems.every((row) => typeof row.total_price === 'string')).toBe(true);
  }
);
