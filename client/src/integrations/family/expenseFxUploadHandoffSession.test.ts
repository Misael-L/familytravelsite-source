import { prepareExpenseFxOriginal } from '@family/backend/lib/costs/expenseFxCommand';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyExpenseFxUploadFixture } from '../../../tests/helpers/familyExpenseFxUploads';
import { importTrip } from '../../../tests/helpers/familyImport';
import { deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { expenseFxArchiveSnapshot } from './expenseFxArchive';
import { expenseFxQueue } from './expenseFxOriginal';
import { ExpenseFxUploadHandoffSession, recoveredExpenseFxUploadOriginal } from './expenseFxUploadHandoffSession';
import { ExpenseFxUploadRegistrationSession } from './expenseFxUploadRegistrationSession';
import { openExpenseUploadDraftSession } from './expenseUploadDraftSession';
import { ExpenseUploadHandoffSession } from './expenseUploadHandoffSession';
import { bindExpenseFxUploadSelection, bindExpenseUploadSelection } from './expenseUploadSelectionContract';
import { expenseUploadSelectionState } from './expenseUploadSelectionState';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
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
const beforeRetain = vi.fn(),
  prepare = vi.fn();
const store = () => openExpenseUploadSelectionStore(h.repo, h.environment());
const session = (env = h.environment()) =>
  new ExpenseFxUploadHandoffSession(h.repo, env, {
    readFiles: h.filesWorkspace,
    observe: h.fxContext,
    prepare,
    beforeRetain,
  });
const selection = async (publication: 'direct' | 'propose' = 'direct') => {
  const args = h.input();
  args.query.publication = publication;
  const s = await store(),
    saved = await s.retain(args);
  await new ExpenseFxUploadRegistrationSession(h.repo, h.environment()).register(saved.row.id);
  const selected = await s.read(saved.row.id);
  h.logs.length = 0;
  h.preflight.mockClear();
  h.fxContext.mockClear();
  h.filesWorkspace.mockClear();
  return { saved: selected, store: s, id: saved.row.id };
};
const raw = () =>
  createAuthenticatedExpenseFxWorkspace(h.repo, h.native, {
    source: () => sdk.source,
    disposed: () => !h.live,
    beforeRetain,
  });
beforeEach(async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  sdk.native = false;
  sdk.source = 'http://127.0.0.1:58071';
  _resetNetworkMode();
  h = await familyExpenseFxUploadFixture();
  sdk.client = h.client;
  sdk.auth.mockReset().mockImplementation(async () => ({ user_id: h.scope.user_id, session_id: h.scope.session_id }));
  beforeRetain.mockReset().mockResolvedValue(undefined);
  prepare.mockReset().mockImplementation((a, args) =>
    prepareExpenseFxOriginal({
      format: 'family.expense-fx-draft.v1',
      source_url: h.owner.source,
      operation_id: args.operation_id,
      publication: args.publication,
      context: a.payload,
    })
  );
});
afterEach(async () => {
  await h.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it.each(['direct', 'propose'] as const)(
  'durably binds one exact %s FX request to the registered receipts without sending it',
  async (publication) => {
    const { saved, id } = await selection(publication),
      result = await session().prepare(id),
      row = await offlineDb.mutationQueue.get(id);
    expect(result.status).toBe('retained');
    expect(result.automatic_dispatch).toBe(false);
    expect(result.current_publication_required).toBe(true);
    expect(row?.body).toEqual(result.original);
    expect(expenseFxQueue.matches(row!, result.original, h.native)).toBe(true);
    expect(bindExpenseFxUploadSelection(saved, result.original)).toEqual(result.original);
    expect(() => bindExpenseUploadSelection(saved, result.original)).toThrow();
    expect(result.original.command.context.selection).toEqual(
      saved.row.original.format === 'family.expense-upload-selection.v2' ? saved.row.original.fx_selection : null
    );
    expect(result.original.command.context.receipt_files.map((f) => f.file_id)).toEqual(
      saved.files.map((f) => f.result!.fileId).sort()
    );
    expect(beforeRetain).toHaveBeenCalledOnce();
    expect(prepare).toHaveBeenCalledOnce();
    expect(h.logs).toEqual([]);
    expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([saved.row]);
    expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
  }
);
it('coalesces duplicate preparations and returns the same retained request on another explicit call', async () => {
  const { id } = await selection(),
    c = session(),
    one = c.prepare(id);
  expect(c.prepare(id)).toBe(one);
  await expect(c.prepare(crypto.randomUUID())).rejects.toThrow();
  const initial = await one;
  expect(await c.prepare(id)).toEqual(initial);
  expect(prepare).toHaveBeenCalledOnce();
  expect(h.fxContext).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('racing tabs retain a single original instead of rebuilding it', async () => {
  const { id } = await selection(),
    results = await Promise.all([session().prepare(id), session().prepare(id)]);
  expect(results[0]).toEqual(results[1]);
  expect(prepare).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('a cold successor sign-in returns the original bytes and author without reading new admission or preparing again', async () => {
  const { id } = await selection(),
    before = await session().prepare(id),
    row = await offlineDb.mutationQueue.get(id);
  await deleteCurrentUserDb();
  await reopenForUser(h.owner.native_user);
  h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
  h.preflight.mockClear();
  h.fxContext.mockClear();
  h.filesWorkspace.mockClear();
  prepare.mockClear();
  beforeRetain.mockClear();
  const after = await session().prepare(id);
  expect(after).toEqual(before);
  expect(after.original.command.scope.session_id).not.toBe(h.scope.session_id);
  expect(await offlineDb.mutationQueue.get(id)).toEqual(row);
  expect(h.preflight).not.toHaveBeenCalled();
  expect(h.fxContext).not.toHaveBeenCalled();
  expect(h.filesWorkspace).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
  expect(beforeRetain).not.toHaveBeenCalled();
});
it('a lost local preparation reply recovers the retained original without another observation or request', async () => {
  const { id } = await selection(),
    env = h.environment(),
    base = env.fence;
  let fail = true;
  env.fence = async () => {
    await base();
    if (fail && (await offlineDb.mutationQueue.get(id))) {
      fail = false;
      throw Error('Lost preparation reply');
    }
  };
  await expect(session(env).prepare(id)).rejects.toThrow('Lost preparation reply');
  const row = await offlineDb.mutationQueue.get(id);
  expect(row).toBeDefined();
  const result = await session().prepare(id);
  expect(result.original).toEqual(row!.body);
  expect(prepare).toHaveBeenCalledOnce();
  expect(h.fxContext).toHaveBeenCalledOnce();
  expect(h.logs).toEqual([]);
});
it('a failed financial retention transaction preserves every registered receipt and allows an explicit new preparation', async () => {
  const { id, saved, store: s } = await selection();
  vi.spyOn(offlineDb.mutationQueue, 'add').mockRejectedValueOnce(Error('Queue write failed'));
  await expect(session().prepare(id)).rejects.toThrow('Queue write failed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await s.read(id)).toEqual(saved);
  const next = await session().prepare(id);
  expect(next.original.command.operation_id).toBe(id);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('refuses an incomplete registration before any financial or Files observation', async () => {
  const saved = await (await store()).retain(h.input());
  h.preflight.mockClear();
  h.fxContext.mockClear();
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(h.preflight).not.toHaveBeenCalled();
  expect(h.filesWorkspace).not.toHaveBeenCalled();
  expect(h.fxContext).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});
it.each(['uploads', 'commands', 'costs', 'files_metadata', 'upload'] as const)(
  'refuses missing %s admission before preparing',
  async (key) => {
    const { id, saved, store: s } = await selection(),
      base = h.preflight.getMockImplementation()!;
    h.preflight.mockImplementation(async (q) => {
      const p = await base(q);
      Object.assign(key in p.authority ? p.authority : p.admission, { [key]: false });
      return p;
    });
    await expect(session().prepare(id)).rejects.toThrow();
    expect(prepare).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(await s.read(id)).toEqual(saved);
  }
);
it.each([
  'missing active file',
  'unregistered',
  'purge',
  'cleanup',
  'wrong name',
  'wrong path',
  'wrong uploader',
  'revision',
  'receipt hash',
  'receipt set',
  'target',
  'desired',
  'selection',
  'authority',
  'API admission',
] as const)('refuses %s evidence and preserves all registered receipts', async (kind) => {
  const { id, saved, store: s } = await selection(),
    files = h.filesWorkspace.getMockImplementation()!,
    fx = h.fxContext.getMockImplementation()!;
  h.filesWorkspace.mockImplementation(async () => {
    const w = await files(),
      f = w.active.files[0].context,
      l = w.lifecycle.files[0];
    if (kind === 'missing active file') w.active.files.shift();
    if (kind === 'unregistered') l.state.object_registered = false;
    if (kind === 'purge') l.state.purge_started = true;
    if (kind === 'cleanup') l.state.cleanup = { ...l.state.cleanup, delete_armed: true } as never;
    if (kind === 'wrong name') f.state.original_name = 'Other';
    if (kind === 'wrong path') f.state.storage_path = 'wrong/path';
    if (kind === 'wrong uploader') f.state.uploaded_by = crypto.randomUUID();
    if (kind === 'revision') w.trip_revision++;
    return w;
  });
  h.fxContext.mockImplementation(async (q) => {
    const a = await fx(q),
      c = a.payload;
    if (kind === 'receipt hash') c.receipt_files[0].state_sha256 = 'c'.repeat(64);
    if (kind === 'receipt set') c.receipt_files.pop();
    if (kind === 'target') c.fx_targets.trip_target = null;
    if (kind === 'desired') c.desired.name = 'Other';
    if (kind === 'selection' && c.selection.mode === 'replace')
      c.selection.provenance = { kind: 'manual', effective_at: '2026-12-05T00:00:00.000000Z' };
    if (kind === 'authority') c.money.authority.direct = false;
    if (kind === 'API admission') a.admission.commands = false;
    return a;
  });
  await expect(session().prepare(id)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await s.read(id)).toEqual(saved);
  expect(h.logs).toEqual([]);
});
it.each([
  'operation',
  'expense',
  'publication',
  'source',
  'selection',
  'desired',
  'receipts',
  'observation',
  'session',
  'person',
] as const)('rejects a preparer that substitutes %s after the checked reads', async (kind) => {
  const { id } = await selection(),
    base = prepare.getMockImplementation()!;
  prepare.mockImplementation((a, args) => {
    const p: any = structuredClone(base(a, args)),
      c = p.command;
    if (kind === 'operation') c.operation_id = crypto.randomUUID();
    if (kind === 'expense') {
      c.expense_id = crypto.randomUUID();
      c.context.money.expense_id = c.expense_id;
    }
    if (kind === 'publication') c.publication = 'propose';
    if (kind === 'source') p.source_url = 'https://other.invalid';
    if (kind === 'selection') {
      c.context.selection.rate = '9';
      c.context.desired.exchange_rate = '9';
    }
    if (kind === 'desired') c.context.desired.name = 'Other';
    if (kind === 'receipts') c.context.receipt_files.pop();
    if (kind === 'observation') c.context.observation.targets_sha256 = 'c'.repeat(64);
    if (kind === 'session') {
      c.scope.session_id = crypto.randomUUID();
      c.context.money.scope.session_id = c.scope.session_id;
    }
    if (kind === 'person') {
      c.scope.person_id = crypto.randomUUID();
      c.context.money.scope.person_id = c.scope.person_id;
    }
    return p;
  });
  await expect(session().prepare(id)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('an aliased admission response cannot gain or lose permission during the retention hook', async () => {
  const { id } = await selection(),
    base = h.fxContext.getMockImplementation()!;
  let access: any;
  h.fxContext.mockImplementation(async (q) => {
    access = await base(q);
    return access;
  });
  beforeRetain.mockImplementation(async () => {
    access.admission.commands = false;
  });
  await expect(session().prepare(id)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(prepare).not.toHaveBeenCalled();
});
it.each(['source', 'client', 'session', 'owner', 'database', 'native', 'qualification'] as const)(
  'stops preparation after %s drift during the Files read',
  async (kind) => {
    const { id } = await selection(),
      base = h.filesWorkspace.getMockImplementation()!;
    h.filesWorkspace.mockImplementation(async () => {
      const w = await base();
      if (kind === 'source') sdk.source = 'https://other.invalid';
      if (kind === 'client') sdk.client = {};
      if (kind === 'session') h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
      if (kind === 'owner') h.end();
      if (kind === 'database') invalidateOfflineSession();
      if (kind === 'native') sdk.native = true;
      if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
      return w;
    });
    await expect(session().prepare(id)).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(prepare).not.toHaveBeenCalled();
  }
);
it('readonly and offline modes cannot prepare a financial original', async () => {
  const { id } = await selection(),
    c = session();
  setForcedOffline(true);
  await expect(c.prepare(id)).rejects.toThrow();
  _resetNetworkMode();
  const release = installReadOnlySession();
  try {
    await expect(c.prepare(id)).rejects.toThrow('read only');
  } finally {
    release();
  }
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('refuses withdrawal after financial preparation and retains both generations of originals', async () => {
  const { id, saved } = await selection(),
    p = await session().prepare(id),
    draft = openExpenseUploadDraftSession(h.repo, importTrip, { source: () => h.owner.source, current: () => h.live });
  expect(await draft.inspect()).toBeNull();
  await expect(draft.withdraw(id)).rejects.toThrow();
  expect((await offlineDb.mutationQueue.get(id))?.body).toEqual(p.original);
  expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(saved.row);
});
it('corruption of a retained financial body never triggers a rebuilt replacement', async () => {
  const { id } = await selection();
  await session().prepare(id);
  const row = (await offlineDb.mutationQueue.get(id))!;
  const body: any = structuredClone(row.body);
  body.command.context.desired.name = 'Tampered';
  await offlineDb.mutationQueue.put({ ...row, body });
  prepare.mockClear();
  h.filesWorkspace.mockClear();
  await expect(session().prepare(id)).rejects.toThrow();
  expect(prepare).not.toHaveBeenCalled();
  expect(h.filesWorkspace).not.toHaveBeenCalled();
  expect((await offlineDb.mutationQueue.get(id))?.body).toEqual(body);
});
it('legacy handoff cannot reinterpret a v2 parent or FX original', async () => {
  const { id } = await selection();
  await expect(
    new ExpenseUploadHandoffSession(h.repo, h.environment(), {
      readFiles: h.filesWorkspace,
      observe: vi.fn(),
      prepare: vi.fn(),
    }).prepare(id)
  ).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(h.filesWorkspace).not.toHaveBeenCalled();
});
it('the actual authenticated port retains the observed FX original and preserves it on cold reopening', async () => {
  const w = await raw(),
    s = await w.retainedUploads.retain(h.input());
  await w.retainedUploads.register(s.row.id);
  const p = await w.retainedUploads.prepare(s.row.id);
  expect((await offlineDb.mutationQueue.get(s.row.id))?.body).toEqual(p.original);
  expect(h.rpc.mock.calls.every(([name]) => !name.startsWith('save_'))).toBe(true);
  const snapshot = await expenseFxArchiveSnapshot(captureWriteSession()),
    selected = await w.retainedUploads.read(s.row.id);
  expect(recoveredExpenseFxUploadOriginal(selected, snapshot, h.native)).toEqual(p.original);
  await deleteCurrentUserDb();
  await reopenForUser(h.owner.native_user);
  h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
  h.rpc.mockClear();
  const reopened = await raw();
  expect(await reopened.retainedUploads.prepare(s.row.id)).toEqual(p);
  expect(h.rpc).not.toHaveBeenCalled();
});
it('an unavailable financial response preserves the prepared original and registered receipt bytes', async () => {
  const w = await raw(),
    s = await w.retainedUploads.retain(h.input());
  await w.retainedUploads.register(s.row.id);
  const p = await w.retainedUploads.prepare(s.row.id);
  await expect(w.command(p.original, 'retry')).rejects.toThrow(
    'Unexpected FX upload RPC: save_family_expense_fx_command_v1'
  );
  expect(h.rpc.mock.calls.filter(([name]) => name.startsWith('save_'))).toHaveLength(1);
  expect((await offlineDb.familyFileUploads.toArray()).every((f) => f.state === 'registered')).toBe(true);
  expect((await offlineDb.mutationQueue.get(s.row.id))?.body).toEqual(p.original);
});
