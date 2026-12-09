import {recoveryEnglish} from '../../../tests/helpers/recoveryText';
import { activateFamilyFrontend } from './runtime';
import { parseExpenseFxOriginal } from '@family/backend/lib/costs/expenseFxCommand';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyExpenseFxUploadFixture } from '../../../tests/helpers/familyExpenseFxUploads';
import { importTrip } from '../../../tests/helpers/familyImport';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { captureExpenseUploadRecoveryOwner } from './captureExpenseUploadRecoveryOwner';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
const sdk = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', client: {} as any, native: false, auth: vi.fn() }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => sdk.native }));
vi.mock('@family/backend/supabase/stayRpc', async (imported) => ({
  ...(await imported<object>()),
  stayAuthIdentity: () => sdk.auth(),
}));
let h: Awaited<ReturnType<typeof familyExpenseFxUploadFixture>>;
let enabled = true;
const environment = () => ({
  source: () => sdk.source,
  current: () => h.live,
  expenseCommands: true,
  receiptCommands: true,
  expenseBundles: true,
  expenseFx: enabled,
});
const startup = () => createPlannerCommandRecovery(h.repo, importTrip, environment());
const need = <T,>(v: T | null | undefined): T => {
  if (v == null) throw Error('Missing test recovery');
  return v;
};
const draft = async () => need(await need(startup().expenseUploads).inspect());
async function retained() {
  const s = await openExpenseUploadSelectionStore(h.repo, h.environment());
  return s.retain(h.input());
}
const cold = () => useTripStore.setState({ trip: null, files: [] });
beforeEach(async () => {
  for (const [key, value] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(key, value);
  sdk.source = 'http://127.0.0.1:58071';
  sdk.native = false;
  enabled = true;
  _resetNetworkMode();
  h = await familyExpenseFxUploadFixture();
  sdk.client = h.client;
  sdk.auth.mockReset().mockImplementation(async () => ({ user_id: h.scope.user_id, session_id: h.scope.session_id }));
});
afterEach(async () => {
  cleanup();
  await h.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('cold discovery shows the saved rate and retained receipt counts without Auth or RPC', async () => {
  const s = await retained();
  cold();
  sdk.auth.mockClear();
  h.rpc.mockClear();
  const d = await draft();
  expect(d).toMatchObject({
    name: s.row.original.desired.name,
    receipts: 2,
    registered: 0,
    conversion: '1 EUR = 1.25 USD',
  });
  await d.check();
  expect(sdk.auth).not.toHaveBeenCalled();
  expect(h.rpc).not.toHaveBeenCalled();
  expect(h.logs).toEqual([]);
});
it('cold explicit continuation registers FX receipts then prepares the same parent without sending', async () => {
  const s = await retained();
  cold();
  await need((await draft()).continueUploads)();
  expect((await draft()).registered).toBe(2);
  await need((await draft()).prepareExpense)();
  const p = parseExpenseFxOriginal((await offlineDb.mutationQueue.get(s.row.id))!.body);
  expect(p.command.operation_id).toBe(s.row.id);
  expect(p.command.context.selection).toEqual(
    s.row.original.format === 'family.expense-upload-selection.v2' ? s.row.original.fx_selection : null
  );
  expect(p.command.context.desired).toEqual(s.row.original.desired);
  expect(p.command.context.receipt_files).toHaveLength(2);
  expect(await startup().expenseUploads!.inspect()).toBeNull();
  expect(recoveryEnglish((await startup().inspect())?.checkLabel)).toBe('Check original result: Expense in another currency');
  expect(h.rpc.mock.calls.some(([n]) => n.startsWith('save_'))).toBe(false);
});
it('a cold successor resumes a partial registration and prepares only once in its current sign-in', async () => {
  const s = await retained();
  let count = 0;
  h.setCut(async (hop) => {
    if (hop === 'upload' && ++count === 2) throw Error('Lost second upload');
  });
  cold();
  await expect(need((await draft()).continueUploads)()).rejects.toThrow('Lost second upload');
  expect((await draft()).registered).toBe(1);
  await deleteCurrentUserDb();
  await reopenForUser(h.owner.native_user);
  h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
  h.setCut(undefined);
  await need((await draft()).continueUploads)();
  await need((await draft()).prepareExpense)();
  expect(h.logs.filter((l) => l.hop === 'upload')).toHaveLength(2);
  const p = parseExpenseFxOriginal((await offlineDb.mutationQueue.get(s.row.id))!.body);
  expect(p.command.scope.session_id).toBe(h.scope.session_id);
  expect((await offlineDb.familyExpenseUploads.get(s.row.id))?.original.scope.session_id).toBe(
    s.row.original.scope.session_id
  );
});
it('stale draft buttons discover a retained financial original without Auth, replacement or dispatch', async () => {
  const s = await retained();
  cold();
  await need((await draft()).continueUploads)();
  const d = await draft();
  await need(d.prepareExpense)();
  const before = await offlineDb.mutationQueue.get(s.row.id);
  sdk.auth.mockClear();
  h.rpc.mockClear();
  await need(d.prepareExpense)();
  await need(d.continueUploads)();
  expect(sdk.auth).not.toHaveBeenCalled();
  expect(h.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.get(s.row.id)).toEqual(before);
});
it('a lost preparation return is discovered without another financial observation', async () => {
  const s = await retained();
  cold();
  await need((await draft()).continueUploads)();
  const d = await draft();
  let cut = true;
  sdk.auth.mockImplementation(async () => {
    if (cut && (await offlineDb.mutationQueue.get(s.row.id))) {
      cut = false;
      throw Error('Lost preparation return');
    }
    return { user_id: h.scope.user_id, session_id: h.scope.session_id };
  });
  await expect(need(d.prepareExpense)()).rejects.toThrow('Lost preparation return');
  const row = await offlineDb.mutationQueue.get(s.row.id);
  expect(row).toBeDefined();
  sdk.auth.mockClear();
  h.rpc.mockClear();
  await need(d.prepareExpense)();
  expect(sdk.auth).not.toHaveBeenCalled();
  expect(h.rpc).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.get(s.row.id)).toEqual(row);
});
it.each(['environment', 'qualification', 'native'] as const)(
  'closed %s hides FX continuation while preserving local inspection',
  async (kind) => {
    await retained();
    cold();
    const stale = await draft();
    if (kind === 'environment') enabled = false;
    if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
    if (kind === 'native') sdk.native = true;
    const d = await draft();
    expect(d.continueUploads).toBeUndefined();
    expect(d.prepareExpense).toBeUndefined();
    await d.check();
    sdk.auth.mockClear();
    h.rpc.mockClear();
    // An already mounted button is also fenced when the applicable gate closes.
    if (kind !== 'environment') await expect(need(stale.continueUploads)()).rejects.toThrow();
    expect(sdk.auth).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  }
);
it.each(['source', 'client', 'private-session', 'owner'] as const)(
  'stops %s drift during cold registration',
  async (kind) => {
    await retained();
    cold();
    h.setCut(async (hop) => {
      if (hop !== 'missing') return;
      if (kind === 'source') sdk.source = 'https://other.invalid';
      if (kind === 'client') sdk.client = {};
      if (kind === 'private-session') invalidateOfflineSession();
      if (kind === 'owner') h.end();
    });
    const d = await draft();
    await expect(need(d.continueUploads)()).rejects.toThrow();
    expect(h.logs.filter((l) => l.hop === 'upload')).toEqual([]);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('offline recovery keeps checking and local cancellation available without authentication', async () => {
  const s = await retained();
  cold();
  setForcedOffline(true);
  const d = await draft();
  sdk.auth.mockClear();
  await d.check();
  await expect(need(d.continueUploads)()).rejects.toThrow();
  await d.withdraw();
  expect(sdk.auth).not.toHaveBeenCalled();
  expect(await offlineDb.familyExpenseUploads.get(s.row.id)).toEqual(s.row);
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
});
it('read-only recovery exposes intact work and refuses network and local mutation actions', async () => {
  await retained();
  cold();
  const release = installReadOnlySession();
  try {
    const d = await draft();
    expect(d.canWithdraw).toBe(false);
    sdk.auth.mockClear();
    await d.check();
    await expect(need(d.continueUploads)()).rejects.toThrow('read only');
    await expect(d.withdraw()).rejects.toThrow('read only');
    expect(sdk.auth).not.toHaveBeenCalled();
  } finally {
    release();
  }
});
it('cold capture cannot be reused for a different Trip or a retired workspace', async () => {
  await retained();
  cold();
  const capture = await captureExpenseUploadRecoveryOwner(h.repo, importTrip, environment());
  await expect(
    createAuthenticatedExpenseFxWorkspace(
      h.repo,
      crypto.randomUUID(),
      { source: () => sdk.source, disposed: () => false },
      capture
    )
  ).rejects.toThrow();
  await expect(
    createAuthenticatedExpenseFxWorkspace(
      h.repo,
      importTrip,
      { source: () => sdk.source, disposed: () => true },
      capture
    )
  ).rejects.toThrow();
});
it('the actual recovery panel progresses from uploads to FX financial recovery without sending', async () => {
  const s = await retained();
  cold();
  const recovery = startup();
  activateFamilyFrontend();
  render(<FamilyPlannerTaskRecovery recovery={recovery} problem={{ current: () => h.live, retry: async () => {} }} />);
  expect((await screen.findByText('1 EUR = 1.25 USD')).parentElement).toHaveTextContent('Saved conversion: 1 EUR = 1.25 USD');
  expect(sdk.auth).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue receipt uploads' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Prepare expense save' }));
  await screen.findByRole('button', { name: 'Retry original request: Expense in another currency' });
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect((await offlineDb.mutationQueue.get(s.row.id))?.body).toMatchObject({ format: 'family.expense-fx-intent.v1' });
  expect(h.rpc.mock.calls.some(([n]) => n.startsWith('save_'))).toBe(false);
});
it('the offline panel disables continuation but leaves the local actions usable', async () => {
  await retained();
  cold();
  setForcedOffline(true);
  activateFamilyFrontend();
  render(<FamilyPlannerTaskRecovery recovery={startup()} problem={{ current: () => h.live, retry: async () => {} }} />);
  expect(await screen.findByRole('button', { name: 'Continue receipt uploads' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Check retained draft' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Cancel draft…' })).toBeEnabled();
  expect(sdk.auth).not.toHaveBeenCalled();
});
it('unmounting the actual panel during upload stops later requests and keeps original bytes', async () => {
  const s = await retained();
  cold();
  const recovery = startup(),
    channel = need(recovery.expenseUploads),
    inspect = channel.inspect;
  let pending: Promise<void> | undefined, enter!: () => void, resume!: () => void;
  const entered = new Promise<void>((r) => (enter = r)),
    held = new Promise<void>((r) => (resume = r));
  vi.spyOn(channel, 'inspect').mockImplementation(async (...args) => {
    const d = await inspect(...args);
    if (d) {
      const next = need(d.continueUploads);
      d.continueUploads = () => (pending = next());
    }
    return d;
  });
  h.setCut(async (hop) => {
    if (hop === 'upload') {
      enter();
      await held;
    }
  });
  activateFamilyFrontend();
  const view = render(
    <FamilyPlannerTaskRecovery recovery={recovery} problem={{ current: () => h.live, retry: async () => {} }} />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Continue receipt uploads' }));
  await entered;
  view.unmount();
  const refused = expect(need(pending)).rejects.toThrow();
  resume();
  await refused;
  expect(h.logs.filter((l) => l.hop === 'upload')).toHaveLength(1);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.get(s.row.id)).toEqual(s.row);
});
