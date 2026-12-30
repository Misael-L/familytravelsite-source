import { parseExactExpenseDesired, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseBundleSqlFixture.json';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { readOriginalWorkPackage } from '../../../tests/helpers/readOriginalWorkPackage';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { clearAll, clearTripData, deleteCurrentUserDb, offlineDb, reopenForUser } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureReadSession } from '../../sync/readSession';
import { openExpenseUploadDraftSession } from './expenseUploadDraftSession';
import { expenseUploadSelectionState } from './expenseUploadSelectionState';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { packingDependencyHash } from './packingBagDependencyContract';
import { PlannerBoundaryOwner } from './plannerBoundaryOwner';
import { PlannerCohortReads } from './plannerCohortReads';
import { createPlannerExpenseUploadDraftRecovery } from './plannerExpenseUploadDraftRecovery';
import { guardedPlannerRead } from './plannerReadGuard';
import { activateFamilyFrontend } from './runtime';
import { openTripFileUploadStore } from './tripFileUploadStore';
vi.mock('./expenseBundleRecovery', () => ({ expenseBundleRecoveryQualificationEnabled: () => true }));
const need = <T>(value: T | null | undefined): T => {
  if (value == null) throw Error('Missing fixture');
  return value;
};
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, live: boolean, native: number;
let store: Awaited<ReturnType<typeof openExpenseUploadSelectionStore>>;
const remote = vi.fn();
const draft = () =>
  openExpenseUploadDraftSession(fixture.repo, importTrip, { source: () => importOwner.source, current: () => live });
const input = () => ({
  selection_id: crypto.randomUUID(),
  query: {
    trip_id: importTrip,
    expense_id: crypto.randomUUID(),
    currency_code: 'USD',
    reservation_id: null,
    publication: 'direct' as const,
  },
  desired: structuredClone(parseExactExpenseDesired(wire.fixtures.bundle_direct_original.desired, 2)),
  files: [
    new File(['%PDF-first'], 'first.pdf', { type: 'application/pdf' }),
    new File(['%PDF-second'], 'second.pdf', { type: 'application/pdf' }),
  ],
});
beforeEach(async () => {
  fixture = await familyImportFixture();
  installTestLocks();
  live = true;
  const scope = parseExpenseScope({
    ...wire.fixtures.bundle_context.scope,
    user_id: importOwner.user_id,
    person_id: importOwner.person_id,
    family_id: importOwner.family_id,
    trip_id: importTrip,
  });
  remote.mockReset().mockImplementation(async (q) => ({
    format: 'family.expense-bundle-upload-preflight.v1',
    scope,
    expense_id: q.expense_id,
    publication: q.publication,
    targets: { currency_code: q.currency_code, reservation_id: q.reservation_id },
    observation: wire.fixtures.bundle_context.observation,
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: true, commands: true, native_controls: true },
  }));
  store = await openExpenseUploadSelectionStore(fixture.repo, {
    source: importOwner.source,
    scope,
    check: () => {
      if (!live) throw Error('Ended');
    },
    fence: async () => {},
    preflight: remote,
  });
  native = (await fixture.repo.views()).ids.register('trip', importTrip);
});
afterEach(async () => {
  cleanup();
  setForcedOffline(false);
  await fixture.close();
  vi.restoreAllMocks();
});
const original = async () => ({
  parents: await offlineDb.familyExpenseUploads.toArray(),
  files: await offlineDb.familyFileUploads.toArray(),
  queue: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.toArray(),
});
const unchanged = async (before: Awaited<ReturnType<typeof original>>) => {
  expect(await original()).toEqual(before);
  for (const f of before.files)
    expect(await need(await offlineDb.familyFileUploads.get(f.id)).original.blob.text()).toBe(
      await f.original.blob.text()
    );
};
const readTrip = () =>
  guardedPlannerRead(
    captureReadSession(),
    { uuid: importTrip, native, blockUploads: true },
    () => Error('Pending'),
    async () => true
  );
it.each(['retained', 'partial', 'registered'] as const)(
  'withdraws %s bytes without network, file deletion or financial requests',
  async (phase) => {
    let s = await store.retain(input());
    const uploads = await openTripFileUploadStore(fixture.repo, importTrip);
    for (const f of phase === 'registered' ? s.files : phase === 'partial' ? s.files.slice(0, 1) : [])
      await uploads.registered(f.id, f.originalKey, {
        fileId: crypto.randomUUID(),
        storagePath: f.original.storagePath,
      });
    s = await store.read(s.row.id);
    const before = await original();
    remote.mockClear();
    vi.spyOn(fixture.repo, 'session').mockRejectedValue(Error('No network permitted'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No fetch permitted'));
    const local = draft();
    expect(await local.inspect()).toEqual(s);
    await expect(readTrip()).rejects.toThrow('Pending');
    const decision = await local.withdraw(s.row.id);
    expect(decision).toMatchObject({
      id: s.row.id,
      selectionKey: s.row.originalKey,
      format: 'family.expense-upload-withdrawal.v1',
    });
    expect(await local.inspect()).toBeNull();
    expect(await draft().withdraw(s.row.id)).toEqual(decision);
    await unchanged(before);
    expect(await readTrip()).toBe(true);
    expect(remote).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(fixture.repo.session).not.toHaveBeenCalled();
  }
);
it('allows offline local withdrawal while online queue admission remains closed', async () => {
  const s = await store.retain(input());
  setForcedOffline(true);
  expect(await acquireQueueLock(captureReadSession(), 'exclusive', true)).toBeNull();
  expect((await draft().inspect())?.row.id).toBe(s.row.id);
  await draft().withdraw(s.row.id);
  expect((await expenseUploadSelectionState(offlineDb, importTrip, native)).pending).toEqual([]);
});
it('preserves the decision, parent and bytes through cache cleanup, logout and cold reopen', async () => {
  const s = await store.retain(input()),
    decision = await draft().withdraw(s.row.id),
    before = await original();
  await clearTripData(native);
  await expect(clearAll()).rejects.toThrow('retained');
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  expect(await offlineDb.familyExpenseUploadWithdrawals.get(s.row.id)).toEqual(decision);
  expect(await offlineDb.familyExpenseUploads.toArray()).toEqual(before.parents);
  expect(await offlineDb.familyFileUploads.toArray()).toEqual(before.files);
  expect(await draft().inspect()).toBeNull();
});
it('exports the local decision with complete originals as v8 without replay', async () => {
  const s = await store.retain(input()),
    decision = await draft().withdraw(s.row.id),
    out = await prepareOriginalWorkExport();
  try {
    const e = JSON.parse(await out.blob.text()),
      p = JSON.parse(e.payload);
    expect(e.format).toBe('family.original-work.v8');
    expect(out.filename).toBe('family-original-work-v8.json');
    expect(p.automatic_replay).toBe(false);
    expect(p.native_version).toBe(23);
    expect(p.counts).toMatchObject({
      expense_upload_withdrawals: 1,
      expense_upload_selections: 1,
      file_upload_originals: 2,
    });
    expect(e.payload).toContain(decision.selectionKey);
  } finally {
    out.dispose();
  }
});
it('admits a new selection after withdrawal and retains both sets of bytes', async () => {
  const first = await store.retain(input());
  await draft().withdraw(first.row.id);
  const second = await store.retain(input());
  expect((await draft().inspect())?.row.id).toBe(second.row.id);
  expect(await store.read(first.row.id)).toEqual(first);
  expect(await offlineDb.familyFileUploads.count()).toBe(4);
});
it('rejects late registration, confirmation and independent retry of withdrawn receipt bytes', async () => {
  const s = await store.retain(input()),
    uploads = await openTripFileUploadStore(fixture.repo, importTrip);
  await draft().withdraw(s.row.id);
  const before = await original(),
    f = s.files[0];
  await expect(
    uploads.registered(f.id, f.originalKey, { fileId: crypto.randomUUID(), storagePath: f.original.storagePath })
  ).rejects.toThrow();
  await expect(uploads.confirmed(f.id, f.originalKey)).rejects.toThrow();
  await expect(uploads.assertIndependent(f.id)).rejects.toThrow();
  await unchanged(before);
});
it('blocks independent retry of active whole-selection bytes too', async () => {
  const s = await store.retain(input()),
    uploads = await openTripFileUploadStore(fixture.repo, importTrip);
  await expect(uploads.assertIndependent(s.files[0].id)).rejects.toThrow('whole');
});
it('allows read-only inspection but refuses withdrawal', async () => {
  const s = await store.retain(input()),
    local = draft(),
    release = installReadOnlySession();
  try {
    expect(await local.inspect()).toEqual(s);
    await expect(local.withdraw(s.row.id)).rejects.toThrow('read only');
  } finally {
    release();
  }
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
});
it.each(['own-financial', 'other-work', 'import'] as const)(
  'refuses local withdrawal when %s takes precedence',
  async (kind) => {
    const s = await store.retain(input());
    if (kind === 'import')
      await offlineDb.importFiles.add({
        jobId: 'job',
        fileName: 'original.pdf',
        blob: new Blob(['original']),
        createdAt: 1,
      });
    else
      await offlineDb.mutationQueue.add({
        id: kind === 'own-financial' ? s.row.id : crypto.randomUUID(),
        tripId: native,
        url: `/trips/${native}/budget`,
        method: 'POST',
        body: {},
        status: 'pending',
        createdAt: 1,
        attempts: 0,
        lastError: null,
        resource: 'budgetItems',
        entityId: null,
      });
    const before = await original();
    if (kind === 'own-financial') expect(await draft().inspect()).toBeNull();
    else await expect(draft().inspect()).rejects.toThrow();
    await expect(draft().withdraw(s.row.id)).rejects.toThrow();
    expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
    await unchanged(before);
  }
);
it('refuses a financial original present only in a terminal journal', async () => {
  const s = await store.retain(input()),
    domains = need(originalCommandDomains(undefined));
  const row = {
    id: s.row.id,
    tripId: native,
    url: `/trips/${native}/budget`,
    method: 'POST' as const,
    body: {},
    status: 'pending' as const,
    createdAt: 1,
    attempts: 0,
    lastError: null,
  };
  domains.expense_bundles.push({
    id: row.id,
    row,
    row_sha256: await packingDependencyHash(row, true),
    state: 'cancelled',
    proof: { retained: true },
  });
  const archive = originalCommandMetadata(undefined, 'expense_bundles', domains.expense_bundles);
  expect(originalCommandDomains(archive)?.expense_bundles).toHaveLength(1);
  await offlineDb.syncMeta.put(archive);
  await expect(draft().withdraw(s.row.id)).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
});
it.each(['bytes', 'selection', 'missing-file'] as const)('preserves but refuses a %s mismatch', async (kind) => {
  const s = await store.retain(input()),
    f = s.files[0];
  if (kind === 'bytes')
    await offlineDb.familyFileUploads.put({
      ...f,
      original: { ...f.original, blob: new Blob(['x'.repeat(f.original.sizeBytes)], { type: f.original.mimeType }) },
    });
  if (kind === 'selection') await offlineDb.familyExpenseUploads.put({ ...s.row, originalKey: 'a'.repeat(64) });
  if (kind === 'missing-file') await offlineDb.familyFileUploads.delete(f.id);
  const before = await original();
  await expect(draft().inspect()).rejects.toThrow();
  await expect(draft().withdraw(s.row.id)).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
  await unchanged(before);
});
it('rolls back a failed decision write without altering originals or admitting a read', async () => {
  const s = await store.retain(input()),
    before = await original();
  vi.spyOn(offlineDb.familyExpenseUploadWithdrawals, 'add').mockRejectedValueOnce(Error('QuotaExceededError'));
  await expect(draft().withdraw(s.row.id)).rejects.toThrow('QuotaExceededError');
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
  await unchanged(before);
  await expect(readTrip()).rejects.toThrow('Pending');
});
it('serializes withdrawals under the online writer lock and records one immutable decision', async () => {
  const s = await store.retain(input()),
    lock = await acquireQueueLock(captureReadSession(), 'exclusive', true);
  let settled = false;
  const one = draft()
    .withdraw(s.row.id)
    .then((v) => {
      settled = true;
      return v;
    });
  await new Promise((r) => setTimeout(r, 10));
  expect(settled).toBe(false);
  need(lock)();
  const decisions = await Promise.all([one, draft().withdraw(s.row.id)]);
  expect(decisions[0]).toEqual(decisions[1]);
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(1);
});
it('refuses a financial request inserted while waiting for the shared writer lock', async () => {
  const s = await store.retain(input()),
    lock = await acquireQueueLock(captureReadSession(), 'exclusive', true),
    pending = draft().withdraw(s.row.id),
    result = expect(pending).rejects.toThrow();
  await offlineDb.mutationQueue.add({
    id: s.row.id,
    tripId: native,
    url: `/trips/${native}/budget`,
    method: 'POST',
    body: {},
    status: 'pending',
    createdAt: 1,
    attempts: 0,
    lastError: null,
    resource: 'budgetItems',
    entityId: null,
  });
  need(lock)();
  await result;
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
});
it('an ended source refuses inspection and withdrawal without touching originals', async () => {
  const s = await store.retain(input()),
    local = draft(),
    before = await original();
  live = false;
  await expect(local.inspect()).rejects.toThrow();
  await expect(local.withdraw(s.row.id)).rejects.toThrow();
  await unchanged(before);
});
it.each(['future', 'orphan', 'foreign', 'changed-key'] as const)(
  'preserves %s withdrawals, blocks admission and exports opaque values',
  async (kind) => {
    const s = await store.retain(input()),
      decision = await draft().withdraw(s.row.id);
    const bad = {
      ...decision,
      ...(kind === 'future'
        ? { format: 'family.expense-upload-withdrawal.v99' }
        : kind === 'orphan'
          ? { id: crypto.randomUUID() }
          : kind === 'foreign'
            ? { owner: { ...decision.owner, source: 'https://foreign.invalid' } }
            : { selectionKey: 'f'.repeat(64) }),
    };
    await offlineDb.familyExpenseUploadWithdrawals.put(bad as never);
    await expect(draft().inspect()).rejects.toThrow();
    await expect(readTrip()).rejects.toThrow();
    await expect(clearAll()).rejects.toThrow('retained');
    const out = await prepareOriginalWorkExport();
    try {
      const e = JSON.parse(await out.blob.text());
      expect(e.format).toBe('family.original-work.v8');
      expect(e.payload).toContain(bad.format);
    } finally {
      out.dispose();
    }
    expect(await offlineDb.familyExpenseUploadWithdrawals.get(bad.id)).toEqual(bad);
  }
);

const recovery = () => ({
  expenseUploads: createPlannerExpenseUploadDraftRecovery(fixture.repo, importTrip, {
    source: () => importOwner.source,
    current: () => live,
  }),
  inspect: vi.fn(async () => null),
  export: vi.fn(async () => {}),
});
it('discovers the whole unsubmitted draft at startup before authenticated recovery and never prepares or sends it', async () => {
  const s = await store.retain(input()),
    r = recovery();
  remote.mockClear();
  const network = vi.spyOn(fixture.repo, 'session').mockRejectedValue(Error('No Auth'));
  activateFamilyFrontend();
  render(
    createElement(FamilyPlannerTaskRecovery, { recovery: r, problem: { current: () => live, retry: async () => {} } })
  );
  await screen.findByRole('region', { name: 'Unsubmitted expense draft' });
  expect(screen.getByText(/2 receipts retained; 0 registered/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry original request: Expense' })).not.toBeInTheDocument();
  expect(r.inspect).not.toHaveBeenCalled();
  expect(remote).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await store.read(s.row.id)).toEqual(s);
});
it('requires confirmation for offline draft cancellation then requests a fresh canonical read', async () => {
  const s = await store.retain(input()),
    r = recovery(),
    retry = vi.fn(async () => {});
  setForcedOffline(true);
  activateFamilyFrontend();
  render(createElement(FamilyPlannerTaskRecovery, { recovery: r, problem: { current: () => live, retry } }));
  const cancel = await screen.findByRole('button', { name: 'Cancel draft…' });
  expect(cancel).toBeEnabled();
  fireEvent.click(cancel);
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
  expect(retry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep draft' }));
  expect(screen.queryByRole('button', { name: 'Confirm cancel draft' })).not.toBeInTheDocument();
  fireEvent.click(cancel);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm cancel draft' }));
  await waitFor(() => expect(retry).toHaveBeenCalledOnce());
  expect(await offlineDb.familyExpenseUploadWithdrawals.get(s.row.id)).toBeDefined();
  expect(await store.read(s.row.id)).toEqual(s);
  expect(r.inspect).not.toHaveBeenCalled();
});
it('checks retained draft bytes offline without a financial request', async () => {
  await store.retain(input());
  setForcedOffline(true);
  const r = recovery();
  activateFamilyFrontend();
  render(
    createElement(FamilyPlannerTaskRecovery, { recovery: r, problem: { current: () => live, retry: async () => {} } })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Check retained draft' }));
  await screen.findByText('The original draft and receipt bytes are intact.');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(r.inspect).not.toHaveBeenCalled();
});
it('shows read-only startup inspection and export while disabling draft cancellation', async () => {
  await store.retain(input());
  const r = recovery(),
    release = installReadOnlySession();
  try {
    activateFamilyFrontend();
    render(
      createElement(FamilyPlannerTaskRecovery, { recovery: r, problem: { current: () => live, retry: async () => {} } })
    );
    expect(await screen.findByRole('button', { name: 'Cancel draft…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check retained draft' })).toBeEnabled();
  } finally {
    cleanup();
    release();
  }
});
it('lets an existing financial original take precedence over local draft recovery', async () => {
  const s = await store.retain(input()),
    r = recovery();
  await offlineDb.mutationQueue.add({
    id: s.row.id,
    tripId: native,
    url: `/trips/${native}/budget`,
    method: 'POST',
    body: {},
    status: 'pending',
    createdAt: 1,
    attempts: 0,
    lastError: null,
    resource: 'budgetItems',
    entityId: null,
  });
  activateFamilyFrontend();
  render(
    createElement(FamilyPlannerTaskRecovery, { recovery: r, problem: { current: () => live, retry: async () => {} } })
  );
  await waitFor(() => expect(r.inspect).toHaveBeenCalledOnce());
  expect(screen.queryByRole('button', { name: 'Cancel draft…' })).not.toBeInTheDocument();
  expect(await offlineDb.familyExpenseUploadWithdrawals.count()).toBe(0);
});
it('refuses a draft controller after its recovery panel is no longer visible', async () => {
  const s = await store.retain(input());
  let visible = true;
  const found = await recovery().expenseUploads.inspect(() => visible);
  expect(found).not.toBeNull();
  visible = false;
  await expect(need(found).check()).rejects.toThrow();
  await expect(need(found).withdraw()).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploadWithdrawals.get(s.row.id)).toBeUndefined();
});
it('keeps a failed cancellation recoverable in the panel without automatic resubmission', async () => {
  const s = await store.retain(input()),
    r = recovery(),
    retry = vi.fn(async () => {});
  activateFamilyFrontend();
  render(createElement(FamilyPlannerTaskRecovery, { recovery: r, problem: { current: () => live, retry } }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel draft…' }));
  const add = vi
    .spyOn(offlineDb.familyExpenseUploadWithdrawals, 'add')
    .mockRejectedValueOnce(Error('Decision write failed'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm cancel draft' }));
  await screen.findByText(
    'This recovery action could not be confirmed. Inspect or export the saved original before trying again.'
  );
  expect(screen.queryByText('Decision write failed')).toBeNull();
  await screen.findByRole('button', { name: 'Cancel draft…' });
  expect(add).toHaveBeenCalledOnce();
  expect(retry).not.toHaveBeenCalled();
  expect(await store.read(s.row.id)).toEqual(s);
});
it('round-trips the complete withdrawal and 17 MiB receipt through the existing v6 binary container', async () => {
  const args = input();
  args.files = [new File([new Uint8Array(17 * 1024 * 1024).fill(159)], 'large.pdf', { type: 'application/pdf' })];
  const s = await store.retain(args),
    decision = await draft().withdraw(s.row.id),
    out = await prepareOriginalWorkExport();
  try {
    expect(out.filename).toBe('family-original-work-v6.ftwork');
    const decoded = await readOriginalWorkPackage(out.blob);
    expect(decoded.binaryBytes).toBe(17 * 1024 * 1024);
    const data = decoded.data as {
      expense_upload_withdrawals: Array<{ row: typeof decision }>;
      expense_upload_selections: Array<{ row: typeof s.row }>;
      file_upload_originals: Array<{ row: (typeof s.files)[number] }>;
    };
    expect(data.expense_upload_withdrawals[0].row).toEqual(decision);
    expect(data.expense_upload_selections[0].row).toEqual(s.row);
    expect(data.file_upload_originals[0].row.original.sha256).toBe(s.files[0].original.sha256);
    expect(await data.file_upload_originals[0].row.original.blob.arrayBuffer()).toEqual(
      await s.files[0].original.blob.arrayBuffer()
    );
  } finally {
    out.dispose();
  }
}, 30000);
it('preserves and exports an orphan withdrawal even when all parent and file originals are absent', async () => {
  const s = await store.retain(input()),
    decision = await draft().withdraw(s.row.id);
  await offlineDb.familyExpenseUploads.clear();
  await offlineDb.familyFileUploads.clear();
  await expect(clearAll()).rejects.toThrow('retained');
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  expect(await offlineDb.familyExpenseUploadWithdrawals.get(s.row.id)).toEqual(decision);
  await expect(draft().inspect()).rejects.toThrow();
  const out = await prepareOriginalWorkExport();
  try {
    const e = JSON.parse(await out.blob.text());
    expect(e.format).toBe('family.original-work.v8');
    expect(JSON.parse(e.payload).counts.expense_upload_withdrawals).toBe(1);
  } finally {
    out.dispose();
  }
});

it.each(['retained', 'partial', 'registered'] as const)(
  'normal planner startup surfaces the %s selected draft before any canonical publication',
  async (phase) => {
    const selected = await store.retain(input());
    const uploads = await openTripFileUploadStore(fixture.repo, importTrip);
    for (const file of phase === 'registered' ? selected.files : phase === 'partial' ? selected.files.slice(0, 1) : [])
      await uploads.registered(file.id, file.originalKey, {
        fileId: crypto.randomUUID(),
        storagePath: file.original.storagePath,
      });
    const before = await original();
    const boundary = new PlannerBoundaryOwner(fixture.repo, {} as never);
    const bundle = vi.fn();
    const reads = new PlannerCohortReads(fixture.repo, {} as never, bundle as never, {
      boundary,
      expenseCommands: true,
      receiptCommands: true,
      expenseBundles: true,
      source: () => importOwner.source,
      disposed: () => false,
      reset: () => {},
      tasks: () => {},
    });
    try {
      await expect(reads.load(importTrip)).rejects.toMatchObject({ code: 'planner_local_work' });
      expect(bundle).not.toHaveBeenCalled();
      expect(boundary.get()).toBeNull();
      const problem = need(boundary.getProblem());
      const recovery = need(problem.taskRecovery);
      activateFamilyFrontend();
      render(createElement(FamilyPlannerTaskRecovery, { problem, recovery }));
      await screen.findByRole('button', { name: 'Check retained draft' });
      expect(screen.getByRole('region', { name: 'Unsubmitted expense draft' })).toHaveTextContent(
        selected.row.original.desired.total
      );
      await unchanged(before);
    } finally {
      cleanup();
      reads.cancel();
    }
  }
);
