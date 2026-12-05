import { resumeTripFileUpload, type TripFileUploadAttempt } from '@family/backend/supabase/tripFileUploadAttempt';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { fileRepo } from '../../repo/fileRepo';
import { installPlannerFileUploadPort } from '../../repo/plannerFileUploadPort';
import { installPlannerReadPort } from '../../repo/plannerReadPort';
import { useTripStore } from '../../store/tripStore';
import { RetainedTripFileUploadPort } from './tripFileUploadPort';
import { openTripFileUploadStore } from './tripFileUploadStore';
vi.mock('@family/backend/supabase/tripFileUploadAttempt', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/tripFileUploadAttempt')>()),
  resumeTripFileUpload: vi.fn(),
}));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
let allowed: boolean, disposed: boolean, source: string;
let refresh: ReturnType<typeof vi.fn<(trip: string) => Promise<void>>>;
let port: RetainedTripFileUploadPort;
const fileId = '55555555-5555-4555-8555-555555555555';
function form() {
  const body = new FormData(),
    source = new File(['%PDF-private-fixture'], 'ticket.pdf', { type: 'application/pdf' });
  // jsdom FormData stringifies Node's structured-cloneable File. Preserve the
  // picker value at this test boundary; the browser qualification uses real FormData.
  body.set('file', 'native-file-fixture');
  const get = body.get.bind(body),
    getAll = body.getAll.bind(body);
  vi.spyOn(body, 'get').mockImplementation((name) => (name === 'file' ? source : get(name)));
  vi.spyOn(body, 'getAll').mockImplementation((name) => (name === 'file' ? [source] : getAll(name)));
  return body;
}
const saved = (original: TripFileUploadAttempt) => ({ fileId, storagePath: original.storagePath });
beforeEach(async () => {
  fixture = await familyImportFixture();
  const ids = (await fixture.repo.views()).ids;
  useTripStore.setState({ trip: { id: ids.register('trip', importTrip) } as never, files: [] });
  allowed = true;
  disposed = false;
  source = importOwner.source;
  vi.spyOn(fixture.repo, 'mode').mockResolvedValue('direct');
  refresh = vi.fn(async () => {
    const row = (await offlineDb.familyFileUploads.toArray())[0];
    useTripStore.setState({
      files: [
        {
          id: ids.register('file', fileId),
          trip_id: ids.register('trip', importTrip),
          original_name: 'ticket.pdf',
          filename: row.original.storagePath,
        } as never,
      ],
    });
  });
  port = makePort();
  vi.mocked(resumeTripFileUpload)
    .mockReset()
    .mockImplementation(async (_owner, original) => saved(original));
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
});
function makePort() {
  return new RetainedTripFileUploadPort(fixture.repo, {
    source: () => source,
    disposed: () => disposed,
    allowed: () => allowed,
    refresh: (trip) => refresh(trip),
  });
}
it('persists/read-verifies before sending, stores the acknowledgement, and refreshes outside the exclusive lock', async () => {
  vi.mocked(resumeTripFileUpload).mockImplementationOnce(async (_owner, original) => {
    expect(await offlineDb.familyFileUploads.get(original.id)).toMatchObject({
      originalKey: expect.any(String),
      state: 'retained',
    });
    expect(await original.blob.text()).toBe('%PDF-private-fixture');
    return saved(original);
  });
  const result = await port.upload(importTrip, form());
  expect(result.file.original_name).toBe('ticket.pdf');
  expect((await offlineDb.familyFileUploads.toArray())[0]).toMatchObject({ state: 'confirmed', result: { fileId } });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('does not send when durable retention fails', async () => {
  vi.spyOn(offlineDb.familyFileUploads, 'add').mockRejectedValueOnce(new Error('quota'));
  await expect(port.upload(importTrip, form())).rejects.toThrow('quota');
  expect(resumeTripFileUpload).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});
it('reload recovers a lost reply with the exact retained bytes and path', async () => {
  vi.mocked(resumeTripFileUpload).mockRejectedValueOnce(new Error('registration reply lost'));
  await expect(port.upload(importTrip, form())).rejects.toThrow('reply lost');
  const original = (await offlineDb.familyFileUploads.toArray())[0];
  invalidateOfflineSession();
  port = makePort();
  expect((await port.list(importTrip))[0]).toMatchObject({ id: original.id, state: 'retained' });
  await port.retry(importTrip, original.id);
  const resumed = vi.mocked(resumeTripFileUpload).mock.calls[1][1];
  expect(resumed.storagePath).toBe(original.original.storagePath);
  expect(resumed.sha256).toBe(original.original.sha256);
  expect(await resumed.blob.text()).toBe('%PDF-private-fixture');
  expect(await offlineDb.familyFileUploads.count()).toBe(1);
});
it('a failed complete refresh keeps the receipt and cold retry never sends bytes again', async () => {
  refresh.mockRejectedValueOnce(new Error('complete read failed'));
  await expect(port.upload(importTrip, form())).rejects.toThrow('complete read failed');
  const row = (await offlineDb.familyFileUploads.toArray())[0];
  expect(row.state).toBe('registered');
  invalidateOfflineSession();
  port = makePort();
  allowed = false; // Refreshing a previously confirmed outcome is not another upload.
  await port.retry(importTrip, row.id);
  expect(resumeTripFileUpload).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(2);
});
it('duplicate native invocations and simultaneous explicit retries keep one original', async () => {
  const body = form();
  vi.mocked(resumeTripFileUpload).mockRejectedValueOnce(new Error('lost'));
  const first = port.upload(importTrip, body),
    second = port.upload(importTrip, body);
  expect(first).toBe(second);
  await expect(first).rejects.toThrow('lost');
  const row = (await offlineDb.familyFileUploads.toArray())[0];
  await Promise.all([makePort().retry(importTrip, row.id), makePort().retry(importTrip, row.id)]);
  expect(resumeTripFileUpload).toHaveBeenCalledTimes(2); // first attempt, then one serialized recovery
  expect(await offlineDb.familyFileUploads.count()).toBe(1);
});
it('unsupported companions are rejected before retention or upload', async () => {
  const body = form();
  body.append('description', 'Keep with the source, never drop silently');
  await expect(port.upload(importTrip, body)).rejects.toThrow('companions');
  expect(await offlineDb.familyFileUploads.count()).toBe(0);
  expect(resumeTripFileUpload).not.toHaveBeenCalled();
});
it.each(['permission', 'layer', 'read-only'] as const)('refuses new upload after %s changes', async (kind) => {
  let release = () => {};
  if (kind === 'permission') allowed = false;
  if (kind === 'layer') fixture.repo.setLayer(importTrip, 'myDraft');
  if (kind === 'read-only') release = installReadOnlySession();
  try {
    await expect(port.upload(importTrip, form())).rejects.toThrow();
    expect(resumeTripFileUpload).not.toHaveBeenCalled();
    expect(await offlineDb.familyFileUploads.count()).toBe(0);
  } finally {
    release();
  }
});
it.each(['source', 'logout', 'route', 'dispose'] as const)(
  'does not confirm or publish after %s changes while sending',
  async (kind) => {
    const originalDb = currentOfflineDatabase();
    vi.mocked(resumeTripFileUpload).mockImplementationOnce(async (_owner, original) => {
      if (kind === 'source') source = 'https://other.invalid';
      if (kind === 'logout') invalidateOfflineSession();
      if (kind === 'route') useTripStore.setState({ trip: { id: 999 } as never });
      if (kind === 'dispose') disposed = true;
      return saved(original);
    });
    await expect(port.upload(importTrip, form())).rejects.toThrow();
    expect(refresh).not.toHaveBeenCalled();
    // Native read-only transaction inspects preservation without granting a retired host access.
    const row = await new Promise<unknown>((resolve) => {
      const request = originalDb.backendDB().transaction('familyFileUploads').objectStore('familyFileUploads').getAll();
      request.onsuccess = () => resolve(request.result[0]);
    });
    expect(row).toMatchObject({ state: 'retained' });
  }
);
it('a retired same-form completion cannot be returned in a new sign-in', async () => {
  const body = form();
  await port.upload(importTrip, body);
  invalidateOfflineSession();
  await expect(port.upload(importTrip, body)).rejects.toThrow();
  expect(resumeTripFileUpload).toHaveBeenCalledTimes(1);
});
it('raw fileRepo uploads stay held unless the explicit retained port is installed', async () => {
  const releaseRead = installPlannerReadPort({
    places: async () => ({ places: [] }),
    days: async () => ({ days: [] }),
  });
  let releasePort = () => {};
  try {
    await expect(fileRepo.upload(importTrip, form())).rejects.toThrow('not cut over');
    releasePort = installPlannerFileUploadPort(port);
    await expect(fileRepo.upload(importTrip, form())).resolves.toMatchObject({ file: { original_name: 'ticket.pdf' } });
  } finally {
    releasePort();
    releaseRead();
  }
});
it('does not report completion for a saved source concurrently removed from the active file list', async () => {
  refresh.mockImplementationOnce(async () => {
    useTripStore.setState({ files: [] });
  });
  await expect(port.upload(importTrip, form())).rejects.toThrow('Check access or Trash');
  expect((await (await openTripFileUploadStore(fixture.repo, importTrip)).list())[0].state).toBe('registered');
});
it('does not start a second source while the acknowledged original still needs a full refresh', async () => {
  refresh.mockRejectedValueOnce(new Error('read failed'));
  await expect(port.upload(importTrip, form())).rejects.toThrow('read failed');
  await expect(makePort().upload(importTrip, form())).rejects.toThrow('Resolve the retained upload');
  expect(resumeTripFileUpload).toHaveBeenCalledTimes(1);
  expect(await offlineDb.familyFileUploads.count()).toBe(1);
});
it('repeating a settled native intent refreshes its original instead of returning a cached response or uploading again', async () => {
  const body = form();
  await port.upload(importTrip, body);
  await port.upload(importTrip, body);
  expect(resumeTripFileUpload).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(await offlineDb.familyFileUploads.count()).toBe(1);
});
it('checks the refreshed Storage path before marking an acknowledgement confirmed', async () => {
  const ids = (await fixture.repo.views()).ids;
  refresh.mockImplementationOnce(async () => {
    useTripStore.setState({
      files: [
        {
          id: ids.register('file', fileId),
          trip_id: ids.register('trip', importTrip),
          filename: 'different/original.pdf',
        } as never,
      ],
    });
  });
  await expect(port.upload(importTrip, form())).rejects.toThrow('does not match');
  expect((await offlineDb.familyFileUploads.toArray())[0].state).toBe('registered');
});
