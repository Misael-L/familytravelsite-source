import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/fileWorkspaceWire.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { offlineDb } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { RetainedFileLifecyclePort } from './fileSelectionPort';
import { fileWorkspace } from './fileWorkspaceContract';
import { projectWorkspace } from './fileWorkspaceView';
import { FamilyFrontendRepository, type FamilySession } from './repository';
const f = vi.hoisted(() => ({
  preflight: vi.fn(),
  auth: vi.fn(),
  constructed: vi.fn(),
  beforeRetain: undefined as undefined | (() => Promise<void>),
}));
vi.mock('./fileReceiptRetention', () => ({ requireFileReceiptActions: f.preflight }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: f.auth }));
vi.mock('./fileSelectionSession', () => ({
  FileSelectionSession: class {
    constructor(_repo: unknown, env: { beforeRetain?: () => Promise<void> }) {
      f.constructed();
      f.beforeRetain = env.beforeRetain;
    }
  },
}));
vi.mock('./tripFileUploadStore', () => ({ openTripFileUploadStore: async () => ({ assertSettled: async () => {} }) }));
let repo: FamilyFrontendRepository, sid: string, trip: string, selected: number[];
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  setAuthed(true);
  const w = fileWorkspace.parse(wire.active),
    s = w.scope;
  sid = s.session_id;
  trip = s.trip_id;
  const origin = 'https://files.fixture.invalid';
  const user: FamilySession = {
    userId: s.user_id,
    personId: s.person_id,
    familyId: s.family_id,
    user: { username: 'Fixture', email: 'files@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ source: origin, ...user })
  );
  await repo.session();
  const ids = (await repo.views()).ids;
  useTripStore.setState({
    trip: { id: ids.register('trip', trip), family_calendar: { trip_revision: w.trip_revision } } as never,
    familyFileWorkspace: projectWorkspace(w, ids),
  });
  selected = [ids.register('file', w.lifecycle.files[0].file_id)];
  f.preflight.mockReset().mockResolvedValue(undefined);
  f.auth.mockReset().mockImplementation(async () => ({ user_id: s.user_id, session_id: sid }));
  f.constructed.mockReset();
});
afterEach(async () => {
  vi.restoreAllMocks();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
function port(receiptRetention = true) {
  return new RetainedFileLifecyclePort(repo, {
    receiptRetention,
    source: () => 'https://files.fixture.invalid',
    disposed: () => false,
    allowed: () => true,
    refresh: async () => {},
    block: async () => {},
  });
}
it('checks selected receipt retention before constructing an original request', async () => {
  await port().prepareChange(trip, selected, 'trash');
  expect(f.preflight).toHaveBeenCalledOnce();
  expect(f.preflight.mock.calls[0][1]).toBe('trash');
  expect(f.constructed).toHaveBeenCalledOnce();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('retains no request when current receipt holds refuse a selection', async () => {
  f.preflight.mockRejectedValue(Error('File is retained'));
  await expect(port().prepareChange(trip, selected, 'trash')).rejects.toThrow('File is retained');
  expect(f.constructed).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each([false, true])('fences the Auth session after a %s preflight response', async (failed) => {
  f.preflight.mockImplementation(async () => {
    sid = crypto.randomUUID();
    if (failed) throw Error('Old reply');
  });
  await expect(port().prepareChange(trip, selected, 'trash')).rejects.not.toThrow('Old reply');
  expect(f.constructed).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('keeps the previously qualified profile independent when receipts are not selected', async () => {
  await port(false).prepareChange(trip, selected, 'trash');
  expect(f.preflight).not.toHaveBeenCalled();
  expect(f.constructed).toHaveBeenCalledOnce();
});

it('checks again before retention after the confirmation dialog has been open', async () => {
  await port().prepareChange(trip, selected, 'trash');
  const retain = f.beforeRetain;
  if (!retain) throw Error('Retention fence required');
  f.preflight.mockRejectedValue(Error('New receipt hold'));
  await expect(retain()).rejects.toThrow('New receipt hold');
  expect(f.preflight).toHaveBeenCalledTimes(2);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
