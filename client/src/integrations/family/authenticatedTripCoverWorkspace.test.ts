import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { metadataId as id } from '../../../tests/helpers/tripMetadataCommand';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripCoverWorkspaceV2 } from './authenticatedTripCoverWorkspace';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { type TripCoverCommandV2 } from './tripCoverCommandContract';
import { metadataBytesDigest, metadataValueDigest, type TripMetadataScope } from './tripMetadataCommandContract';
import { checkedTripCoverEntryV2, readTripMetadataImage, readTripMetadataJournal } from './tripMetadataJournal';
const source = { ...importOwner, source: 'http://127.0.0.1:58071' },
  image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  identity: { user_id: '', session_id: '' },
  qualified: true,
  uploadQualified: false,
  upload: vi.fn(),
  context: vi.fn(),
  save: vi.fn(),
  outcome: vi.fn(),
  factory: vi.fn(),
  drop: false,
}));
vi.mock('./tripCoverCommandQualification', () => ({
  tripCoverCommandsV2Qualified: () => s.qualified,
  tripCoverUploadsV2Qualified: () => s.uploadQualified,
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: async () => structuredClone(s.identity) }));
vi.mock('./tripCoverRpc', () => ({ createTripCoverPortV2: (scope: TripMetadataScope) => s.factory(scope) }));
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  scope: TripMetadataScope,
  revision: number,
  cover: any,
  disposed = false,
  admitted = true;
const results = new Map<string, any>();
function ack(c: TripCoverCommandV2, status: 'committed' | 'cancelled') {
  return {
    format: 'family.trip-cover-ack.v2',
    operation_id: c.operation_id,
    trip_id: c.scope.trip_id,
    status,
    changed: status === 'committed' ? true : null,
    revision_before: c.expected_revision,
    revision_after: status === 'committed' ? c.expected_revision + 1 : null,
    original_session_id: c.scope.session_id,
    read_current_required: true,
    file_id: null,
    fact_id: c.desired.kind === 'external' ? c.desired.fact_id : null,
  };
}
beforeEach(async () => {
  installTestLocks();
  _resetNetworkMode();
  s.qualified = true;
  s.uploadQualified = false;
  s.upload.mockReset();
  s.source = source.source;
  s.identity = { user_id: source.user_id, session_id: id(1) };
  disposed = false;
  admitted = true;
  revision = 1;
  cover = { kind: 'none' };
  results.clear();
  s.drop = false;
  f = await familyImportFixture(source);
  await f.repo.session();
  (await f.repo.views()).ids.register('trip', importTrip);
  vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Active-only header refused'));
  scope = {
    version: 1,
    layer: 'published',
    trip_id: importTrip,
    family_id: source.family_id,
    user_id: source.user_id,
    person_id: source.person_id,
    session_id: s.identity.session_id,
  };
  s.context.mockReset().mockImplementation(async () => ({
    format: 'family.trip-cover-context.v2',
    scope: { ...scope, session_id: s.identity.session_id },
    expected_revision: revision,
    cover: structuredClone(cover),
    cover_sha256: await metadataValueDigest(cover),
    admission: { edit: true, website_controls: false, upload_edge_qualified: false },
  }));
  s.save.mockReset().mockImplementation(async (c: TripCoverCommandV2) => {
    const e = (await readTripMetadataJournal(captureWriteSession())).entries.find((e) => e.id === c.operation_id)!;
    expect((await checkedTripCoverEntryV2(e)).phase).toBe('attempted');
    if (c.desired.kind !== 'external') throw Error('Synthetic provider save only');
    const a = ack(c, 'committed');
    results.set(c.operation_id, a);
    revision = c.expected_revision + 1;
    cover = {
      ...c.desired,
      provider: 'unsplash',
      photo_id: 'Synthetic335',
      url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=1080',
      thumb_url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=200',
      author: { name: 'Synthetic credit', username: 'synthetic' },
    };
    if (s.drop) throw Error('Lost reply');
    return a;
  });
  s.outcome.mockReset().mockImplementation(async (c: TripCoverCommandV2, cancel: boolean) => {
    if (cancel) {
      const e = (await readTripMetadataJournal(captureWriteSession())).entries.find((e) => e.id === c.operation_id)!;
      expect((await checkedTripCoverEntryV2(e)).phase).toBe('cancellation_pending');
      if (!results.has(c.operation_id)) results.set(c.operation_id, ack(c, 'cancelled'));
    }
    const a = results.get(c.operation_id);
    return {
      format: 'family.trip-cover-outcome.v2',
      operation_id: c.operation_id,
      current_scope: { ...scope, session_id: s.identity.session_id },
      status: a?.status ?? 'unknown',
      acknowledgement: a ?? null,
    };
  });
  s.factory
    .mockReset()
    .mockImplementation(() => ({ context: s.context, save: s.save, upload: s.upload, outcome: s.outcome }));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
  _resetNetworkMode();
});
const open = () =>
  createAuthenticatedTripCoverWorkspaceV2(
    f.repo,
    { source: () => s.source, disposed: () => disposed, canDispatch: () => admitted },
    importTrip
  );
async function prepared(upload = false) {
  const w = await open(),
    e = await w.prepare({
      context: await w.observe(),
      operation_id: crypto.randomUUID(),
      desired: upload
        ? {
            kind: 'upload',
            sha256: await metadataBytesDigest(image.buffer),
            mime_type: 'image/png',
            byte_size: image.length,
          }
        : { kind: 'external', fact_id: id(80), fact_sha256: 'a'.repeat(64) },
      ...(upload ? { image: image.buffer } : {}),
    });
  return { w, e };
}
it('retains before explicit send and confirms against a fresh current context', async () => {
  const { w, e } = await prepared();
  expect(s.save).not.toHaveBeenCalled();
  const done = await w.submit(e);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await w.readCurrent(done)).toMatchObject({ cover: { kind: 'external', fact_id: id(80) } });
  expect(f.repo.tripHeader).not.toHaveBeenCalled();
});
it('cold reopen recovers a lost server reply without another save', async () => {
  const { w, e } = await prepared();
  s.drop = true;
  await expect(w.submit(e)).rejects.toThrow('Lost reply');
  const sent = (await w.entries())[0];
  expect((await checkedTripCoverEntryV2(sent)).phase).toBe('attempted');
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  const fresh = await open(),
    reopened = (await fresh.entries())[0];
  expect(reopened).toEqual(sent);
  const count = s.save.mock.calls.length;
  const done = await fresh.inspect(reopened);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('committed');
  expect(s.save).toHaveBeenCalledTimes(count);
});
it('a successor can inspect/cancel but cannot send an old original', async () => {
  const { w, e } = await prepared();
  s.identity = { ...s.identity, session_id: id(2) };
  const next = await open();
  await expect(next.submit(e)).rejects.toThrow();
  expect(s.save).not.toHaveBeenCalled();
  expect((await next.inspect(e)).state).toBe('pending');
  const done = await next.cancel(e);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('cancelled');
  expect((await checkedTripCoverEntryV2(done)).original.command.scope.session_id).toBe(id(1));
  await expect(w.inspect(e)).rejects.toThrow();
});
it('an unknown outcome preserves the attempted marker and explicit cancellation is durable', async () => {
  const { w, e } = await prepared();
  s.save.mockRejectedValueOnce(Error('Before send'));
  await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
  const sent = (await w.entries())[0],
    unknown = await w.inspect(sent);
  expect((await checkedTripCoverEntryV2(unknown)).phase).toBe('attempted');
  await expect(w.withdraw(unknown)).rejects.toThrow();
  expect((await w.cancel(unknown)).state).toBe('cancelled');
});
it('an upload can be retained/withdrawn offline but cannot enter an unqualified send path', async () => {
  const { w, e } = await prepared(true);
  await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
  expect((await checkedTripCoverEntryV2((await w.entries())[0])).phase).toBe('prepared');
  expect(s.save).not.toHaveBeenCalled();
  setForcedOffline(true);
  const done = await w.withdraw(e);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('withdrawn');
  expect(new Uint8Array(await readTripMetadataImage(captureWriteSession(), done))).toEqual(image);
  expect(s.outcome).not.toHaveBeenCalled();
});
it.each(['source', 'session', 'disposed', 'admission', 'profile'])(
  'blocks %s drift before send without losing work',
  async (kind) => {
    const { w, e } = await prepared();
    if (kind === 'source') s.source = 'https://other.invalid';
    if (kind === 'session') s.identity = { ...s.identity, session_id: id(2) };
    if (kind === 'disposed') disposed = true;
    if (kind === 'admission') admitted = false;
    if (kind === 'profile') s.qualified = false;
    await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
    expect(s.save).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
  }
);
it('coalesces one exact send while the attempted original is held', async () => {
  const { w, e } = await prepared(),
    a = w.submit(e),
    b = w.submit(e);
  expect(a).toBe(b);
  expect(await a).toEqual(await b);
  expect(s.save).toHaveBeenCalledOnce();
});
it('held-planner discovery is local and its stop action cannot replay the cover save', async () => {
  const { e } = await prepared();
  s.factory.mockClear();
  s.context.mockClear();
  const recovery = createPlannerCommandRecovery(f.repo, importTrip, {
      source: () => s.source,
      current: () => !disposed,
    }),
    task = await recovery.inspect();
  expect(task?.action).toBe('family.trip-cover-command.v2');
  expect(s.factory).not.toHaveBeenCalled();
  expect(s.context).not.toHaveBeenCalled();
  s.factory.mockImplementation(() => {
    throw Error('No authenticated workspace for local withdrawal');
  });
  setForcedOffline(true);
  expect(await task!.retry()).toBe('cancelled');
  expect(s.factory).not.toHaveBeenCalled();
  expect(s.save).not.toHaveBeenCalled();
  expect(s.outcome).not.toHaveBeenCalled();
  expect(
    (
      await checkedTripCoverEntryV2(
        (await readTripMetadataJournal(captureWriteSession())).entries.find((r) => r.id === e.id)!
      )
    ).phase
  ).toBe('withdrawn');
});

it('persists an attempted original and exact retained image before qualified binary dispatch', async () => {
  s.uploadQualified = true;
  const { w, e } = await prepared(true);
  s.upload.mockImplementation(async (c: TripCoverCommandV2, bytes: ArrayBuffer) => {
    expect(new Uint8Array(bytes)).toEqual(image);
    const saved = (await readTripMetadataJournal(captureWriteSession())).entries.find((x) => x.id === c.operation_id)!;
    expect((await checkedTripCoverEntryV2(saved)).phase).toBe('attempted');
    return { ...ack(c, 'committed'), file_id: id(89) };
  });
  const done = await w.submit(e);
  expect((await checkedTripCoverEntryV2(done)).phase).toBe('committed');
  expect(s.upload).toHaveBeenCalledOnce();
  expect(s.save).not.toHaveBeenCalled();
});
