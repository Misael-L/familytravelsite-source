import { parseExpenseBundleOriginal } from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxApiAccess } from '@family/backend/lib/costs/expenseFxClient';
import { parseExpenseFxContext, type ExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import actual from '../../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { readOriginalWorkPackage } from '../../../tests/helpers/readOriginalWorkPackage';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { clearAll, clearTripData, deleteCurrentUserDb, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureReadSession } from '../../sync/readSession';
import { openExpenseUploadDraftSession } from './expenseUploadDraftSession';
import { ExpenseUploadHandoffSession } from './expenseUploadHandoffSession';
import { ExpenseUploadRegistrationSession } from './expenseUploadRegistrationSession';
import { bindExpenseUploadSelection, parseExpenseUploadSelection } from './expenseUploadSelectionContract';
import { expenseUploadSelectionState } from './expenseUploadSelectionState';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { guardedPlannerRead } from './plannerReadGuard';
import { openTripFileUploadStore } from './tripFileUploadStore';
const sdk = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', client: {} }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
const owner = { ...importOwner, source: sdk.source };
const preflight = vi.fn(),
  fxContext = vi.fn();
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, live: boolean;
let scope: ReturnType<typeof parseExpenseScope>;
const seed = parseExpenseFxApiAccess(actual.records.direct_save_access, parseExpenseFxContext);
const desired = () => structuredClone(seed.payload.desired);
const input = () => ({
  selection_id: crypto.randomUUID(),
  query: {
    trip_id: importTrip,
    expense_id: crypto.randomUUID(),
    currency_code: 'EUR',
    reservation_id: null,
    publication: 'direct' as 'direct' | 'propose',
  },
  desired: desired(),
  fx_selection: structuredClone(seed.payload.selection) as ExpenseFxSelection,
  files: [
    new File(['%PDF-one'], 'one.pdf', { type: 'application/pdf' }),
    new File(['%PDF-two'], 'two.pdf', { type: 'application/pdf' }),
  ],
});
function environment() {
  const check = () => {
    if (!live) throw Error('Ended owner');
  };
  return { source: owner.source, scope, check, fence: async () => check(), preflight, fxContext };
}
const open = () => openExpenseUploadSelectionStore(fixture.repo, environment());
const native = () => fixture.repo.knownViews()!.ids.register('trip', importTrip);
const state = () => expenseUploadSelectionState(offlineDb, importTrip, native());
const draft = () =>
  openExpenseUploadDraftSession(fixture.repo, importTrip, { source: () => owner.source, current: () => live });
type FxQuery = Parameters<NonNullable<Parameters<typeof openExpenseUploadSelectionStore>[1]['fxContext']>>[0];
const response = (q: FxQuery) => {
  const value = structuredClone(seed);
  value.payload.money.scope = structuredClone(scope);
  value.payload.money.expense_id = q.expense_id;
  value.payload.desired = structuredClone(q.desired);
  value.payload.selection = structuredClone(q.selection);
  return value;
};
beforeEach(async () => {
  fixture = await familyImportFixture(owner);
  await fixture.repo.session();
  await fixture.repo.views();
  installTestLocks();
  live = true;
  sdk.source = owner.source;
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION', 'local-original-v1');
  scope = parseExpenseScope({
    ...seed.payload.money.scope,
    user_id: owner.user_id,
    person_id: owner.person_id,
    family_id: owner.family_id,
    trip_id: importTrip,
  });
  preflight.mockReset().mockImplementation(async (q) => ({
    format: 'family.expense-bundle-upload-preflight.v1',
    scope,
    expense_id: q.expense_id,
    publication: q.publication,
    targets: { currency_code: q.currency_code, reservation_id: q.reservation_id },
    observation: seed.payload.money.observation,
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: true, commands: true, native_controls: true },
  }));
  fxContext.mockReset().mockImplementation(async (q) => response(q));
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it.each(['direct', 'propose'] as const)(
  'retains exact FX provenance and receipt bytes atomically for %s without a command',
  async (publication) => {
    const args = input();
    args.query.publication = publication;
    const selected = await (await open()).retain(args);
    expect(selected.row.original.format).toBe('family.expense-upload-selection.v2');
    expect(selected.row.original).toMatchObject({
      fx_selection: args.fx_selection,
      desired: args.desired,
      publication,
    });
    expect(await Promise.all(selected.files.map((f) => f.original.blob.text()))).toEqual(['%PDF-one', '%PDF-two']);
    expect(selected.files.every((f) => f.state === 'retained' && f.result === null)).toBe(true);
    expect((await state()).pending).toEqual([selected.row]);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(fxContext).toHaveBeenCalledTimes(2);
    expect(preflight).toHaveBeenCalledTimes(2);
    expect(fxContext).toHaveBeenCalledWith({
      trip_id: importTrip,
      expense_id: args.query.expense_id,
      desired: args.desired,
      selection: args.fx_selection,
      file_ids: [],
    });
  }
);
it('keeps v1 descriptors byte-for-byte unchanged and does not require an FX context for them', async () => {
  const args = input(),
    { fx_selection: _, ...legacy } = args;
  const selected = await (await open()).retain(legacy);
  expect(selected.row.original.format).toBe('family.expense-upload-selection.v1');
  expect(Object.prototype.hasOwnProperty.call(selected.row.original, 'fx_selection')).toBe(false);
  expect(JSON.stringify(parseExpenseUploadSelection(selected.row.original))).toBe(
    JSON.stringify(selected.row.original)
  );
  expect(fxContext).not.toHaveBeenCalled();
});
it('freezes selection, provenance, desired body and File identities before the first read', async () => {
  const args = input(),
    expected = structuredClone(args.fx_selection),
    original = structuredClone(args.desired);
  let finish: () => void = () => {};
  const wait = new Promise<void>((r) => {
    finish = r;
  });
  const base = preflight.getMockImplementation()!;
  preflight.mockImplementationOnce(async (q) => {
    await wait;
    return base(q);
  });
  const pending = (await open()).retain(args);
  if (args.fx_selection.mode === 'replace') args.fx_selection.rate = '9';
  args.desired.name = 'Changed';
  args.query.expense_id = crypto.randomUUID();
  args.files.splice(0, 2, new File(['other'], 'other.pdf', { type: 'application/pdf' }));
  finish();
  const selected = await pending;
  expect(selected.row.original).toMatchObject({ fx_selection: expected, desired: original });
  expect(selected.files.map((f) => f.original.originalName)).toEqual(['one.pdf', 'two.pdf']);
});
it.each([
  'missing context',
  'closed qualification',
  'missing API admission',
  'native API admission',
  'foreign session',
  'foreign expense',
  'changed desired',
  'changed selection',
  'stale revision',
  'changed target',
  'unselected receipts',
  'missing authority',
] as const)('refuses %s before retaining any local bytes', async (kind) => {
  const env = environment();
  if (kind === 'missing context') env.fxContext = undefined as never;
  else if (kind === 'closed qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  else
    fxContext.mockImplementation(async (q) => {
      const a: any = response(q),
        c = a.payload;
      if (kind === 'missing API admission') a.admission.commands = false;
      if (kind === 'native API admission') a.admission.native_controls = true;
      if (kind === 'foreign session') c.money.scope.session_id = crypto.randomUUID();
      if (kind === 'foreign expense') c.money.expense_id = crypto.randomUUID();
      if (kind === 'changed desired') c.desired.name = 'Other';
      if (kind === 'changed selection') c.selection.provenance.effective_at = '2026-12-05T00:00:00.000000Z';
      if (kind === 'stale revision') c.money.observation.trip_revision++;
      if (kind === 'changed target') c.fx_targets.trip_target = { currency_code: 'JPY', minor_unit: 0 };
      if (kind === 'unselected receipts')
        c.receipt_files = [{ file_id: crypto.randomUUID(), state_sha256: 'a'.repeat(64) }];
      if (kind === 'missing authority') c.money.authority.direct = false;
      return a;
    });
  await expect((await openExpenseUploadSelectionStore(fixture.repo, env)).retain(input())).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('rechecks FX targets after hashing and retains nothing if the Trip target changed', async () => {
  fxContext
    .mockImplementationOnce(async (q) => response(q))
    .mockImplementationOnce(async (q) => {
      const a: any = response(q);
      a.payload.fx_targets.trip_target = null;
      return a;
    });
  await expect((await open()).retain(input())).rejects.toThrow();
  expect(fxContext).toHaveBeenCalledTimes(2);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
});
it('rolls back all FX metadata and byte rows together if parent retention fails', async () => {
  vi.spyOn(offlineDb.familyExpenseUploads, 'add').mockRejectedValueOnce(Error('QuotaExceededError'));
  await expect((await open()).retain(input())).rejects.toThrow('QuotaExceededError');
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('racing tabs retain one complete FX draft and no interleaved receipt set', async () => {
  const one = await open(),
    two = await open();
  const results = await Promise.allSettled([one.retain(input()), two.retain(input())]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await offlineDb.familyExpenseUploads.count()).toBe(1);
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
});
it('preserves a cold FX draft after cache cleanup and reopening without another context request', async () => {
  const saved = await (await open()).retain(input());
  const beforeCalls = fxContext.mock.calls.length;
  await expect(clearAll()).rejects.toThrow('retained');
  await clearTripData(native());
  await deleteCurrentUserDb();
  await reopenForUser(owner.native_user);
  scope = { ...scope, session_id: crypto.randomUUID() };
  expect(await (await open()).read(saved.row.id)).toEqual(saved);
  expect(fxContext).toHaveBeenCalledTimes(beforeCalls);
});
it('detects target/provenance tampering and leaves every original byte preserved', async () => {
  const saved = await (await open()).retain(input()),
    changed = structuredClone(saved.row);
  if (
    changed.original.format === 'family.expense-upload-selection.v2' &&
    changed.original.fx_selection.mode === 'replace'
  )
    changed.original.fx_selection.provenance = { kind: 'manual', effective_at: '2026-12-05T00:00:00.000000Z' };
  await offlineDb.familyExpenseUploads.put(changed);
  await expect((await open()).read(saved.row.id)).rejects.toThrow();
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
});
it('keeps FX pending even when each receipt was separately marked confirmed', async () => {
  const saved = await (await open()).retain(input()),
    uploads = await openTripFileUploadStore(fixture.repo, importTrip);
  for (const f of saved.files) {
    await uploads.registered(f.id, f.originalKey, { fileId: crypto.randomUUID(), storagePath: f.original.storagePath });
    await uploads.confirmed(f.id, f.originalKey);
  }
  expect((await state()).pending).toEqual([saved.row]);
  await expect(uploads.assertSettled()).rejects.toThrow();
  await expect(
    guardedPlannerRead(
      captureReadSession(),
      { uuid: importTrip, native: native(), blockUploads: true },
      () => Error('FX draft pending'),
      async () => true
    )
  ).rejects.toThrow('FX draft pending');
});
it('allows read-only inspection but refuses new FX retention and withdrawal', async () => {
  const saved = await (await open()).retain(input()),
    release = installReadOnlySession();
  try {
    expect((await draft().inspect())?.row).toEqual(saved.row);
    await expect((await open()).retain(input())).rejects.toThrow('read only');
    await expect(draft().withdraw(saved.row.id)).rejects.toThrow('read only');
  } finally {
    release();
  }
});
it('withdraws the draft locally without deleting receipts or creating financial evidence', async () => {
  const saved = await (await open()).retain(input()),
    decision = await draft().withdraw(saved.row.id);
  expect((await state()).withdrawn).toEqual([saved.row]);
  expect((await state()).pending).toEqual([]);
  expect(decision.selectionKey).toBe(saved.row.originalKey);
  expect(await (await open()).read(saved.row.id)).toEqual(saved);
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('exports the exact FX draft and 17 MiB receipt through the existing lossless binary package', async () => {
  const args = input();
  args.files = [new File([new Uint8Array(17 * 1024 * 1024).fill(159)], 'large.pdf', { type: 'application/pdf' })];
  const saved = await (await open()).retain(args),
    out = await prepareOriginalWorkExport();
  try {
    expect(out.filename).toBe('family-original-work-v6.ftwork');
    const decoded = await readOriginalWorkPackage(out.blob),
      data = decoded.data as any;
    expect(data.expense_upload_selections[0].row).toEqual(saved.row);
    expect(await data.file_upload_originals[0].row.original.blob.arrayBuffer()).toEqual(
      await saved.files[0].original.blob.arrayBuffer()
    );
    expect(decoded.binaryBytes).toBe(17 * 1024 * 1024);
  } finally {
    out.dispose();
  }
}, 30000);
it('does not route an FX draft through legacy registration or financial handoff', async () => {
  const saved = await (await open()).retain(input()),
    readFiles = vi.fn(),
    observe = vi.fn(),
    prepare = vi.fn();
  preflight.mockClear();
  fxContext.mockClear();
  await expect(
    new ExpenseUploadRegistrationSession(fixture.repo, environment()).register(saved.row.id)
  ).rejects.toThrow();
  await expect(
    new ExpenseUploadHandoffSession(fixture.repo, environment(), { readFiles, observe, prepare }).prepare(saved.row.id)
  ).rejects.toThrow();
  expect(preflight).not.toHaveBeenCalled();
  expect(fxContext).not.toHaveBeenCalled();
  expect(readFiles).not.toHaveBeenCalled();
  expect(observe).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await (await open()).read(saved.row.id)).toEqual(saved);
});
it('refuses binding v2 to an otherwise matching valid legacy bundle', async () => {
  const store = await open(),
    before = await store.retain(input()),
    uploads = await openTripFileUploadStore(fixture.repo, importTrip);
  for (const file of before.files)
    await uploads.registered(file.id, file.originalKey, {
      fileId: crypto.randomUUID(),
      storagePath: file.original.storagePath,
    });
  const saved = await store.read(before.row.id),
    p = saved.row.original;
  const original = parseExpenseBundleOriginal({
    format: 'family.expense-bundle-intent.v1',
    source_url: owner.source,
    command: {
      format: 'family.expense-bundle-command.v1',
      operation_id: p.selection_id,
      expense_id: p.expense_id,
      scope: p.scope,
      action: 'create',
      publication: p.publication,
      targets: p.targets,
      desired: p.desired,
      observation: seed.payload.money.observation,
      receipt_files: saved.files
        .map((f) => ({ file_id: f.result!.fileId, state_sha256: 'a'.repeat(64) }))
        .sort((a, b) => a.file_id.localeCompare(b.file_id)),
    },
  });
  expect(() => bindExpenseUploadSelection(saved, original)).toThrow();
  if (p.format !== 'family.expense-upload-selection.v2') throw Error('missing FX draft');
  const { fx_selection: _, ...base } = p;
  const legacy = { ...base, format: 'family.expense-upload-selection.v1' as const };
  expect(bindExpenseUploadSelection({ ...saved, row: { ...saved.row, original: legacy } }, original)).toEqual(original);
  expect((await store.read(saved.row.id)).row.original).toEqual(p);
});
it('refuses unknown formats and malformed FX selections without downgrading them', async () => {
  const saved = await (await open()).retain(input()),
    value: any = structuredClone(saved.row.original);
  for (const patch of [
    { format: 'family.expense-upload-selection.v3' },
    { format: 'family.expense-upload-selection.v1' },
    { fx_selection: { format: 'family.expense-fx-selection.v1', mode: 'preserve' } },
  ])
    expect(() => parseExpenseUploadSelection({ ...value, ...patch })).toThrow();
  expect((await (await open()).read(saved.row.id)).row).toEqual(saved.row);
});
it('checks the FX flag again inside the short retention transaction', async () => {
  const original = offlineDb.familyExpenseUploads.add.bind(offlineDb.familyExpenseUploads);
  vi.spyOn(offlineDb.familyExpenseUploads, 'add').mockImplementation((...args) => {
    vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
    return original(...args);
  });
  await expect((await open()).retain(input())).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});

it('keeps same-currency identity without inventing a historical fact', async () => {
  const args = input();
  args.fx_selection = {
    format: 'family.expense-fx-selection.v1',
    mode: 'replace',
    source: { currency_code: 'EUR', minor_unit: 2 },
    target: { currency_code: 'EUR', minor_unit: 2 },
    rate: '1',
    provenance: { kind: 'identity' },
  };
  args.desired.exchange_rate = '1';
  fxContext.mockImplementation(async (q) => {
    const a = response(q);
    if (q.selection.mode === 'replace') a.payload.fx_targets.trip_target = q.selection.target;
    return a;
  });
  const selected = await (await open()).retain(args);
  expect(selected.row.original).toMatchObject({ fx_selection: args.fx_selection });
  expect(Object.prototype.hasOwnProperty.call(selected.row.original, 'recorded_at')).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(selected.row.original, 'recorded_by_person_id')).toBe(false);
});
it('holds the old FX draft across a source switch without exposing it in the next account', async () => {
  const store = await open(),
    saved = await store.retain(input());
  await fixture.switchTo({ ...owner, source: 'https://other.invalid' });
  await expect(store.read(saved.row.id)).rejects.toThrow();
  await fixture.switchTo(owner);
  expect(await (await open()).read(saved.row.id)).toEqual(saved);
});
it('retains an explicit UTC rate time exactly as selected', async () => {
  const args = input();
  if (args.fx_selection.mode === 'replace')
    args.fx_selection.provenance = { kind: 'manual', effective_at: '2026-12-05T10:11:12.123456Z' };
  const saved = await (await open()).retain(args);
  expect(saved.row.original).toMatchObject({ fx_selection: args.fx_selection });
});
