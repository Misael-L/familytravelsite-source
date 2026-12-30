import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { metadataId } from '../../../tests/helpers/tripMetadataCommand';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripMetadataWorkspace } from './authenticatedTripMetadataWorkspace';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import {
  metadataBytesDigest,
  metadataValueDigest,
  type TripMetadataCommand,
  type TripMetadataScope,
} from './tripMetadataCommandContract';
import { checkedTripMetadataEntry, readTripMetadataImage, readTripMetadataJournal } from './tripMetadataJournal';
const source = { ...importOwner, source: 'http://127.0.0.1:58071' },
  image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  identity: { user_id: '', session_id: '' },
  qualified: true,
  context: vi.fn(),
  save: vi.fn(),
  outcome: vi.fn(),
  upload: vi.fn(),
  factory: vi.fn(),
  drop: false,
}));
vi.mock('./tripMetadataCommandQualification', () => ({ tripMetadataCommandsQualified: () => s.qualified }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: async () => structuredClone(s.identity) }));
vi.mock('./tripMetadataRpc', () => ({ createTripMetadataPort: (scope: TripMetadataScope) => s.factory(scope) }));
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  disposed = false,
  admitted = true;
let scope: TripMetadataScope,
  revision: number,
  header: { name: string; notes: string | null; occasion: 'trip' | 'vacation'; reminder_days: number };
const results = new Map<string, unknown>();
function ack(c: TripMetadataCommand, status: 'committed' | 'cancelled') {
  return {
    format: c.format.replace('command', 'ack'),
    operation_id: c.operation_id,
    trip_id: c.scope.trip_id,
    status,
    changed: status === 'committed' ? true : null,
    revision_before: c.expected_revision,
    revision_after: status === 'committed' ? c.expected_revision + 1 : null,
    original_session_id: c.scope.session_id,
    read_current_required: true,
    ...(c.format === 'family.trip-cover-command.v1'
      ? { file_id: status === 'committed' && c.desired.kind === 'upload' ? metadataId(50) : null }
      : {}),
  };
}
beforeEach(async () => {
  installTestLocks();
  _resetNetworkMode();
  s.qualified = true;
  s.source = source.source;
  s.identity = { user_id: source.user_id, session_id: metadataId(1) };
  disposed = false;
  admitted = true;
  revision = 1;
  header = { name: 'Original header', notes: null, occasion: 'trip', reminder_days: 3 };
  results.clear();
  s.drop = false;
  f = await familyImportFixture(source);
  await f.repo.session();
  (await f.repo.views()).ids.register('trip', importTrip);
  vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Active-only header must not be used for recovery'));
  scope = {
    version: 1,
    layer: 'published',
    trip_id: importTrip,
    family_id: source.family_id,
    user_id: source.user_id,
    person_id: source.person_id,
    session_id: s.identity.session_id,
  };
  s.context.mockReset().mockImplementation(async (kind) =>
    kind === 'header'
      ? {
          format: 'family.trip-header-context.v1',
          scope: { ...scope, session_id: s.identity.session_id },
          expected_revision: revision,
          header: { ...header },
          header_sha256: await metadataValueDigest(header),
          admission: { edit: true, website_controls: false },
        }
      : {
          format: 'family.trip-cover-context.v1',
          scope: { ...scope, session_id: s.identity.session_id },
          expected_revision: revision,
          cover: { kind: 'none' },
          cover_sha256: await metadataValueDigest({ kind: 'none' }),
          admission: { edit: true, website_controls: false, upload_edge_qualified: false },
        }
  );
  s.save.mockReset().mockImplementation(async (c: TripMetadataCommand) => {
    const entry = (await readTripMetadataJournal(captureWriteSession())).entries.find((e) => e.id === c.operation_id)!;
    expect((await checkedTripMetadataEntry(entry)).phase).toBe('attempted');
    const value = ack(c, 'committed');
    results.set(c.operation_id, value);
    revision = Math.max(revision, c.expected_revision + 1);
    if (s.drop) throw Error('Lost reply');
    return value;
  });
  s.upload.mockReset().mockImplementation(async (c: TripMetadataCommand, bytes: ArrayBuffer) => {
    expect(new Uint8Array(bytes)).toEqual(image);
    return s.save(c);
  });
  s.outcome.mockReset().mockImplementation(async (c: TripMetadataCommand, cancel: boolean) => {
    if (cancel) {
      const entry = (await readTripMetadataJournal(captureWriteSession())).entries.find(
        (e) => e.id === c.operation_id
      )!;
      expect((await checkedTripMetadataEntry(entry)).phase).toBe('cancellation_pending');
      if (!results.has(c.operation_id)) results.set(c.operation_id, ack(c, 'cancelled'));
    }
    const value = results.get(c.operation_id) as { status: 'committed' | 'cancelled' } | undefined;
    return {
      format: c.format.replace('command', 'outcome'),
      operation_id: c.operation_id,
      current_scope: { ...scope, session_id: s.identity.session_id },
      status: value?.status ?? 'unknown',
      acknowledgement: value ?? null,
    };
  });
  s.factory
    .mockReset()
    .mockImplementation(() => ({ context: s.context, save: s.save, outcome: s.outcome, upload: s.upload }));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
  _resetNetworkMode();
});
const env = { source: () => s.source, disposed: () => disposed, canDispatch: () => admitted };
const open = () => createAuthenticatedTripMetadataWorkspace(f.repo, env, importTrip);
async function prepared(upload = false) {
  const w = await open(),
    context = await w.observe(upload ? 'cover' : 'header');
  const desired = upload
    ? {
        kind: 'cover' as const,
        desired: {
          kind: 'upload' as const,
          sha256: await metadataBytesDigest(image.buffer),
          mime_type: 'image/png' as const,
          byte_size: image.length,
        },
      }
    : {
        kind: 'header' as const,
        fields: { name: 'Reviewed new header', notes: '', occasion: 'vacation' as const, reminder_days: 3 },
      };
  const e = await w.prepare({
    context,
    desired,
    operation_id: crypto.randomUUID(),
    ...(upload ? { image: image.buffer } : {}),
  });
  return { w, e };
}
it.each([false, true])(
  'persists command/bytes before explicit %s send and requires fresh current read',
  async (upload) => {
    const { w, e } = await prepared(upload);
    expect(s.save).not.toHaveBeenCalled();
    expect(s.upload).not.toHaveBeenCalled();
    const done = await w.submit(e);
    expect((await checkedTripMetadataEntry(done)).phase).toBe('committed');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(await w.readCurrent(done)).toBeDefined();
    expect(f.repo.tripHeader).not.toHaveBeenCalled();
  }
);
it.each([false, true])('cold %s recovery inspects the original lost response without resending', async (upload) => {
  const { w, e } = await prepared(upload);
  s.drop = true;
  await expect(w.submit(e)).rejects.toThrow('Lost reply');
  const sent = (await w.entries())[0];
  expect((await checkedTripMetadataEntry(sent)).phase).toBe('attempted');
  detachOfflineDatabase();
  await reopenForUser(source.native_user);
  const fresh = await open(),
    reopened = (await fresh.entries())[0];
  expect(reopened).toEqual(sent);
  const count = s.save.mock.calls.length;
  const done = await fresh.inspect(reopened);
  expect((await checkedTripMetadataEntry(done)).phase).toBe('committed');
  expect(s.save).toHaveBeenCalledTimes(count);
  if (upload) expect(new Uint8Array(await readTripMetadataImage(captureWriteSession(), done))).toEqual(image);
});
it('a successor inspects and cancels the old exact request but cannot send it', async () => {
  const { w, e } = await prepared(true);
  s.identity = { ...s.identity, session_id: metadataId(2) };
  const next = await open();
  await expect(next.submit(e)).rejects.toThrow();
  expect(s.save).not.toHaveBeenCalled();
  expect((await next.inspect(e)).state).toBe('pending');
  const done = await next.cancel(e);
  expect((await checkedTripMetadataEntry(done)).phase).toBe('cancelled');
  expect((await checkedTripMetadataEntry(done)).original.command.scope.session_id).toBe(metadataId(1));
  await expect(w.inspect(e)).rejects.toThrow();
});
it('inspection of an unknown attempt does not rearm it; cancellation persists before dispatch', async () => {
  const { w, e } = await prepared();
  s.save.mockRejectedValueOnce(Error('Before send'));
  await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
  const sent = (await w.entries())[0];
  const unknown = await w.inspect(sent);
  expect((await checkedTripMetadataEntry(unknown)).phase).toBe('attempted');
  await expect(w.withdraw(unknown)).rejects.toThrow();
  const done = await w.cancel(unknown);
  expect(done.state).toBe('cancelled');
  await expect(w.retry(done)).rejects.toThrow();
});
it('prepared withdrawal is local and works offline without erasing images', async () => {
  const { w, e } = await prepared(true);
  setForcedOffline(true);
  const done = await w.withdraw(e);
  expect((await checkedTripMetadataEntry(done)).phase).toBe('withdrawn');
  expect(s.save).not.toHaveBeenCalled();
  expect(s.outcome).not.toHaveBeenCalled();
  expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
});
it.each(['source', 'session', 'disposed', 'admission', 'profile'] as const)(
  'blocks %s change before any send',
  async (kind) => {
    const { w, e } = await prepared();
    if (kind === 'source') s.source = 'https://other.invalid';
    if (kind === 'session') s.identity = { ...s.identity, session_id: metadataId(2) };
    if (kind === 'disposed') disposed = true;
    if (kind === 'admission') admitted = false;
    if (kind === 'profile') s.qualified = false;
    await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
    expect(s.save).not.toHaveBeenCalled();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
  }
);
it('coalesces one exact send while retaining the attempted original', async () => {
  const { w, e } = await prepared();
  const first = w.submit(e),
    second = w.submit(e);
  expect(first).toBe(second);
  const [a, b] = await Promise.all([first, second]);
  expect(a).toEqual(b);
  expect(s.save).toHaveBeenCalledOnce();
});
it('held planner discovery never sends or opens an authenticated command workspace', async () => {
  const { e } = await prepared(true);
  s.factory.mockClear();
  s.context.mockClear();
  const inspector = createPlannerCommandRecovery(f.repo, importTrip, {
    source: () => s.source,
    current: () => !disposed,
  });
  const item = await inspector.inspect();
  expect(item).not.toBeNull();
  expect(s.factory).not.toHaveBeenCalled();
  expect(s.save).not.toHaveBeenCalled();
  expect(s.context).not.toHaveBeenCalled();
  expect(await item!.retry()).toBe('cancelled');
  expect(s.outcome).not.toHaveBeenCalled();
  expect(
    (
      await checkedTripMetadataEntry(
        (await readTripMetadataJournal(captureWriteSession())).entries.find((x) => x.id === e.id)!
      )
    ).phase
  ).toBe('withdrawn');
});
it('held planner exposes inspect/stop for an attempt and never a write retry', async () => {
  const { w, e } = await prepared(true);
  s.save.mockRejectedValueOnce(Error('Uncertain before send'));
  await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
  const count = s.upload.mock.calls.length;
  const inspector = createPlannerCommandRecovery(f.repo, importTrip, {
    source: () => s.source,
    current: () => !disposed,
  });
  const item = await inspector.inspect();
  expect(await item!.check()).toBe('unknown');
  expect(await item!.retry()).toBe('cancelled');
  expect(s.upload).toHaveBeenCalledTimes(count);
});

it('refuses a current-state read older than the committed receipt', async () => {
  const { w, e } = await prepared();
  const old = await w.observe('header');
  const done = await w.submit(e);
  s.context.mockResolvedValueOnce(old);
  await expect(w.readCurrent(done)).rejects.toThrow();
});
it('a late disposed editor cannot settle its already-sent request', async () => {
  const { w, e } = await prepared();
  const real = s.save.getMockImplementation()!;
  s.save.mockImplementationOnce(async (...args) => {
    const result = await real(...args);
    disposed = true;
    return result;
  });
  await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
  const row = (await readTripMetadataJournal(captureWriteSession())).entries[0];
  expect((await checkedTripMetadataEntry(row)).phase).toBe('attempted');
});
