import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  familyImportFixture,
  importDocument,
  importOwner,
  importTrip as trip,
} from '../../../tests/helpers/familyImport';
import { currentOfflineDatabase, invalidateOfflineSession, reopenForUser } from '../../db/offlineDb';
import { useBackgroundTasksStore } from '../../store/backgroundTasksStore';
import { clearFamilyImportJobs, familyImportStatus, startFamilyImport } from './bookingImportJobs';
import { openFamilyImportStore } from './bookingImportRetention';
const backgroundActions = { setDone: useBackgroundTasksStore.getState().setDone, setError: useBackgroundTasksStore.getState().setError };
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
beforeEach(async () => {
  fixture = await familyImportFixture();
});
afterEach(async () => {
  clearFamilyImportJobs();
  useBackgroundTasksStore.setState({ tasks: [] });
  await fixture.close();
  vi.restoreAllMocks();
  useBackgroundTasksStore.setState({ ...backgroundActions, tasks: [] });
});
it('actual async Family parsing persists price, complete source clocks and document position', async () => {
  const { repo } = fixture,
    { jobId } = await startFamilyImport(repo, trip, [importDocument()]);
  await expect
    .poll(() => familyImportStatus(repo, trip, jobId))
    .toMatchObject({
      status: 'done',
      result: {
        items: [
          {
            reservation_time: '2026-12-20T00:00:30+01:00',
            metadata: { price: '52.7500', priceCurrency: 'EUR' },
            source: { fileName: 'booking.html', index: 0, fileIndex: 0 },
          },
        ],
      },
    });
  await expect(familyImportStatus(repo, '22222222-2222-4222-8222-222222222222', jobId)).rejects.toThrow();
  await fixture.switchTo({ ...importOwner, source: 'http://localhost:55331' });
  await expect(familyImportStatus(repo, trip, jobId)).rejects.toMatchObject({ status: 404 });
});
it('an ended context cannot publish delayed extraction into a replacement session', async () => {
  let release!: (value: string) => void;
  const source = importDocument(),
    text = new Promise<string>((r) => {
      release = r;
    });
  const original = await source.text();
  vi.spyOn(source, 'text').mockReturnValue(text);
  const done = vi.spyOn(useBackgroundTasksStore.getState(), 'setDone');
  const { jobId } = await startFamilyImport(fixture.repo, trip, [source]);
  fixture.end();
  release(original);
  await new Promise((r) => setTimeout(r, 0));
  expect(done).not.toHaveBeenCalled();
  await expect(familyImportStatus(fixture.repo, trip, jobId)).rejects.toThrow();
});
it('a context change during permission checks refuses parsing before file bytes are read', async () => {
  let release!: (value: object) => void;
  vi.mocked(fixture.repo.core).mockReturnValue(
    new Promise((r) => {
      release = r;
    }) as never
  );
  const source = importDocument(),
    bytes = vi.spyOn(source, 'arrayBuffer');
  const result = startFamilyImport(fixture.repo, trip, [source]),
    rejected = expect(result).rejects.toThrow();
  await vi.waitFor(() => expect(fixture.repo.core).toHaveBeenCalled());
  fixture.end();
  release({});
  await rejected;
  expect(bytes).not.toHaveBeenCalled();
});
it('recovers exact retained results and review decisions after database close and memory loss without reparsing', async () => {
  const { repo } = fixture,
    source = importDocument(),
    { jobId } = await startFamilyImport(repo, trip, [source]);
  await expect.poll(() => familyImportStatus(repo, trip, jobId)).toMatchObject({ status: 'done' });
  const store = await openFamilyImportStore(repo, trip),
    original = await store.read(jobId),
    row = original.items[0];
  await store.review(jobId, row.id, 0, {
    kind: 'reviewed',
    item: { ...row.original, title: 'Reviewed event' },
    followups: { attachDocumentIds: [row.documentId], createExpense: true, createStay: false },
  });
  clearFamilyImportJobs();
  useBackgroundTasksStore.setState({ tasks: [] });
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  const resumed = await familyImportStatus(repo, trip, jobId);
  expect(resumed).toMatchObject({ status: 'done', result: { items: [{ title: 'Original event' }] } });
  const saved = await (await openFamilyImportStore(repo, trip)).read(jobId);
  expect(saved.items[0]).toMatchObject({
    id: row.id,
    revision: 1,
    decision: 'reviewed',
    reviewed: { title: 'Reviewed event' },
    followups: { createExpense: true },
  });
});
it('cold parsing recovers by retained job identity while ordinary progress updates replace the task object', async () => {
  const { repo } = fixture,
    id = `family-local-${crypto.randomUUID()}`,
    store = await openFamilyImportStore(repo, trip);
  await store.create(id, [importDocument()]);
  useBackgroundTasksStore.setState({
    tasks: [{ id, tripId: '101', label: 'booking.html', status: 'running', done: 0, total: 1 }],
  });
  const pending = familyImportStatus(repo, trip, id);
  useBackgroundTasksStore.setState((s) => ({ tasks: s.tasks.map((t) => ({ ...t, done: 0 })) }));
  await pending;
  await expect
    .poll(() => familyImportStatus(repo, trip, id))
    .toMatchObject({ status: 'done', result: { items: [{ title: 'Original event' }] } });
});

it('a same-owner local session retirement cannot publish a late result or an error into the next session', async () => {
  const file = importDocument();
  const original = await file.text();
  let release!: (text: string) => void;
  vi.spyOn(file, 'text').mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    })
  );
  const done = vi.spyOn(useBackgroundTasksStore.getState(), 'setDone');
  const error = vi.spyOn(useBackgroundTasksStore.getState(), 'setError');
  const { jobId } = await startFamilyImport(fixture.repo, trip, [file]);
  invalidateOfflineSession();
  release(original);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(done).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  await expect.poll(() => familyImportStatus(fixture.repo, trip, jobId)).toMatchObject({ status: 'done' });
});
