import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/fileLocationCommandWire.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { fileCommandQueue, fileOriginal, fileOriginalUrl } from './fileCommandOriginal';
import { FileCommandSession } from './fileCommandSession';
import { fileCommandContext } from './fileCommandV2Contract';
import type { PlannerReadGuard } from './plannerReadGuard';
import { FamilyFrontendRepository, type FamilySession } from './repository';
let repo: FamilyFrontendRepository,
  source: string,
  sid: string,
  current: boolean,
  user: FamilySession,
  stop: () => void;
let original: ReturnType<typeof fileOriginal.parse>,
  context: ReturnType<typeof fileCommandContext.parse>,
  status: 'unknown' | 'committed' | 'cancelled';
const execute = vi.fn(),
  outcome = vi.fn(),
  read = vi.fn(),
  refresh = vi.fn<(c: typeof context, g: PlannerReadGuard) => Promise<void>>();
const row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const auth = async () => ({ user_id: user.userId, session_id: sid });
function session(confirm = true) {
  return new FileCommandSession(
    repo,
    { source: () => source, disposed: () => !current, ...(confirm ? { confirmCurrent: refresh } : {}) },
    original,
    { auth, readCurrent: read, transport: { execute, outcome } }
  );
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  original = fileOriginal.parse({
    format: 'family.trip-file-intent.v2',
    source_url: 'https://file.fixture.invalid',
    file_name: 'ticket.pdf',
    command: wire.command,
  });
  context = fileCommandContext.parse({
    ...wire.context,
    scope: wire.command.scope,
    file_id: wire.command.file_id,
    state: {
      ...wire.context.state,
      id: wire.command.file_id,
      trip_id: wire.command.scope.trip_id,
      storage_path: `${wire.command.scope.family_id}/${wire.command.scope.trip_id}/ticket.pdf`,
    },
    observation: { trip_revision: wire.receipt.trip_revision_after, file_sha256: wire.receipt.file_sha256_after },
  });
  const s = original.command.scope;
  source = original.source_url;
  sid = s.session_id;
  current = true;
  status = 'unknown';
  user = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: { username: 'Fixture', email: 'file@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ userId: user.userId, familyId: user.familyId, personId: user.personId, source })
  );
  await repo.session();
  const ids = (await repo.views()).ids;
  useTripStore.setState({ trip: { id: ids.register('trip', s.trip_id) } as never });
  execute.mockReset().mockImplementation(async () => {
    status = 'committed';
    return wire.receipt;
  });
  outcome.mockReset().mockImplementation(async (_p, _s, cancel) => {
    if (cancel && status !== 'committed') status = 'cancelled';
    return { status, acknowledgement: status === 'committed' ? wire.receipt : null };
  });
  read.mockReset().mockResolvedValue(context);
  refresh.mockReset().mockImplementation(async (_c, g) => g.check());
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  vi.restoreAllMocks();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
it('coalesces submit and acknowledges only after a complete guarded publication', async () => {
  refresh.mockImplementationOnce(async (_c, g) => {
    expect(await row()).toBeDefined();
    await g.check();
  });
  const c = session(),
    [a, b] = await Promise.all([c.submit(), c.submit()]);
  expect(a).toBe(b);
  expect(a.status).toBe('committed');
  expect(execute).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
});
it('offline exact original survives database reopen and generic automatic flush', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toBeDefined();
  const before = await row();
  expect(before?.url).toBe(fileOriginalUrl(original));
  expect(before?.body).toEqual(original);
  offlineDb.close();
  await offlineDb.open();
  setForcedOffline(false);
  await mutationQueue.flush();
  expect(execute).not.toHaveBeenCalled();
  expect(await row()).toEqual(before);
  await session().submit();
  expect(execute).toHaveBeenCalledOnce();
});
it('lost committed reply recovers through outcome without another execute', async () => {
  execute.mockImplementationOnce(async () => {
    status = 'committed';
    throw Error('Lost result');
  });
  const c = session();
  await expect(c.submit()).rejects.toThrow('Lost result');
  expect(await row()).toBeDefined();
  await c.reconcile();
  expect(execute).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
});
it('failed complete publication retains the exact original across a cold session', async () => {
  refresh.mockRejectedValueOnce(Error('Complete read failed'));
  await expect(session().submit()).rejects.toThrow('Complete read failed');
  const before = await row();
  expect(before?.body).toEqual(original);
  await session().reconcile();
  expect(execute).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
});
it('a confirmed operation without a publication callback remains retained', async () => {
  await expect(session(false).submit()).rejects.toBeDefined();
  expect(await row()).toBeDefined();
  expect(execute).toHaveBeenCalledOnce();
});
it('a changed current context cannot release the retained original', async () => {
  read.mockResolvedValue({ ...context, scope: { ...context.scope, trip_id: crypto.randomUUID() } });
  await expect(session().submit()).rejects.toBeDefined();
  expect(await row()).toBeDefined();
  expect(refresh).not.toHaveBeenCalled();
});
it.each(['source', 'session', 'offline-owner'] as const)(
  'preserves the original if %s changes during the remote attempt',
  async (kind) => {
    execute.mockImplementationOnce(async () => {
      if (kind === 'source') source = 'https://other.fixture.invalid';
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'offline-owner') invalidateOfflineSession();
      status = 'committed';
      return wire.receipt;
    });
    await expect(session().submit()).rejects.toBeDefined();
    expect(await row()).toBeDefined();
    expect(refresh).not.toHaveBeenCalled();
  }
);
it('a new sign-in cannot send the old original and can explicitly cancel its unknown result', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toBeDefined();
  const before = await row();
  setForcedOffline(false);
  sid = crypto.randomUUID();
  await expect(session().submit()).rejects.toBeDefined();
  expect(execute).not.toHaveBeenCalled();
  expect(await row()).toEqual(before);
  const result = await session().reconcile(true);
  expect(result.status).toBe('cancelled');
  expect(await row()).toBeUndefined();
});
it('operation identity cannot be reused with different intent', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toBeDefined();
  const before = await row();
  original.command.changes.metadata.description = 'Different intent';
  await expect(session().submit()).rejects.toBeDefined();
  expect(await row()).toEqual(before);
  expect(execute).not.toHaveBeenCalled();
});
it('holds malformed retained rows instead of overwriting or sending them', async () => {
  const p = original.command;
  await offlineDb.mutationQueue.put({
    id: p.operation_id,
    tripId: 1,
    method: 'POST',
    url: fileOriginalUrl(original),
    body: { broken: true },
    resource: 'tripFiles',
    entityId: 1,
    status: 'pending',
    retentionPolicy: 'family-original-v1',
    createdAt: Date.now(),
    retryCount: 0,
  } as never);
  await expect(session().submit()).rejects.toBeDefined();
  expect(execute).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('matches the retained protocol without admitting the legacy raw file writer', () => {
  expect(fileCommandQueue.matches({ id: crypto.randomUUID() } as never, original, 1)).toBe(false);
});
