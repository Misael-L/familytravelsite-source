import { extractBookingFiles } from '@family/backend/booking-import';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importDocument, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import {
  clearAll,
  clearTripData,
  currentOfflineDatabase,
  deleteCurrentUserDb,
  offlineDb,
  reopenForUser,
} from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
beforeEach(async () => {
  fixture = await familyImportFixture();
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
});
async function retained(files = [importDocument()]) {
  const store = await openFamilyImportStore(fixture.repo, importTrip),
    id = `family-local-${crypto.randomUUID()}`;
  await store.create(id, files);
  const parsed = await extractBookingFiles(files);
  const snapshot = await store.complete(id, {
    items: parsed.items.map(familyImportPreview),
    warnings: parsed.warnings,
  });
  return { store, id, snapshot };
}
it('retains two identically named source files separately and maps each parsed item to the right bytes', async () => {
  const first = importDocument('same.html', 'First event'),
    second = importDocument('same.html', 'Second event');
  const { store, id, snapshot } = await retained([first, second]);
  expect(snapshot.documents).toHaveLength(2);
  expect(new Set(snapshot.documents.map((d) => d.id)).size).toBe(2);
  expect(snapshot.items.map((i) => i.documentId)).toEqual(snapshot.documents.map((d) => d.id));
  const files = await store.files(id);
  expect(await files[0].text()).toBe(await first.text());
  expect(await files[1].text()).toBe(await second.text());
  expect(files.map((f) => [f.name, f.type, f.lastModified])).toEqual([
    ['same.html', 'text/html', 123],
    ['same.html', 'text/html', 123],
  ]);
});
it('retains multiple items from one document with stable separate item identities', async () => {
  const file = new File(
    [
      '<script type="application/ld+json">[{"@type":"EventReservation","reservationFor":{"name":"First"}},{"@type":"EventReservation","reservationFor":{"name":"Second"}}]</script>',
    ],
    'multi.html'
  );
  const { snapshot } = await retained([file]);
  expect(snapshot.items.map((i) => i.original.title)).toEqual(['First', 'Second']);
  expect(new Set(snapshot.items.map((i) => i.id)).size).toBe(2);
  expect(new Set(snapshot.items.map((i) => i.documentId)).size).toBe(1);
});
it('persists edited review and explicit file/cost/stay requests without changing parser facts or sending a command', async () => {
  const { store, id, snapshot } = await retained(),
    original = snapshot.items[0];
  const next = await store.review(id, original.id, 0, {
    kind: 'reviewed',
    item: { ...original.original, title: 'Reviewed', metadata: { price: '99.0010', priceCurrency: 'JPY' } },
    followups: { attachDocumentIds: [original.documentId], createExpense: true, createStay: true },
  });
  expect(next.items[0]).toMatchObject({
    revision: 1,
    decision: 'reviewed',
    original: original.original,
    reviewed: { title: 'Reviewed', metadata: { price: '99.0010' } },
    followups: { createExpense: true, createStay: true },
  });
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('two reviewers cannot overwrite a newer retained decision with the same revision', async () => {
  const { store, id, snapshot } = await retained(),
    row = snapshot.items[0];
  const outcomes = await Promise.allSettled([
    store.review(id, row.id, 0, { kind: 'skipped' }),
    store.review(id, row.id, 0, {
      kind: 'reviewed',
      item: row.original,
      followups: { attachDocumentIds: [], createExpense: false, createStay: false },
    }),
  ]);
  expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect((await store.read(id)).items[0].revision).toBe(1);
});
it('foreign source documents and rewritten item provenance are refused atomically', async () => {
  const { store, id, snapshot } = await retained(),
    other = await retained(),
    row = snapshot.items[0];
  await expect(
    store.review(id, row.id, 0, {
      kind: 'reviewed',
      item: row.original,
      followups: { attachDocumentIds: [other.snapshot.documents[0].id], createExpense: false, createStay: false },
    })
  ).rejects.toThrow();
  await expect(
    store.review(id, row.id, 0, {
      kind: 'reviewed',
      item: { ...row.original, source: { ...row.original.source, fileIndex: 5 } },
      followups: { attachDocumentIds: [], createExpense: false, createStay: false },
    })
  ).rejects.toThrow();
  expect((await store.read(id)).items[0]).toEqual(row);
});
it('a repeated completion cannot replace parsed facts after review has begun', async () => {
  const { store, id, snapshot } = await retained(),
    row = snapshot.items[0];
  await store.review(id, row.id, 0, { kind: 'skipped' });
  const next = await store.complete(id, {
    items: [{ ...row.original, title: 'Changed by later parser' }],
    warnings: ['later'],
  });
  expect(next.items[0]).toMatchObject({ id: row.id, original: row.original, decision: 'skipped', revision: 1 });
  expect(next.job.warnings).toEqual(snapshot.job.warnings);
});
it('a failed durable document write aborts the job and every document together', async () => {
  const store = await openFamilyImportStore(fixture.repo, importTrip),
    id = `family-local-${crypto.randomUUID()}`;
  vi.spyOn(offlineDb.familyImportDocuments, 'bulkAdd').mockRejectedValueOnce(new Error('quota'));
  await expect(store.create(id, [importDocument()])).rejects.toThrow('quota');
  expect(await offlineDb.familyImportJobs.count()).toBe(0);
  expect(await offlineDb.familyImportDocuments.count()).toBe(0);
});
it('cache eviction and sign-out preserve retained reviews and source bytes', async () => {
  const { store, id, snapshot } = await retained(),
    row = snapshot.items[0];
  await store.review(id, row.id, 0, { kind: 'skipped' });
  await clearTripData(1);
  await expect(clearAll()).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  const restored = await (await openFamilyImportStore(fixture.repo, importTrip)).read(id);
  expect(restored.items[0]).toMatchObject({ id: row.id, decision: 'skipped', revision: 1 });
  expect(await restored.documents[0].blob.text()).toBe(await snapshot.documents[0].blob.text());
});
it('source aliases and different Trips cannot read or edit an original review', async () => {
  const { store, id } = await retained();
  await expect(
    (await openFamilyImportStore(fixture.repo, '22222222-2222-4222-8222-222222222222')).read(id)
  ).rejects.toThrow();
  await fixture.switchTo({ ...importOwner, source: 'http://localhost:55331' });
  await expect(store.read(id)).rejects.toThrow();
  await expect((await openFamilyImportStore(fixture.repo, importTrip)).read(id)).rejects.toMatchObject({ status: 404 });
});
it('a changed context during hashing cannot create even a partial original job', async () => {
  const store = await openFamilyImportStore(fixture.repo, importTrip),
    file = importDocument();
  let release!: (value: ArrayBuffer) => void;
  const bytes = await file.arrayBuffer();
  vi.spyOn(file, 'arrayBuffer').mockReturnValue(
    new Promise((r) => {
      release = r;
    })
  );
  const old = currentOfflineDatabase(),
    pending = store.create(`family-local-${crypto.randomUUID()}`, [file]),
    refused = expect(pending).rejects.toThrow();
  await fixture.switchTo({ ...importOwner, source: 'http://localhost:55331' });
  release(bytes);
  await refused;
  expect(await offlineDb.familyImportJobs.count()).toBe(0);
  await fixture.switchTo(importOwner);
  expect(currentOfflineDatabase().name).toBe(old.name);
  expect(await offlineDb.familyImportJobs.count()).toBe(0);
});
it('read-only recovery can inspect retained work but cannot change a review', async () => {
  const { id, snapshot } = await retained(),
    release = installReadOnlySession();
  try {
    const store = await openFamilyImportStore(fixture.repo, importTrip);
    expect((await store.read(id)).items).toHaveLength(1);
    await expect(store.review(id, snapshot.items[0].id, 0, { kind: 'skipped' })).rejects.toThrow();
  } finally {
    release();
  }
});
it('missing documents or item rows refuse incomplete recovery without deleting remaining work', async () => {
  const { store, id, snapshot } = await retained();
  await offlineDb.familyImportItems.delete(snapshot.items[0].id);
  await expect(store.read(id)).rejects.toThrow('incomplete');
  expect(await offlineDb.familyImportDocuments.count()).toBe(1);
});
it('changed source bytes are rejected before they can be reparsed or attached', async () => {
  const { store, id, snapshot } = await retained(),
    doc = snapshot.documents[0];
  await offlineDb.familyImportDocuments.update(doc.id, { blob: new Blob(['x'.repeat(doc.bytes)]) });
  await expect(store.files(id)).rejects.toThrow('differs');
  expect(await offlineDb.familyImportItems.count()).toBe(1);
});
it('unknown future journal versions stay retained and prevent destructive cache clearing', async () => {
  const { store, id } = await retained();
  await offlineDb.familyImportJobs.update(id, { format: 'future' as never });
  await expect(store.read(id)).rejects.toThrow('unsupported');
  await expect(clearAll()).rejects.toThrow();
  expect(await offlineDb.familyImportDocuments.count()).toBe(1);
});
it('the lossless original-work export includes exact retained job, review and document bytes', async () => {
  const { id, snapshot } = await retained(),
    prepared = await prepareOriginalWorkExport();
  try {
    const envelope = JSON.parse(await prepared.blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(envelope.format).toBe('family.original-work.v4');
    expect(payload.automatic_replay).toBe(false);
    expect(payload.counts.booking_import_reviews).toEqual({
      familyImportJobs: 1,
      familyImportDocuments: 1,
      familyImportItems: 1,
    });
    expect(envelope.payload).toContain(id);
    expect(envelope.payload).toContain(snapshot.items[0].id);
    const binary = payload.graph.nodes.find((n: { kind: string }) => n.kind === 'blob');
    expect(binary.sha256).toBe(snapshot.documents[0].sha256);
    expect(binary.size).toBe(snapshot.documents[0].bytes);
  } finally {
    prepared.dispose();
  }
});
