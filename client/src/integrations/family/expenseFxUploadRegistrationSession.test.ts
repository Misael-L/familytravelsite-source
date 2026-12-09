import { PrivateUploadFinalizationError } from '@family/backend/supabase/privateUploads';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyExpenseFxUploadFixture } from '../../../tests/helpers/familyExpenseFxUploads';
import { importTrip } from '../../../tests/helpers/familyImport';
import { deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { ExpenseFxUploadRegistrationSession } from './expenseFxUploadRegistrationSession';
import { openExpenseUploadDraftSession } from './expenseUploadDraftSession';
import { ExpenseUploadRegistrationSession } from './expenseUploadRegistrationSession';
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
const store = () => openExpenseUploadSelectionStore(h.repo, h.environment());
const session = () => new ExpenseFxUploadRegistrationSession(h.repo, h.environment());
const selection = async () => {
  const s = await store(),
    saved = await s.retain(h.input());
  h.preflight.mockClear();
  h.fxContext.mockClear();
  return { store: s, saved, id: saved.row.id };
};
const raw = () =>
  createAuthenticatedExpenseFxWorkspace(h.repo, h.native, { source: () => sdk.source, disposed: () => !h.live });
beforeEach(async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  sdk.native = false;
  sdk.source = 'http://127.0.0.1:58071';
  _resetNetworkMode();
  h = await familyExpenseFxUploadFixture();
  sdk.client = h.client;
  sdk.auth.mockReset().mockImplementation(async () => ({ user_id: h.scope.user_id, session_id: h.scope.session_id }));
});
afterEach(async () => {
  await h.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it.each(['direct', 'propose'] as const)(
  'registers the exact retained %s bytes with native FX controls closed, without saving money',
  async (publication) => {
    const args = h.input();
    args.query.publication = publication;
    const saved = await (await store()).retain(args),
      result = await session().register(saved.row.id);
    expect(result.status).toBe('registered');
    expect(result.current_files_required).toBe(true);
    expect(result.selection.row).toEqual(saved.row);
    expect(result.selection.files.every((f) => f.state === 'registered')).toBe(true);
    expect(h.logs.map((r) => r.hop)).toEqual(['missing', 'upload', 'finalize', 'missing', 'upload', 'finalize']);
    expect(await Promise.all([...h.objects.values()].map((b) => b.text()))).toEqual(['%PDF-one', '%PDF-two']);
    expect(h.fxContext.mock.calls.length).toBeGreaterThanOrEqual(12);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await expenseUploadSelectionState(offlineDb, importTrip, h.native)).pending).toEqual([saved.row]);
  }
);
it('an explicit second registration reads durable progress without repeating any Storage request', async () => {
  const { id } = await selection(),
    c = session();
  await c.register(id);
  h.logs.length = 0;
  await c.register(id);
  expect(h.logs).toEqual([]);
});
it.each(['upload', 'finalize'] as const)(
  'recovers a lost %s reply by looking up the same path before resending bytes',
  async (hop) => {
    const { id, saved } = await selection();
    let once = true;
    h.setCut(async (stage) => {
      if (stage === hop && once) {
        once = false;
        throw Error('Lost reply');
      }
    });
    await expect(session().register(id)).rejects.toThrow('Lost reply');
    h.setCut(undefined);
    const result = await session().register(id);
    expect(result.selection.row).toEqual(saved.row);
    expect(h.logs.filter((r) => r.hop === 'upload').map((r) => r.path)).toEqual(
      saved.files.map((f) => f.original.storagePath)
    );
  }
);
it('partial registration survives a cold successor sign-in and only resumes the unresolved file', async () => {
  const { id, saved } = await selection(),
    second = saved.files[1].original.storagePath;
  h.setCut(async (hop, path) => {
    if (hop === 'upload' && path === second) throw Error('Interrupted');
  });
  await expect(session().register(id)).rejects.toThrow('Interrupted');
  expect((await offlineDb.familyFileUploads.get(saved.files[0].id))?.state).toBe('registered');
  await deleteCurrentUserDb();
  await reopenForUser(h.owner.native_user);
  h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
  h.setCut(undefined);
  h.logs.length = 0;
  const result = await session().register(id);
  expect(result.selection.row).toEqual(saved.row);
  expect(h.logs).toEqual([{ hop: 'finalize', path: second }]);
});
it('recovers a local registration-receipt write failure without resending the remotely accepted file', async () => {
  const { id, saved } = await selection();
  vi.spyOn(offlineDb.familyFileUploads, 'put').mockRejectedValueOnce(Error('Local write failed'));
  await expect(session().register(id)).rejects.toThrow('Local write failed');
  const remote = h.registrations.get(saved.files[0].original.storagePath);
  expect((await session().register(id)).selection.files[0].result?.fileId).toBe(remote);
  expect(h.logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it.each(['uploads', 'commands', 'costs', 'files_metadata', 'upload'] as const)(
  'refuses revoked %s before any Storage request',
  async (key) => {
    const { id, saved, store: s } = await selection(),
      base = h.preflight.getMockImplementation()!;
    h.preflight.mockImplementation(async (q) => {
      const p = await base(q);
      Object.assign(key in p.authority ? p.authority : p.admission, { [key]: false });
      return p;
    });
    await expect(session().register(id)).rejects.toThrow();
    expect(h.logs).toEqual([]);
    expect(await s.read(id)).toEqual(saved);
  }
);
it.each(['missing', 'upload', 'finalize'] as const)(
  'rechecks the FX target after the %s reply and preserves all progress on change',
  async (hop) => {
    const { id, saved } = await selection(),
      base = h.fxContext.getMockImplementation()!;
    let changed = false;
    h.fxContext.mockImplementation(async (q) => {
      const a = await base(q);
      if (changed) a.payload.fx_targets.trip_target = null;
      return a;
    });
    h.setCut(async (stage) => {
      if (stage === hop) changed = true;
    });
    await expect(session().register(id)).rejects.toThrow();
    expect(h.logs.map((r) => r.hop)).toEqual(
      hop === 'missing' ? ['missing'] : hop === 'upload' ? ['missing', 'upload'] : ['missing', 'upload', 'finalize']
    );
    expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(saved.row);
    expect((await offlineDb.familyFileUploads.get(saved.files[0].id))?.state).toBe('retained');
  }
);
it('does not mistake an object-missing error from a failed FX request fence for permission to upload', async () => {
  const { id } = await selection(),
    base = h.fxContext.getMockImplementation()!;
  let fail = false;
  h.setCut(async (hop) => {
    if (hop === 'missing') fail = true;
  });
  h.fxContext.mockImplementation(async (q) => {
    if (fail) throw new PrivateUploadFinalizationError('object_missing', 404);
    return base(q);
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs.map((r) => r.hop)).toEqual(['missing']);
  expect(h.objects.size).toBe(0);
});
it.each([
  'source',
  'client',
  'session',
  'person',
  'family',
  'trip',
  'owner',
  'database',
  'qualification',
  'native',
] as const)('stops before upload after %s drift during lookup', async (kind) => {
  const { id, saved } = await selection();
  h.setCut(async (hop) => {
    if (hop !== 'missing') return;
    if (kind === 'source') sdk.source = 'https://other.invalid';
    if (kind === 'client') sdk.client = {};
    if (kind === 'session') h.setScope({ ...h.scope, session_id: crypto.randomUUID() });
    if (kind === 'person') h.setScope({ ...h.scope, person_id: crypto.randomUUID() });
    if (kind === 'family') h.setScope({ ...h.scope, family_id: crypto.randomUUID() });
    if (kind === 'trip') h.select(crypto.randomUUID());
    if (kind === 'owner') h.end();
    if (kind === 'database') invalidateOfflineSession();
    if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
    if (kind === 'native') sdk.native = true;
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs.map((r) => r.hop)).toEqual(['missing']);
  expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(saved.row);
});
it('coalesces duplicate actions in one session and rejects a competing selection', async () => {
  const { id } = await selection(),
    c = session(),
    one = c.register(id);
  expect(c.register(id)).toBe(one);
  await expect(c.register(crypto.randomUUID())).rejects.toThrow();
  await one;
  expect(h.logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it('serializes competing tabs without duplicate remote uploads', async () => {
  const { id } = await selection();
  let enter: () => void = () => {},
    finish: () => void = () => {};
  const started = new Promise<void>((r) => {
      enter = r;
    }),
    pause = new Promise<void>((r) => {
      finish = r;
    });
  h.setCut(async (hop) => {
    if (hop === 'upload') {
      enter();
      await pause;
    }
  });
  const one = session().register(id);
  await started;
  const two = session().register(id);
  finish();
  const values = await Promise.all([one, two]);
  expect(values[0]).toEqual(values[1]);
  expect(h.logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it('rejects a duplicate returned file identity without losing the first registration', async () => {
  const { id, saved } = await selection(),
    same = crypto.randomUUID();
  for (const f of saved.files) {
    h.objects.set(f.original.storagePath, f.original.blob);
    h.registrations.set(f.original.storagePath, same);
  }
  await expect(session().register(id)).rejects.toThrow();
  expect((await offlineDb.familyFileUploads.get(saved.files[0].id))?.state).toBe('registered');
  expect((await offlineDb.familyFileUploads.get(saved.files[1].id))?.state).toBe('retained');
});
it('refuses altered retained bytes before any request', async () => {
  const { id, saved } = await selection(),
    f = saved.files[0];
  await offlineDb.familyFileUploads.put({
    ...f,
    original: { ...f.original, blob: new Blob(['x'.repeat(f.original.sizeBytes)], { type: f.original.mimeType }) },
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs).toEqual([]);
});
it('preserves an altered parent and stops the current attempt before sending bytes', async () => {
  const { id, saved } = await selection(),
    changed = { ...saved.row, createdAt: saved.row.createdAt + 1 };
  h.setCut(async () => {
    await offlineDb.familyExpenseUploads.put(changed);
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs.map((r) => r.hop)).toEqual(['missing']);
  expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(changed);
});
it('offline and read-only recovery cannot send an original', async () => {
  const { id } = await selection(),
    c = session();
  setForcedOffline(true);
  await expect(c.register(id)).rejects.toThrow();
  _resetNetworkMode();
  const release = installReadOnlySession();
  try {
    await expect(c.register(id)).rejects.toThrow('read only');
    expect(() => session()).toThrow('read only');
  } finally {
    release();
  }
  expect(h.logs).toEqual([]);
});
it('refuses a withdrawn FX draft before any registration request', async () => {
  const { id } = await selection();
  await openExpenseUploadDraftSession(h.repo, importTrip, {
    source: () => h.owner.source,
    current: () => h.live,
  }).withdraw(id);
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs).toEqual([]);
});
it('refuses missing or closed FX API admission before sending retained bytes', async () => {
  const { id } = await selection(),
    base = h.fxContext.getMockImplementation()!;
  h.fxContext.mockImplementation(async (q) => {
    const a = await base(q);
    a.admission.commands = false;
    return a;
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs).toEqual([]);
});
it('keeps legacy registration closed to v2 even when the explicit FX route is available', async () => {
  const { id } = await selection();
  await expect(new ExpenseUploadRegistrationSession(h.repo, h.environment()).register(id)).rejects.toThrow();
  expect(h.logs).toEqual([]);
});
it('keeps a withdrawn legacy draft intact while registering the new FX selection', async () => {
  const args = h.input(),
    { fx_selection: _, ...plain } = args,
    env = h.environment(),
    base = h.preflight.getMockImplementation()!;
  h.preflight.mockImplementation(async (q) => ({
    ...(await base(q)),
    admission: { uploads: true, commands: true, native_controls: true },
  }));
  const old = await (await openExpenseUploadSelectionStore(h.repo, env)).retain(plain);
  await openExpenseUploadDraftSession(h.repo, importTrip, {
    source: () => h.owner.source,
    current: () => h.live,
  }).withdraw(old.row.id);
  h.preflight.mockImplementation(base);
  const { id } = await selection();
  await session().register(id);
  expect(await offlineDb.familyExpenseUploads.get(old.row.id)).toEqual(old.row);
  expect(h.logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it('the authenticated FX workspace uses the real current-read and resumable-file adapters', async () => {
  const w = await raw(),
    saved = await w.retainedUploads.retain(h.input()),
    result = await w.retainedUploads.register(saved.row.id);
  expect(result.selection.row).toEqual(saved.row);
  expect(result.selection.files.every((f) => f.state === 'registered')).toBe(true);
  expect(
    h.rpc.mock.calls.every(([name]) =>
      ['get_family_expense_bundle_upload_preflight_v1', 'get_family_expense_fx_context_v1'].includes(name)
    )
  ).toBe(true);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await w.retainedUploads.read(saved.row.id)).toEqual(result.selection);
});
it('the authenticated FX workspace rejects a missing FX selection before local retention', async () => {
  const w = await raw(),
    { fx_selection: _, ...args } = h.input();
  await expect(w.retainedUploads.retain(args)).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(h.logs).toEqual([]);
});
it('the authenticated port keeps native receipt writes closed', async () => {
  sdk.native = true;
  const w = await raw();
  await expect(w.retainedUploads.retain(h.input())).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(h.logs).toEqual([]);
});

it('stops finalization after upload permission is revoked and later resumes the same remote object', async () => {
  const { id } = await selection(),
    base = h.preflight.getMockImplementation()!;
  let revoked = false;
  h.preflight.mockImplementation(async (q) => {
    const p = await base(q);
    p.admission.uploads = !revoked;
    return p;
  });
  h.setCut(async (hop) => {
    if (hop === 'upload') revoked = true;
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs.map((r) => r.hop)).toEqual(['missing', 'upload']);
  revoked = false;
  h.setCut(undefined);
  await session().register(id);
  expect(h.logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it('refuses a financial original inserted during lookup without sending bytes or removing either original', async () => {
  const { id, saved } = await selection(),
    queued = {
      id: crypto.randomUUID(),
      tripId: h.native,
      method: 'POST' as const,
      url: `/trips/${h.native}/budget-items`,
      body: { retained: true },
      createdAt: Date.now(),
      status: 'pending' as const,
      attempts: 0,
      lastError: null,
      buildVersion: '5.1.4',
      schemaVersion: 2,
    };
  h.setCut(async (hop) => {
    if (hop === 'missing') await offlineDb.mutationQueue.add(queued);
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(h.logs.map((r) => r.hop)).toEqual(['missing']);
  expect(await offlineDb.mutationQueue.get(queued.id)).toEqual(queued);
  expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(saved.row);
});
