import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/fileWorkspaceWire.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { fileSelectionOriginal } from './fileSelectionOriginal';
import { FileSelectionSession } from './fileSelectionSession';
import { FamilyFrontendRepository, type FamilySession } from './repository';

const rpc = vi.hoisted(() => ({ execute: vi.fn(), outcome: vi.fn(), current: vi.fn(), auth: vi.fn() }));
vi.mock('./fileWorkspaceRpc', () => ({
  executeFileSelection: rpc.execute,
  readFileSelectionOutcome: rpc.outcome,
  readFileSelectionCurrent: rpc.current,
}));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: rpc.auth,
}));
let repo: FamilyFrontendRepository,
  user: FamilySession,
  source: string,
  sid: string,
  visible: boolean,
  stop: () => void;
let original: ReturnType<typeof fileSelectionOriginal.parse>, status: 'unknown' | 'committed' | 'cancelled';
const refresh = vi.fn(),
  row = () => offlineDb.mutationQueue.get(original.command.operation_id);
const session = () =>
  new FileSelectionSession(
    repo,
    {
      source: () => source,
      disposed: () => !visible,
      confirmCurrent: refresh,
    },
    original
  );
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  original = fileSelectionOriginal.parse({
    format: 'family.trip-file-selection-intent.v1',
    source_url: 'https://files.fixture.invalid',
    file_names: wire.currentCommand.files.map((f) => ({ file_id: f.file_id, name: 'Original.pdf' })),
    command: structuredClone(wire.currentCommand),
  });
  const s = original.command.scope;
  source = original.source_url;
  sid = s.session_id;
  visible = true;
  status = 'unknown';
  user = {
    userId: s.user_id,
    personId: s.person_id,
    familyId: s.family_id,
    user: { username: 'Fixture', email: 'selection@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ source, ...user })
  );
  await repo.session();
  useTripStore.setState({ trip: { id: (await repo.views()).ids.register('trip', s.trip_id) } as never });
  rpc.auth.mockReset().mockImplementation(async () => ({ user_id: user.userId, session_id: sid }));
  rpc.execute.mockReset().mockImplementation(async () => {
    status = 'committed';
    return structuredClone(wire.currentReceipt);
  });
  rpc.outcome.mockReset().mockImplementation(async (_command, cancel) => {
    if (cancel && status !== 'committed') status = 'cancelled';
    return { status, acknowledgement: status === 'committed' ? structuredClone(wire.currentReceipt) : null };
  });
  rpc.current.mockReset().mockResolvedValue(structuredClone(wire.currentSelection));
  refresh.mockReset().mockImplementation(async (_c, guard) => guard.check());
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  _resetNetworkMode();
  setAuthed(false);
  await resetOfflineTestDatabase();
});

it('explicit cancellation of an unreceived selection never executes it', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toBeDefined();
  expect((await row())?.body).toEqual(original);
  setForcedOffline(false);
  expect((await session().reconcile(true)).status).toBe('cancelled');
  expect(rpc.execute).not.toHaveBeenCalled();
  expect(await row()).toBeUndefined();
});
it('cancel inspection preserves a completed selection and publishes its exact result', async () => {
  rpc.execute.mockImplementationOnce(async () => {
    status = 'committed';
    throw new Error('Lost reply');
  });
  await expect(session().submit()).rejects.toThrow('Lost reply');
  const retained = await row();
  expect((await session().reconcile(true)).status).toBe('committed');
  expect(rpc.execute).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
  expect(await row()).toBeUndefined();
  expect(retained?.body).toEqual(original);
});
it('automatic replay cannot submit a retained selected original', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toBeDefined();
  const before = await row();
  setForcedOffline(false);
  await mutationQueue.flush();
  expect(await row()).toEqual(before);
  expect(rpc.execute).not.toHaveBeenCalled();
});
it('a new sign-in refuses the old submit but can explicitly cancel its unknown result', async () => {
  setForcedOffline(true);
  await expect(session().submit()).rejects.toBeDefined();
  setForcedOffline(false);
  sid = crypto.randomUUID();
  await expect(session().submit()).rejects.toBeDefined();
  expect(rpc.execute).not.toHaveBeenCalled();
  expect((await session().reconcile(true)).status).toBe('cancelled');
  expect(await row()).toBeUndefined();
});
const retire = (kind: string) => {
  if (kind === 'source') source = 'https://other.fixture.invalid';
  else if (kind === 'session') sid = crypto.randomUUID();
  else if (kind === 'offline-owner') invalidateOfflineSession();
  else if (kind === 'trip') useTripStore.setState({ trip: { id: 998 } as never });
  else if (kind === 'visibility') visible = false;
  else if (kind === 'layer') repo.setLayer(original.command.scope.trip_id, 'myDraft');
  else {
    user = {
      ...user,
      [kind === 'account' ? 'userId' : kind === 'person' ? 'personId' : 'familyId']: crypto.randomUUID(),
    };
    repo.acceptSession(user);
  }
};
it.each(['source', 'session', 'offline-owner', 'trip', 'visibility', 'layer', 'account', 'person', 'family'])(
  'retains the exact original without publishing when %s retires during execute',
  async (kind) => {
    rpc.execute.mockImplementationOnce(async () => {
      status = 'committed';
      retire(kind);
      return structuredClone(wire.currentReceipt);
    });
    await expect(session().submit()).rejects.toBeDefined();
    expect((await offlineDb.mutationQueue.get(original.command.operation_id))?.body).toEqual(original);
    expect(refresh).not.toHaveBeenCalled();
  }
);
it.each(['source', 'trip', 'visibility', 'account', 'family'])(
  'a late current read after %s retirement cannot publish or acknowledge the original',
  async (kind) => {
    rpc.current.mockImplementationOnce(async () => {
      retire(kind);
      return structuredClone(wire.currentSelection);
    });
    await expect(session().submit()).rejects.toBeDefined();
    expect((await offlineDb.mutationQueue.get(original.command.operation_id))?.body).toEqual(original);
    expect(refresh).not.toHaveBeenCalled();
  }
);
it('membership refusal keeps the exact cold original available for later authorized inspection', async () => {
  rpc.execute.mockImplementationOnce(async () => {
    status = 'committed';
    throw new Error('Lost reply');
  });
  await expect(session().submit()).rejects.toThrow('Lost reply');
  const before = await row();
  rpc.outcome.mockRejectedValueOnce(new Error('Membership suspended'));
  await expect(session().reconcile()).rejects.toThrow('Membership suspended');
  expect(await row()).toEqual(before);
  expect(refresh).not.toHaveBeenCalled();
  expect((await session().reconcile()).status).toBe('committed');
  expect(rpc.execute).toHaveBeenCalledOnce();
});
