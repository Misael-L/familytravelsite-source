import { extractBookingFiles } from '@family/backend/booking-import';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importDocument, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { FamilyImportSourceReview } from './FamilyImportSourceReview';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import {
  checkedImportSourceReview,
  importSourceFields,
  makeImportSourceReview,
  type ImportSourceCheck,
} from './bookingImportSourceReview';
import { createImportSourceReviewPort } from './importSourceReviewPort';

let f: Awaited<ReturnType<typeof familyImportFixture>>, native: number;
const source = () => importOwner.source;
beforeEach(async () => {
  f = await familyImportFixture();
  native = (await f.repo.views()).ids.register('trip', importTrip);
  useTripStore.setState({ trip: { id: native } as never });
});
afterEach(async () => {
  await f.close();
  vi.restoreAllMocks();
  useTripStore.setState({ trip: null });
});
async function retained(files = [importDocument()]) {
  const store = await openFamilyImportStore(f.repo, importTrip),
    jobId = `family-local-${crypto.randomUUID()}`;
  await store.create(jobId, files);
  const parsed = await extractBookingFiles(files);
  const snapshot = await store.complete(jobId, {
    items: parsed.items.map(familyImportPreview),
    warnings: parsed.warnings,
  });
  const row = snapshot.items[0],
    checks: ImportSourceCheck[] = importSourceFields(row.original).map((v) => ({
      path: v.path,
      decision: 'use',
      note: '',
    }));
  return { store, jobId, row, checks, ref: { jobId, itemId: row.id, revision: 0 } };
}
const choices = { attachDocumentIds: [], createExpense: false, createStay: false };
const port = () => createImportSourceReviewPort(f.repo, { qualified: true, source, disposed: () => false });
async function openUI(p = port(), props = {}) {
  const view = render(<FamilyImportSourceReview port={p} tripId={importTrip} {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: /Open import/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Original event/ }));
  await screen.findByRole('group', { name: 'Check each extracted field' });
  return view;
}
function confirmAll() {
  for (const s of screen.getAllByRole('combobox')) fireEvent.change(s, { target: { value: 'use' } });
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'I checked these extracted fields and chose every follow-up.' })
  );
}

it('source fields keep null, midnight, exact price and document identity separate without inventing values', async () => {
  const { row, checks } = await retained(),
    fields = importSourceFields(row.original);
  expect(fields.find((v) => v.label === 'Start date and time')?.value).toBe('2026-12-20T00:00:30+01:00');
  expect(fields.find((v) => v.label === 'End date and time')?.value).toBeNull();
  expect(fields.find((v) => v.label.endsWith('Quoted amount'))?.value).toBe('52.7500');
  expect(fields.some((v) => v.path.includes('fileName'))).toBe(false);
  expect(checkedImportSourceReview(row.original, 1, makeImportSourceReview(row.original, 1, checks)).fields).toEqual(
    checks
  );
});
it.each(['missing', 'duplicate', 'unknown', 'correction-note', 'omit-note', 'extra'] as const)(
  'refuses %s decisions atomically without claiming source review',
  async (kind) => {
    const { store, ref, checks } = await retained();
    if (kind === 'missing') checks.pop();
    if (kind === 'duplicate') checks[1] = checks[0];
    if (kind === 'unknown') checks[0].decision = 'future' as never;
    if (kind === 'correction-note') checks[0].decision = 'correct';
    if (kind === 'omit-note') checks[0].decision = 'leave_unset';
    if (kind === 'extra') Object.assign(checks[0], { unreviewed: true });
    await expect(store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices)).rejects.toThrow();
    expect((await store.read(ref.jobId)).items[0]).toMatchObject({ revision: 0, decision: 'unreviewed' });
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('persists correction and leave-unset notes, explicit follow-ups and every same-name source through cold reopen', async () => {
  const { store, ref, checks } = await retained([
    importDocument('same.html'),
    importDocument('same.html', 'Second event'),
  ]);
  checks[0] = { ...checks[0], decision: 'correct', note: 'Choose the corrected type in native details.' };
  checks[1] = { ...checks[1], decision: 'leave_unset', note: 'The document title needs replacement.' };
  const snapshot = await store.read(ref.jobId),
    followups = { attachDocumentIds: [snapshot.documents[1].id], createExpense: true, createStay: false };
  await store.reviewSource(ref.jobId, ref.itemId, 0, checks, followups);
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  const restored = await (await openFamilyImportStore(f.repo, importTrip)).read(ref.jobId);
  expect(restored.items[0]).toMatchObject({
    revision: 1,
    sourceReview: { format: 'family.import-source-review.v1', fields: checks },
    followups,
  });
  expect(restored.documents[0].id).not.toBe(restored.documents[1].id);
  expect(restored.items[0].original).toEqual(snapshot.items[0].original);
});
it('two stale source reviews cannot overwrite the first confirmed decisions', async () => {
  const { store, ref, checks } = await retained(),
    second = await openFamilyImportStore(f.repo, importTrip);
  const results = await Promise.allSettled([
    store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices),
    second.reviewSource(ref.jobId, ref.itemId, 0, checks, { ...choices, createExpense: true }),
  ]);
  expect(results.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
  expect((await store.read(ref.jobId)).items[0].revision).toBe(1);
});
it('an ordinary review change explicitly invalidates the previous source confirmation', async () => {
  const { store, ref, checks, row } = await retained();
  await store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices);
  await store.review(ref.jobId, ref.itemId, 1, {
    kind: 'reviewed',
    item: { ...row.original, title: 'Corrected event' },
    followups: choices,
  });
  expect((await store.read(ref.jobId)).items[0].sourceReview).toBeUndefined();
});
it('confirming source facts keeps previously reviewed corrections instead of overwriting them', async () => {
  const { store, ref, row, checks } = await retained();
  await store.review(ref.jobId, ref.itemId, 0, {
    kind: 'reviewed',
    item: { ...row.original, title: 'Corrected title' },
    followups: choices,
  });
  await store.reviewSource(ref.jobId, ref.itemId, 1, checks, choices);
  const item = (await store.read(ref.jobId)).items[0];
  expect(item.reviewed?.title).toBe('Corrected title');
  expect(item.original.title).toBe('Original event');
  expect(item.sourceReview).toMatchObject({ review_revision: 2 });
});
it('a failed source confirmation transaction keeps the original review and revision unchanged', async () => {
  const { store, ref, checks } = await retained();
  vi.spyOn(offlineDb.familyImportItems, 'update').mockRejectedValueOnce(Error('Local storage full'));
  await expect(store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices)).rejects.toThrow('Local storage full');
  const item = (await store.read(ref.jobId)).items[0];
  expect(item.revision).toBe(0);
  expect(item.decision).toBe('unreviewed');
  expect(item.sourceReview).toBeUndefined();
  expect(await store.files(ref.jobId)).toHaveLength(1);
});
it.each(['future', 'revision', 'original', 'fields'] as const)(
  'keeps but refuses %s source-review data rather than silently dropping it',
  async (kind) => {
    const { store, ref, checks } = await retained();
    await store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices);
    const item = (await store.read(ref.jobId)).items[0],
      receipt = structuredClone(item.sourceReview) as Record<string, unknown>;
    if (kind === 'future') receipt.format = 'future';
    if (kind === 'revision') receipt.review_revision = 8;
    if (kind === 'original') receipt.original_identity = 'changed';
    if (kind === 'fields') receipt.fields = [];
    await offlineDb.familyImportItems.update(ref.itemId, { sourceReview: receipt });
    await expect(store.read(ref.jobId)).rejects.toThrow();
    await expect(store.review(ref.jobId, ref.itemId, 1, { kind: 'skipped' })).rejects.toThrow();
    expect(await offlineDb.familyImportDocuments.count()).toBe(1);
  }
);
it('lossless recovery export retains the source review, exact notes and binary sources with replay disabled', async () => {
  const { store, ref, checks } = await retained();
  checks[0] = { ...checks[0], decision: 'correct', note: 'Exact correction note' };
  await store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices);
  const exported = await prepareOriginalWorkExport();
  try {
    const envelope = JSON.parse(await exported.blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(envelope.format).toBe('family.original-work.v4');
    expect(payload.automatic_replay).toBe(false);
    expect(envelope.payload).toContain('family.import-source-review.v1');
    expect(envelope.payload).toContain('Exact correction note');
    expect(payload.graph.nodes.some((n: { kind: string }) => n.kind === 'blob')).toBe(true);
  } finally {
    exported.dispose();
  }
});
it('list and readiness stay source, actor, current Trip and session scoped', async () => {
  const { store, ref, checks } = await retained(),
    session = await port().open(importTrip);
  expect(await session.list()).toHaveLength(1);
  await expect(session.ready(ref)).rejects.toThrow();
  await store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices);
  expect(await session.ready({ ...ref, revision: 1 })).toEqual({ ...ref, revision: 1 });
  await f.switchTo({ ...importOwner, source: 'http://localhost:55331' });
  await expect(session.list()).rejects.toThrow();
  expect(await offlineDb.familyImportJobs.count()).toBe(0);
  session.close();
});
it.each(['trip', 'closed', 'session'] as const)('retiring by %s blocks further source decisions', async (reason) => {
  const { ref, checks } = await retained(),
    session = await port().open(importTrip);
  if (reason === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
  if (reason === 'closed') session.close();
  if (reason === 'session') invalidateOfflineSession();
  await expect(session.confirm(ref, checks, choices)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('source screen requires each field and final acknowledgement before retaining review; no booking is dispatched', async () => {
  const { store, ref } = await retained();
  await openUI();
  expect(screen.getByRole('button', { name: 'Keep source review' })).toBeDisabled();
  confirmAll();
  fireEvent.click(screen.getByRole('button', { name: 'Keep source review' }));
  await screen.findByText('This source review is retained. Native booking details have not been saved.');
  const saved = (await store.read(ref.jobId)).items[0];
  expect(saved.sourceReview).toBeDefined();
  expect(saved.save).toBeUndefined();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('unmount and reopen resume the exact decisions; unsaved changes block native handoff', async () => {
  const { store, ref, checks } = await retained();
  await store.reviewSource(ref.jobId, ref.itemId, 0, checks, choices);
  const p = port(),
    next = vi.fn(async () => {}),
    view = await openUI(p, { onContinue: next });
  expect(screen.getByRole('button', { name: 'Open native booking details' })).toBeEnabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Create a linked expense' }));
  expect(screen.getByRole('button', { name: 'Open native booking details' })).toBeDisabled();
  view.unmount();
  await openUI(p, { onContinue: next });
  expect(screen.getByRole('checkbox', { name: 'Create a linked expense' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Open native booking details' }));
  await waitFor(() => expect(next).toHaveBeenCalledWith({ ...ref, revision: 1 }));
});
it('skip requires an explicit confirmation and preserves the source', async () => {
  const { store, ref } = await retained();
  const view = await openUI();
  fireEvent.click(screen.getByRole('button', { name: 'Skip this item…' }));
  expect((await store.read(ref.jobId)).items[0].decision).toBe('unreviewed');
  view.unmount();
  await openUI();
  expect(screen.queryByRole('group', { name: 'Confirm skipping item' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Skip this item…' }));
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Confirm skipping item' })).getByRole('button', { name: 'Confirm skip' })
  );
  await screen.findByText('Item explicitly skipped. Its source document is kept.');
  expect((await store.read(ref.jobId)).items[0].decision).toBe('skipped');
  expect(await store.files(ref.jobId)).toHaveLength(1);
});
it('a changed port immediately hides previous source data while its new session opens', async () => {
  await retained();
  const view = await openUI();
  const pendingPort = { open: () => new Promise<never>(() => {}) };
  view.rerender(<FamilyImportSourceReview port={pendingPort} tripId={importTrip} />);
  expect(screen.queryByRole('heading', { name: 'Original event' })).not.toBeInTheDocument();
});
it('a session-end rerender hides source fields and refuses later decisions', async () => {
  await retained();
  await openUI();
  act(() => invalidateOfflineSession());
  await screen.findByRole('alert');
  expect(screen.queryByRole('group', { name: 'Check each extracted field' })).not.toBeInTheDocument();
});
it('the source review port is unavailable unless the candidate is explicitly qualified', async () => {
  await retained();
  const denied = createImportSourceReviewPort(f.repo, { source, disposed: () => false });
  await expect(denied.open(importTrip)).rejects.toThrow('not available');
});
