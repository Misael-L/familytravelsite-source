import { parseExactExpenseDesired, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseBundleSqlFixture.json';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { clearAll, clearTripData, deleteCurrentUserDb, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureReadSession } from '../../sync/readSession';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { guardedPlannerRead } from './plannerReadGuard';
import { openTripFileUploadStore } from './tripFileUploadStore';

let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
let scope: ReturnType<typeof parseExpenseScope>, live: boolean;
const preflight = vi.fn(),
  fence = vi.fn();
const file = (name = 'receipt.pdf', body = '%PDF-selected') => new File([body], name, { type: 'application/pdf' });
const query = () => ({
  trip_id: importTrip,
  expense_id: crypto.randomUUID(),
  currency_code: 'USD',
  reservation_id: null,
  publication: 'direct' as const,
});
function basePreflight() {
  const base = preflight.getMockImplementation();
  if (!base) throw Error('Missing preflight fixture');
  return base;
}
const input = () => ({
  selection_id: crypto.randomUUID(),
  query: query(),
  desired: structuredClone(parseExactExpenseDesired(wire.fixtures.bundle_direct_original.desired, 2)),
  files: [file(), file('second.pdf', '%PDF-second')],
});
const open = () =>
  openExpenseUploadSelectionStore(fixture.repo, {
    source: importOwner.source,
    scope,
    check: () => {
      if (!live) throw Error('Ended owner');
    },
    fence,
    preflight,
  });
beforeEach(async () => {
  fixture = await familyImportFixture();
  installTestLocks();
  live = true;
  scope = parseExpenseScope({
    ...wire.fixtures.bundle_context.scope,
    user_id: importOwner.user_id,
    person_id: importOwner.person_id,
    family_id: importOwner.family_id,
    trip_id: importTrip,
  });
  fence.mockReset().mockImplementation(async () => {
    if (!live) throw Error('Ended owner');
  });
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
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
});
it('atomically retains the exact expense selection and every independently hashed upload before returning', async () => {
  const store = await open(),
    args = input(),
    retained = await store.retain(args);
  expect(retained.row.original.desired).toEqual(args.desired);
  expect(retained.row.original.uploads.map((r) => r.id)).toEqual(retained.files.map((f) => f.id));
  expect(await Promise.all(retained.files.map((f) => f.original.blob.text()))).toEqual([
    '%PDF-selected',
    '%PDF-second',
  ]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await (await open()).read(args.selection_id)).toEqual(retained);
  expect(preflight).toHaveBeenCalledTimes(2);
});
it.each(['uploads', 'commands', 'native_controls', 'costs', 'files_metadata', 'upload'] as const)(
  'refuses closed %s before any durable selection or byte retention',
  async (key) => {
    const base = basePreflight();
    preflight.mockImplementation(async (q) => {
      const p = await base(q);
      Object.assign(key in p.authority ? p.authority : p.admission, { [key]: false });
      return p;
    });
    await expect((await open()).retain(input())).rejects.toThrow();
    expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
    expect(await offlineDb.familyFileUploads.count()).toBe(0);
  }
);
it('checks admission again after conversion and hashing and retains nothing when it is revoked', async () => {
  const base = basePreflight();
  preflight.mockImplementationOnce(base).mockImplementationOnce(async (q) => {
    const p = await base(q);
    p.admission.uploads = false;
    return p;
  });
  await expect((await open()).retain(input())).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('an IndexedDB failure after adding byte rows rolls the entire selection back', async () => {
  vi.spyOn(offlineDb.familyExpenseUploads, 'add').mockRejectedValueOnce(Error('QuotaExceededError'));
  await expect((await open()).retain(input())).rejects.toThrow('QuotaExceededError');
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('takes immutable input snapshots before awaiting the first admission response', async () => {
  const base = basePreflight(),
    args = input(),
    desired = structuredClone(args.desired),
    files = [...args.files];
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  preflight.mockImplementationOnce(async (q) => {
    await wait;
    return base(q);
  });
  const store = await open(),
    pending = store.retain(args);
  args.desired.name = 'Changed';
  args.query.expense_id = crypto.randomUUID();
  args.files.splice(0, 2, file('replacement.pdf'));
  release();
  const result = await pending;
  expect(result.row.original.desired).toEqual(desired);
  expect(result.files.map((r) => r.original.originalName)).toEqual(files.map((f) => f.name));
});
it('racing tabs retain exactly one complete selection, never interleaved partial sets', async () => {
  const one = await open(),
    two = await open();
  const results = await Promise.allSettled([one.retain(input()), two.retain(input())]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await offlineDb.familyExpenseUploads.count()).toBe(1);
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
  expect((await one.list())[0].files).toHaveLength(2);
});
it('a repeated selection identity cannot replace its expense, files or registered results', async () => {
  const store = await open(),
    args = input(),
    retained = await store.retain(args);
  await expect(store.retain({ ...input(), selection_id: args.selection_id })).rejects.toThrow();
  expect(await store.read(args.selection_id)).toEqual(retained);
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
});
it('retains the complete selection through logout, cold reopen and a successor sign-in', async () => {
  const args = input(),
    before = await (await open()).retain(args);
  await clearTripData(1);
  await expect(clearAll()).rejects.toThrow('retained');
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  scope = { ...scope, session_id: crypto.randomUUID() };
  preflight.mockClear();
  const after = await (await open()).read(args.selection_id);
  expect(after).toEqual(before);
  expect(after.row.original.scope.session_id).not.toBe(scope.session_id);
  expect(preflight).not.toHaveBeenCalled();
});
it('a source/account switch preserves the previous selection and forbids reading or replacing it', async () => {
  const store = await open(),
    args = input(),
    before = await store.retain(args);
  await fixture.switchTo({ ...importOwner, source: 'https://other.invalid' });
  await expect(store.read(args.selection_id)).rejects.toThrow();
  await fixture.switchTo(importOwner);
  expect(await (await open()).read(args.selection_id)).toEqual(before);
});
it.each(['descriptor', 'bytes', 'missing-upload'] as const)(
  'refuses %s corruption while preserving the surviving originals',
  async (kind) => {
    const store = await open(),
      args = input(),
      before = await store.retain(args),
      upload = before.files[0];
    if (kind === 'descriptor')
      await offlineDb.familyExpenseUploads.put({
        ...before.row,
        original: { ...before.row.original, desired: { ...before.row.original.desired, name: 'Altered' } },
      });
    if (kind === 'bytes')
      await offlineDb.familyFileUploads.put({
        ...upload,
        original: {
          ...upload.original,
          blob: new Blob(['x'.repeat(upload.original.sizeBytes)], { type: upload.original.mimeType }),
        },
      });
    if (kind === 'missing-upload') await offlineDb.familyFileUploads.delete(upload.id);
    await expect(store.read(args.selection_id)).rejects.toThrow();
    expect(await offlineDb.familyExpenseUploads.count()).toBe(1);
    expect(await offlineDb.familyFileUploads.get(before.files[1].id)).toEqual(before.files[1]);
  }
);
it('unknown selection generations survive cache cleanup and export without becoming executable', async () => {
  const store = await open(),
    args = input(),
    before = await store.retain(args);
  const unknown = {
    ...before.row,
    original: { ...before.row.original, format: 'family.expense-upload-selection.v99' },
  };
  await offlineDb.familyExpenseUploads.put(unknown as never);
  await expect(store.list()).rejects.toThrow();
  await expect(store.retain(input())).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  expect(await offlineDb.familyExpenseUploads.get(args.selection_id)).toEqual(unknown);
  const out = await prepareOriginalWorkExport();
  try {
    const envelope = JSON.parse(await out.blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(envelope.format).toBe('family.original-work.v7');
    expect(payload.automatic_replay).toBe(false);
    expect(payload.counts.expense_upload_selections).toBe(1);
    expect(payload.counts.file_upload_originals).toBe(2);
    expect(envelope.payload).toContain('family.expense-upload-selection.v99');
  } finally {
    out.dispose();
  }
});
it('read-only recovery inspects existing bytes but cannot retain a new selection', async () => {
  const store = await open(),
    before = await store.retain(input()),
    release = installReadOnlySession();
  try {
    expect(await store.read(before.row.id)).toEqual(before);
    await expect(store.retain(input())).rejects.toThrow('read only');
  } finally {
    release();
  }
});
it('registration of every byte does not make an unfinished expense selection publishable', async () => {
  const store = await open(),
    before = await store.retain(input()),
    files = await openTripFileUploadStore(fixture.repo, importTrip);
  for (const f of before.files) {
    await files.registered(f.id, f.originalKey, { fileId: crypto.randomUUID(), storagePath: f.original.storagePath });
    await files.confirmed(f.id, f.originalKey);
  }
  await expect(files.assertSettled()).rejects.toMatchObject({ code: 'expense_upload_pending' });
  const owner = captureReadSession(),
    native = (await fixture.repo.views()).ids.register('trip', importTrip);
  await expect(
    guardedPlannerRead(
      owner,
      { uuid: importTrip, native, blockUploads: true },
      () => Error('Selection pending'),
      async () => true
    )
  ).rejects.toThrow('Selection pending');
  expect((await store.read(before.row.id)).files.every((f) => f.state === 'confirmed')).toBe(true);
});
it('an ended owner before durable admission leaves no parent or byte original', async () => {
  preflight.mockImplementationOnce(async () => {
    live = false;
    throw Error('Ended');
  });
  await expect((await open()).retain(input())).rejects.toThrow();
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('failure preparing a later file leaves no partial durable selection', async () => {
  const args = input();
  args.files[1] = file('empty.pdf', '');
  await expect((await open()).retain(args)).rejects.toThrow('invalid_trip_file_size');
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it.each(['scope', 'expense', 'publication', 'currency'] as const)(
  'refuses mismatched preflight %s without retaining bytes',
  async (kind) => {
    const base = basePreflight();
    preflight.mockImplementationOnce(async (q) => {
      const p = await base(q);
      if (kind === 'scope') p.scope = { ...scope, person_id: crypto.randomUUID() };
      if (kind === 'expense') p.expense_id = crypto.randomUUID();
      if (kind === 'publication') p.publication = 'propose';
      if (kind === 'currency') p.targets.currency_code = 'EUR';
      return p;
    });
    await expect((await open()).retain(input())).rejects.toThrow();
    expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
    expect(await offlineDb.familyFileUploads.count()).toBe(0);
  }
);
it('preserves an earlier pending standalone upload instead of mixing it into this expense', async () => {
  const uploads = await openTripFileUploadStore(fixture.repo, importTrip);
  const old = await uploads.retain(crypto.randomUUID(), await uploads.prepare(file()));
  await expect((await open()).retain(input())).rejects.toThrow('Resolve');
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await uploads.list()).toEqual([old]);
});
it('blocks retained same-Trip financial work before committing a selection', async () => {
  const native = (await fixture.repo.views()).ids.register('trip', importTrip);
  const old = {
    id: crypto.randomUUID(),
    tripId: native,
    method: 'POST' as const,
    url: `/trips/${importTrip}/budget`,
    body: {},
    createdAt: Date.now(),
    status: 'pending' as const,
    attempts: 0,
    lastError: null,
    resource: 'budgetItems',
    entityId: null,
  };
  await offlineDb.mutationQueue.add(old);
  await expect((await open()).retain(input())).rejects.toThrow();
  expect(await offlineDb.mutationQueue.get(old.id)).toEqual(old);
  expect(await offlineDb.familyExpenseUploads.count()).toBe(0);
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
});
it('a surviving selection alone remains protected and exportable after byte loss', async () => {
  const store = await open(),
    before = await store.retain(input());
  await offlineDb.familyFileUploads.clear();
  await expect(clearAll()).rejects.toThrow('retained');
  const exported = await prepareOriginalWorkExport();
  try {
    const e = JSON.parse(await exported.blob.text()),
      p = JSON.parse(e.payload);
    expect(e.format).toBe('family.original-work.v7');
    expect(p.counts.expense_upload_selections).toBe(1);
    expect(e.payload).toContain(before.row.originalKey);
  } finally {
    exported.dispose();
  }
  expect(await offlineDb.familyExpenseUploads.get(before.row.id)).toEqual(before.row);
});
it('refuses two originals falsely registered as the same file', async () => {
  const store = await open(),
    before = await store.retain(input()),
    uploads = await openTripFileUploadStore(fixture.repo, importTrip),
    id = crypto.randomUUID();
  for (const f of before.files)
    await uploads.registered(f.id, f.originalKey, { fileId: id, storagePath: f.original.storagePath });
  await expect(store.read(before.row.id)).rejects.toThrow();
  expect(await offlineDb.familyFileUploads.count()).toBe(2);
});
