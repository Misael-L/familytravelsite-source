import { createExpenseBundleCommandClient } from '@family/backend/lib/costs/expenseBundleClient';
import { parseExactExpenseDesired, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseBundleSqlFixture.json';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import fileWire from '../../../tests/helpers/fixtures/fileWorkspaceWire.json';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { expenseBundleArchiveSnapshot, preserveExpenseBundleDecision } from './expenseBundleArchive';
import { ExpenseUploadHandoffSession } from './expenseUploadHandoffSession';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { fileWorkspace } from './fileWorkspaceContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { guardedPlannerRead } from './plannerReadGuard';
import { openTripFileUploadStore } from './tripFileUploadStore';

const sdk = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', client: {} }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
const owner = { ...importOwner, source: 'http://127.0.0.1:58071' };
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  scope: ReturnType<typeof parseExpenseScope>,
  live: boolean;
let saved: Awaited<ReturnType<Awaited<ReturnType<typeof openExpenseUploadSelectionStore>>['read']>>;
const preflight = vi.fn(),
  readFiles = vi.fn(),
  observe = vi.fn(),
  prepare = vi.fn(),
  fence = vi.fn();
const environment = () => {
  const opening = structuredClone(scope);
  return {
    source: owner.source,
    scope: opening,
    check: () => {
      if (!live) throw Error('Ended context');
    },
    fence: async () => {
      if (!same(opening, scope)) throw Error('Changed sign-in');
      await fence();
    },
    preflight,
  };
};
const session = () => new ExpenseUploadHandoffSession(fixture.repo, environment(), { readFiles, observe, prepare });
const row = () => offlineDb.mutationQueue.get(saved.row.id);
const need = <T>(value: T | null | undefined): T => {
  if (value == null) throw Error('Missing fixture');
  return value;
};
function workspace() {
  const w = structuredClone(fileWire.active);
  w.scope = structuredClone(scope);
  w.trip_revision = 11;
  for (const key of ['active', 'lifecycle', 'trash'] as const) {
    w[key].scope = structuredClone(scope);
    w[key].trip_revision = 11;
  }
  w.trash.files = [];
  w.active.files = saved.files.map((r) => {
    const v = structuredClone(fileWire.active.active.files[0]),
      c = v.context;
    c.scope = structuredClone(scope);
    c.file_id = need(r.result).fileId;
    c.observation = { trip_revision: 11, file_sha256: 'a'.repeat(64) };
    Object.assign(c.state, {
      id: c.file_id,
      trip_id: importTrip,
      storage_path: r.original.storagePath,
      original_name: r.original.originalName,
      size_bytes: r.original.sizeBytes,
      mime_type: r.original.mimeType,
      uploaded_by: scope.person_id,
    });
    return v;
  });
  w.lifecycle.files = w.active.files.map((r) => {
    const l = structuredClone(fileWire.active.lifecycle.files[0]);
    l.scope = structuredClone(scope);
    l.file_id = r.context.file_id;
    l.observation = { trip_revision: 11, state_sha256: 'b'.repeat(64) };
    Object.assign(l.state.file, r.context.state);
    return l;
  });
  return fileWorkspace.parse(w);
}
function context() {
  return {
    ...structuredClone(wire.fixtures.bundle_context),
    scope: structuredClone(scope),
    expense_id: saved.row.expenseId,
    targets: structuredClone(saved.row.original.targets),
    observation: { ...wire.fixtures.bundle_context.observation, trip_revision: 11 },
    receipt_files: saved.files
      .map((r) => ({ file_id: need(r.result).fileId, state_sha256: 'b'.repeat(64) }))
      .sort((a, b) => a.file_id.localeCompare(b.file_id)),
    admission: { dispatch: true, native_controls: true },
  };
}
async function selection(registered = true) {
  const store = await openExpenseUploadSelectionStore(fixture.repo, environment());
  saved = await store.retain({
    selection_id: crypto.randomUUID(),
    query: {
      trip_id: importTrip,
      expense_id: crypto.randomUUID(),
      currency_code: 'USD',
      reservation_id: null,
      publication: 'direct',
    },
    desired: parseExactExpenseDesired(wire.fixtures.bundle_direct_original.desired, 2),
    files: [
      new File(['%PDF-one'], 'one.pdf', { type: 'application/pdf' }),
      new File(['%PDF-two'], 'two.pdf', { type: 'application/pdf' }),
    ],
  });
  if (registered) {
    const uploads = await openTripFileUploadStore(fixture.repo, importTrip);
    const ids = ['ff000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001'];
    for (const [index, file] of saved.files.entries())
      await uploads.registered(file.id, file.originalKey, {
        fileId: ids[index],
        storagePath: file.original.storagePath,
      });
    saved = await store.read(saved.row.id);
  }
  preflight.mockClear();
}
beforeEach(async () => {
  fixture = await familyImportFixture(owner);
  await fixture.repo.session();
  await fixture.repo.views();
  installTestLocks();
  _resetNetworkMode();
  live = true;
  sdk.source = owner.source;
  sdk.client = {};
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  scope = parseExpenseScope({
    ...wire.fixtures.bundle_context.scope,
    user_id: owner.user_id,
    person_id: owner.person_id,
    family_id: owner.family_id,
    trip_id: importTrip,
  });
  fence.mockReset();
  preflight.mockReset().mockImplementation(async (q) => ({
    format: 'family.expense-bundle-upload-preflight.v1',
    scope,
    expense_id: q.expense_id,
    publication: q.publication,
    targets: { currency_code: q.currency_code, reservation_id: q.reservation_id },
    observation: wire.fixtures.bundle_context.observation,
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: true, commands: true, native_controls: true },
  }));
  readFiles.mockReset().mockImplementation(async () => workspace());
  observe.mockReset().mockImplementation(async () => context());
  prepare.mockReset().mockImplementation((c, args) =>
    createExpenseBundleCommandClient(
      { context: observe, save: vi.fn(), outcome: vi.fn() },
      {
        source: () => owner.source,
        scope: () => scope,
        assertCurrent: () => {},
        surface: 'native',
      }
    ).prepare(c, args)
  );
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('binds one journal original to the exact selection after current full metadata/lifecycle reads, without sending money', async () => {
  await selection();
  const result = await session().prepare(saved.row.id);
  expect(result).toMatchObject({ status: 'retained', automatic_dispatch: false, current_publication_required: true });
  expect(result.original.command.operation_id).toBe(saved.row.id);
  expect(result.original.command.desired).toEqual(saved.row.original.desired);
  expect(observe).toHaveBeenCalledWith({
    trip_id: importTrip,
    expense_id: saved.row.expenseId,
    ...saved.row.original.targets,
    file_ids: saved.files.map((r) => need(r.result).fileId).sort(),
  });
  expect((await row())?.body).toEqual(result.original);
  expect(await offlineDb.familyExpenseUploads.get(saved.row.id)).toEqual(saved.row);
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  expect((await offlineDb.familyFileUploads.toArray()).sort(byId)).toEqual([...saved.files].sort(byId));
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toBeUndefined();
});
it('refuses financial preparation until every registration has resolved', async () => {
  await selection(false);
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(readFiles).not.toHaveBeenCalled();
  expect(observe).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('returns an existing original unchanged rather than preparing from later observations', async () => {
  await selection();
  const first = await session().prepare(saved.row.id);
  readFiles.mockRejectedValue(Error('Must not rebuild'));
  observe.mockRejectedValue(Error('Must not rebuild'));
  const again = await session().prepare(saved.row.id);
  expect(again.original).toEqual(first.original);
  expect(prepare).toHaveBeenCalledOnce();
  expect(preflight).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('recovers an original after its retention succeeded but the local return was interrupted', async () => {
  await selection();
  let interrupted = false;
  fence.mockImplementation(async () => {
    if (!interrupted && (await row())) {
      interrupted = true;
      throw Error('Lost local reply');
    }
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow('Lost local reply');
  const original = (await row())?.body;
  expect((await session().prepare(saved.row.id)).original).toEqual(original);
  expect(prepare).toHaveBeenCalledOnce();
});
it('cold successor recovery preserves the original session and does not consult new financial observations', async () => {
  await selection();
  const first = await session().prepare(saved.row.id);
  await deleteCurrentUserDb();
  await reopenForUser(owner.native_user);
  scope = { ...scope, session_id: crypto.randomUUID() };
  expect((await session().prepare(saved.row.id)).original).toEqual(first.original);
  expect(prepare).toHaveBeenCalledOnce();
});
it('a successor may explicitly prepare an unbound selection once using current authority without changing its original', async () => {
  await selection();
  const old = saved.row.original.scope.session_id;
  scope = { ...scope, session_id: crypto.randomUUID() };
  const result = await session().prepare(saved.row.id);
  expect(result.original.command.scope.session_id).toBe(scope.session_id);
  expect((await offlineDb.familyExpenseUploads.get(saved.row.id))?.original.scope.session_id).toBe(old);
});
it('preserves the entire selection when its atomic financial retention fails', async () => {
  await selection();
  vi.spyOn(offlineDb.mutationQueue, 'add').mockRejectedValueOnce(Error('Disk failure'));
  await expect(session().prepare(saved.row.id)).rejects.toThrow('Disk failure');
  expect(await row()).toBeUndefined();
  expect(await offlineDb.familyExpenseUploads.get(saved.row.id)).toEqual(saved.row);
  expect((await session().prepare(saved.row.id)).original.command.operation_id).toBe(saved.row.id);
});
it.each([
  'missing',
  'revision',
  'hash',
  'path',
  'size',
  'mime',
  'name',
  'uploader',
  'cleanup',
  'object',
  'scope',
  'partial',
])('refuses %s current file evidence without retaining a financial request', async (kind) => {
  await selection();
  readFiles.mockImplementation(async () => {
    const w = workspace(),
      a = w.active.files[0].context,
      l = w.lifecycle.files[0];
    if (kind === 'missing') {
      w.active.files = [];
      w.lifecycle.files = [];
    }
    if (kind === 'revision') {
      w.trip_revision++;
      for (const key of ['active', 'lifecycle', 'trash'] as const) w[key].trip_revision++;
      for (const r of w.active.files) r.context.observation.trip_revision++;
      for (const r of w.lifecycle.files) r.observation.trip_revision++;
    }
    if (kind === 'hash') l.observation.state_sha256 = 'c'.repeat(64);
    if (kind === 'path') a.state.storage_path += '-other';
    if (kind === 'size') a.state.size_bytes++;
    if (kind === 'mime') a.state.mime_type = 'image/png';
    if (kind === 'name') a.state.original_name = 'Other.pdf';
    if (kind === 'uploader') a.state.uploaded_by = crypto.randomUUID();
    if (kind === 'cleanup') l.state.purge_started = true;
    if (kind === 'object') l.state.object_registered = false;
    if (kind === 'scope') w.scope.session_id = crypto.randomUUID();
    if (kind === 'partial') w.lifecycle.files.pop();
    return w;
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(await row()).toBeUndefined();
});
it.each(['uploads', 'commands', 'native_controls', 'costs', 'files_metadata', 'upload'])(
  'requires fresh %s admission before preparing an unbound selection',
  async (key) => {
    await selection();
    const base = need(preflight.getMockImplementation());
    preflight.mockImplementation(async (q) => {
      const p = await base(q);
      Object.assign(key in p.authority ? p.authority : p.admission, { [key]: false });
      return p;
    });
    await expect(session().prepare(saved.row.id)).rejects.toThrow();
    expect(await row()).toBeUndefined();
    expect(readFiles).not.toHaveBeenCalled();
  }
);
it.each(['dispatch', 'native_controls', 'direct'])('requires current bundle %s admission/authority', async (key) => {
  await selection();
  observe.mockImplementation(async () => {
    const c = context();
    if (key === 'direct') c.authority.direct = false;
    else Object.assign(c.admission, { [key]: false });
    return c;
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(await row()).toBeUndefined();
});
it.each(['source', 'client', 'session', 'person', 'family', 'database', 'closed', 'offline'])(
  'stops before financial preparation after %s changes during the Files read',
  async (key) => {
    await selection();
    readFiles.mockImplementation(async () => {
      const w = workspace();
      if (key === 'source') sdk.source = 'https://other.invalid';
      if (key === 'client') sdk.client = {};
      if (key === 'session') scope = { ...scope, session_id: crypto.randomUUID() };
      if (key === 'person') scope = { ...scope, person_id: crypto.randomUUID() };
      if (key === 'family') scope = { ...scope, family_id: crypto.randomUUID() };
      if (key === 'database') invalidateOfflineSession();
      if (key === 'closed') live = false;
      if (key === 'offline') setForcedOffline(true);
      return w;
    });
    await expect(session().prepare(saved.row.id)).rejects.toThrow();
    expect(prepare).not.toHaveBeenCalled();
  }
);
it('refuses a read-only session and preserves all originals', async () => {
  await selection();
  const release = installReadOnlySession();
  try {
    expect(() => session()).toThrow();
    expect(await row()).toBeUndefined();
  } finally {
    release();
  }
});
it('coalesces duplicate calls and serializes separate sessions to the same one original', async () => {
  await selection();
  const c = session(),
    a = c.prepare(saved.row.id),
    b = c.prepare(saved.row.id),
    d = session().prepare(saved.row.id);
  expect(a).toBe(b);
  const result = await Promise.all([a, b, d]);
  expect(result[0]).toEqual(result[2]);
  expect(prepare).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('refuses parent changes during the observation and preserves the changed record', async () => {
  await selection();
  observe.mockImplementation(async () => {
    const c = context();
    await offlineDb.familyExpenseUploads.update(saved.row.id, { createdAt: saved.row.createdAt + 1 });
    return c;
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(await row()).toBeUndefined();
  expect((await offlineDb.familyExpenseUploads.get(saved.row.id))?.createdAt).toBe(saved.row.createdAt + 1);
});
it('refuses changed upload descriptors at the atomic retain boundary', async () => {
  await selection();
  observe.mockImplementation(async () => {
    const c = context();
    await offlineDb.familyFileUploads.update(saved.files[0].id, { state: 'confirmed' });
    return c;
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(await row()).toBeUndefined();
});
it('returns the exact archived cancellation without constructing another command or reopening the pending read guard', async () => {
  await selection();
  const first = await session().prepare(saved.row.id),
    owner = captureWriteSession();
  const before = await expenseBundleArchiveSnapshot(owner),
    queued = await row();
  if (!queued) throw Error('Missing queue');
  await preserveExpenseBundleDecision(owner, before, queued, {
    format: 'family.expense-bundle-outcome.v1',
    current_scope: scope,
    operation_id: saved.row.id,
    expense_id: saved.row.expenseId,
    status: 'cancelled',
    acknowledgement: null,
  });
  expect((await session().prepare(saved.row.id)).original).toEqual(first.original);
  expect(await row()).toBeUndefined();
  expect(
    originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))?.expense_bundles[0].state
  ).toBe('cancelled');
  const native = need(fixture.repo.knownViews()).ids.register('trip', importTrip);
  await expect(
    guardedPlannerRead(
      owner,
      { uuid: importTrip, native, blockUploads: true },
      () => Error('Pending selection'),
      async () => {}
    )
  ).rejects.toThrow('Pending selection');
});

it('refuses a valid but different financial payload already occupying the selection identity', async () => {
  await selection();
  await session().prepare(saved.row.id);
  const queued = await row();
  if (!queued) throw Error('Missing queue');
  const body = structuredClone(queued.body) as { command: { desired: { description: string } } };
  body.command.desired.description = 'A different expense';
  await offlineDb.mutationQueue.update(queued.id, { body });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect((await row())?.body).toEqual(body);
  expect(prepare).toHaveBeenCalledOnce();
});
it('refuses an unknown local selection generation without interpreting it as an empty queue', async () => {
  await selection();
  await offlineDb.familyExpenseUploads.add({
    ...saved.row,
    id: crypto.randomUUID(),
    expenseId: crypto.randomUUID(),
    tripId: crypto.randomUUID(),
    original: { format: 'future' } as never,
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(readFiles).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('blocks unrelated same-Trip work inserted during the Files observation', async () => {
  await selection();
  readFiles.mockImplementation(async () => {
    const w = workspace();
    await offlineDb.mutationQueue.add({
      id: crypto.randomUUID(),
      tripId: need(fixture.repo.knownViews()).ids.register('trip', importTrip),
      method: 'POST',
      url: `/trips/${importTrip}/other`,
      body: {},
      status: 'pending',
      lastError: null,
      attempts: 0,
      createdAt: Date.now(),
      schemaVersion: 1,
    });
    return w;
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(observe).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('refuses an incomplete managed import that appeared before admission', async () => {
  await selection();
  await offlineDb.importFiles.add({
    jobId: crypto.randomUUID(),
    fileName: 'pending.pdf',
    blob: new Blob(['%PDF']),
    createdAt: Date.now(),
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(readFiles).not.toHaveBeenCalled();
});
it.each(['observation', 'receipts'] as const)(
  'refuses replacing %s while constructing the immutable original',
  async (kind) => {
    await selection();
    const base = need(prepare.getMockImplementation());
    prepare.mockImplementation((c, args) => {
      const p = structuredClone(base(c, args));
      if (kind === 'observation') p.command.observation.trip_revision++;
      else p.command.receipt_files[0].state_sha256 = 'c'.repeat(64);
      return p;
    });
    await expect(session().prepare(saved.row.id)).rejects.toThrow();
    expect(await row()).toBeUndefined();
  }
);
it('refuses corrupt receipt bytes even when descriptors and registration receipts are unchanged', async () => {
  await selection();
  const f = saved.files[0];
  await offlineDb.familyFileUploads.update(f.id, {
    original: { ...f.original, blob: new Blob(['%PDF-two'], { type: f.original.mimeType }) },
  });
  await expect(session().prepare(saved.row.id)).rejects.toThrow();
  expect(readFiles).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
