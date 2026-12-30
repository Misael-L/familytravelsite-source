import {
  parseTripLifecycleAck,
  type TripLifecycleAck,
  type TripLifecycleCommand,
} from '@family/backend/lib/trips/lifecycle';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripLifecycleWorkspace as openWorkspace } from './authenticatedTripLifecycleWorkspace';
import { packingDependencyHash } from './packingBagDependencyContract';
import { openTripFileUploadStore } from './tripFileUploadStore';
import { checkedTripLifecycleEntry, readTripLifecycleJournal } from './tripLifecycleJournal';
const t = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => t.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => t.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => t.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => t.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => t.native }));
const id = (n: number) => `fc308000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const baseScope = {
  version: 1 as const,
  layer: 'published' as const,
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
let f: Awaited<ReturnType<typeof familyImportFixture>>,
  sid: string,
  enabled: boolean,
  disposed: boolean,
  native: number,
  revision: number,
  archived: string | null,
  deleted: string | null;
let stored: Map<string, TripLifecycleAck>;
const now = '2026-12-09T15:40:00Z';
const env = () => ({ source: () => t.source, disposed: () => disposed, canDispatch: () => enabled });
const open = () => openWorkspace(f.repo, env(), id(1));
const context = () => ({
  format: 'family.trip-lifecycle-context.v1' as const,
  scope: { ...baseScope, session_id: sid },
  trip: { revision, archived_at: archived, deleted_at: deleted },
  admission: { commands: true as const, native_controls: false as const },
});
const rows = () => offlineDb.mutationQueue.toArray();
const journal = () => readTripLifecycleJournal(captureWriteSession());
const entry = async () => (await journal()).entries[0];
const phase = async () => checkedTripLifecycleEntry(await entry()).phase;
async function actual(
  name: string,
  args: { p_command?: TripLifecycleCommand; p_cancel?: boolean; p_trip_id?: string }
) {
  if (name === 'get_family_trip_lifecycle_context_v1') return { data: context(), error: null };
  if (!args.p_command) throw Error('Expected lifecycle original');
  const p = args.p_command;
  let ack = stored.get(p.operation_id);
  if (name === 'save_family_trip_lifecycle_v1') {
    expect(await phase()).toBe('attempted');
    if (!ack) {
      if (p.expected_revision !== revision) return { data: null, error: { code: 'PT409', message: 'Trip changed' } };
      const changed =
        p.action === 'archive'
          ? archived === null
          : p.action === 'unarchive'
            ? archived !== null
            : p.action === 'trash'
              ? deleted === null
              : deleted !== null;
      if (changed) {
        revision++;
        if (p.action === 'archive') archived = now;
        if (p.action === 'unarchive') archived = null;
        if (p.action === 'trash') deleted = now;
        if (p.action === 'restore') deleted = null;
      }
      ack = parseTripLifecycleAck(
        {
          format: 'family.trip-lifecycle-ack.v1',
          operation_id: p.operation_id,
          trip_id: id(1),
          action: p.action,
          status: 'committed',
          changed,
          revision_before: p.expected_revision,
          revision_after: revision,
          archived_at: archived,
          deleted_at: deleted,
          read_current_required: true,
        },
        p
      );
      stored.set(p.operation_id, ack);
    }
    return { data: ack, error: null };
  }
  if (name === 'get_family_trip_lifecycle_outcome_v1') {
    if (args.p_cancel && !ack) {
      expect(await phase()).toBe('cancellation_pending');
      ack = parseTripLifecycleAck(
        {
          format: 'family.trip-lifecycle-ack.v1',
          operation_id: p.operation_id,
          trip_id: id(1),
          action: p.action,
          status: 'cancelled',
          changed: null,
          revision_before: p.expected_revision,
          revision_after: null,
          archived_at: null,
          deleted_at: null,
          read_current_required: true,
        },
        p
      );
      stored.set(p.operation_id, ack);
    }
    return {
      data: {
        format: 'family.trip-lifecycle-outcome.v1',
        operation_id: p.operation_id,
        current_scope: { ...baseScope, session_id: sid },
        status: ack?.status ?? 'unknown',
        acknowledgement: ack ?? null,
      },
      error: null,
    };
  }
  throw Error('Unexpected lifecycle RPC ' + name);
}
async function prepare(
  w: Awaited<ReturnType<typeof open>>,
  action: 'archive' | 'unarchive' | 'trash' | 'restore' = 'archive'
) {
  return w.prepare({ operation_id: id(6), action, context: await w.observe() });
}
beforeEach(async () => {
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION: 'local-preserve-v18',
    VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(k, v);
  t.source = 'http://127.0.0.1:58071';
  t.native = false;
  sid = id(5);
  enabled = true;
  disposed = false;
  revision = 3;
  archived = null;
  deleted = null;
  stored = new Map();
  f = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: t.source,
    native_user: 308301,
    user_id: id(3),
    person_id: id(4),
    family_id: id(2),
  });
  await f.repo.session();
  native = (await f.repo.views()).ids.register('trip', id(1));
  vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Active-only header must not be used for recovery'));
  t.auth.mockReset().mockImplementation(async () => ({ user_id: id(3), session_id: sid }));
  t.client = { rpc: t.rpc };
  t.rpc.mockReset().mockImplementation(actual);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('opens cold without automatically observing, saving or recovering', async () => {
  expect(await (await open()).entries()).toEqual([]);
  expect(t.rpc).not.toHaveBeenCalled();
});
it('retains the reviewed revision and exact source/actor/session before any send', async () => {
  const w = await open(),
    e = await prepare(w);
  expect(checkedTripLifecycleEntry(e).phase).toBe('prepared');
  expect(e.row_sha256).toBe(await packingDependencyHash(e.row, true));
  expect((e.row.body as { command: TripLifecycleCommand }).command).toMatchObject({
    expected_revision: 3,
    scope: baseScope,
    operation_id: id(6),
  });
  expect(await rows()).toEqual([e.row]);
  expect(t.rpc.mock.calls.every(([name]) => name === 'get_family_trip_lifecycle_context_v1')).toBe(true);
});
it('refuses stale observed context without replacing it with a newer revision', async () => {
  const w = await open(),
    observed = await w.observe();
  revision++;
  await expect(w.prepare({ operation_id: id(6), action: 'trash', context: observed })).rejects.toThrow();
  expect(await rows()).toEqual([]);
  expect((await journal()).entries).toEqual([]);
});
it('commits only after a durable attempt marker and keeps terminal history', async () => {
  const w = await open(),
    e = await prepare(w),
    done = await w.submit(e);
  expect(checkedTripLifecycleEntry(done).phase).toBe('committed');
  expect(await rows()).toEqual([]);
  expect((await journal()).entries[0]).toEqual(done);
  expect((await w.readCurrent(done)).trip.archived_at).toBe(now);
});
it('recovers a lost committed reply without replaying the action', async () => {
  const w = await open(),
    e = await prepare(w);
  t.rpc.mockImplementation(async (name, args) => {
    const value = await actual(name, args);
    if (name === 'save_family_trip_lifecycle_v1') throw Error('lost committed reply');
    return value;
  });
  await expect(w.submit(e)).rejects.toThrow('lost committed reply');
  expect(await phase()).toBe('attempted');
  const pending = await entry();
  t.rpc.mockImplementation(actual);
  const next = await open();
  const done = await next.inspect(pending);
  expect(checkedTripLifecycleEntry(done).phase).toBe('committed');
  expect(t.rpc.mock.calls.filter(([name]) => name === 'save_family_trip_lifecycle_v1')).toHaveLength(1);
  expect(revision).toBe(4);
});
it('preserves an unknown outcome, then explicitly retries the same original', async () => {
  const w = await open(),
    e = await prepare(w);
  t.rpc.mockImplementationOnce(async () => {
    throw Error('never reached server');
  });
  await expect(w.submit(e)).rejects.toThrow();
  const pending = await entry();
  expect(await w.inspect(pending)).toEqual(pending);
  const done = await w.retry(pending);
  expect(checkedTripLifecycleEntry(done).phase).toBe('committed');
  expect((done.row.body as { command: TripLifecycleCommand }).command.operation_id).toBe(id(6));
});
it('records cancellation before dispatch and blocks a delayed original send', async () => {
  const w = await open(),
    e = await prepare(w),
    done = await w.cancel(e);
  expect(checkedTripLifecycleEntry(done).phase).toBe('cancelled');
  expect(await rows()).toEqual([]);
  await expect(w.submit(e)).rejects.toThrow();
  expect(t.rpc.mock.calls.some(([name]) => name === 'save_family_trip_lifecycle_v1')).toBe(false);
});
it('retains cancellation-pending after a lost reply and never exposes a retry', async () => {
  const w = await open(),
    e = await prepare(w);
  t.rpc.mockImplementation(async (name, args) => {
    const value = await actual(name, args);
    if (name === 'get_family_trip_lifecycle_outcome_v1' && args.p_cancel) throw Error('lost cancellation');
    return value;
  });
  await expect(w.cancel(e)).rejects.toThrow();
  expect(await phase()).toBe('cancellation_pending');
  const pending = await entry();
  await expect(w.retry(pending)).rejects.toThrow();
  t.rpc.mockImplementation(actual);
  expect(checkedTripLifecycleEntry(await (await open()).inspect(pending)).phase).toBe('cancelled');
});
it('permits local withdrawal offline only before the durable attempt marker', async () => {
  const w = await open(),
    e = await prepare(w),
    calls = t.rpc.mock.calls.length;
  setForcedOffline(true);
  expect(checkedTripLifecycleEntry(await w.withdraw(e)).phase).toBe('withdrawn');
  expect(await rows()).toEqual([]);
  expect(t.rpc).toHaveBeenCalledTimes(calls);
});
it('does not use an active-only header to restore or inspect a trashed Trip', async () => {
  deleted = now;
  const w = await open(),
    e = await prepare(w, 'restore'),
    done = await w.submit(e);
  expect(checkedTripLifecycleEntry(done).phase).toBe('committed');
  expect((await w.readCurrent(done)).trip.deleted_at).toBeNull();
  expect(f.repo.tripHeader).not.toHaveBeenCalled();
});
it('allows a successor sign-in to inspect but refuses to resend its predecessor original', async () => {
  const w = await open(),
    e = await prepare(w);
  t.rpc.mockImplementationOnce(async () => {
    throw Error('unknown send');
  });
  await expect(w.submit(e)).rejects.toThrow();
  const pending = await entry();
  sid = id(9);
  const next = await open();
  await expect(next.retry(pending)).rejects.toThrow();
  expect(await next.inspect(pending)).toEqual(pending);
  expect(checkedTripLifecycleEntry(await next.cancel(pending)).phase).toBe('cancelled');
});
it('retains exact original work across a source database close/reopen and lossless export', async () => {
  const e = await prepare(await open()),
    originalDb = currentOfflineDatabase().name;
  const exported = await prepareOriginalWorkExport();
  expect((await exported.blob.text()).includes('family.original-work.v')).toBe(true);
  exported.dispose();
  detachOfflineDatabase();
  await reopenForUser(308301);
  expect(currentOfflineDatabase().name).toBe(originalDb);
  expect(await entry()).toEqual(e);
  expect((await (await open()).entries())[0]).toEqual(e);
});
it('holds the original when the ordinary mutation queue retries', async () => {
  const e = await prepare(await open()),
    before = t.rpc.mock.calls.length;
  await mutationQueue.retryFailed();
  expect(await entry()).toEqual(e);
  expect(t.rpc).toHaveBeenCalledTimes(before);
});
it.each(['source', 'SDK', 'actor', 'dispose', 'layer'] as const)(
  'preserves the attempted original after %s changes during a commit',
  async (kind) => {
    const w = await open(),
      e = await prepare(w);
    t.rpc.mockImplementation(async (name, args) => {
      const result = await actual(name, args);
      if (name === 'save_family_trip_lifecycle_v1') {
        if (kind === 'source') t.source = 'https://other.invalid';
        else if (kind === 'SDK') t.client = { rpc: vi.fn() };
        else if (kind === 'actor')
          await f.switchTo({
            format: 'family.native-owner.v1',
            source: t.source,
            native_user: 308302,
            user_id: id(20),
            person_id: id(21),
            family_id: id(2),
          });
        else if (kind === 'dispose') disposed = true;
        else vi.spyOn(f.repo, 'getLayer').mockReturnValue('myDraft');
      }
      return result;
    });
    await expect(w.submit(e)).rejects.toThrow();
    if (kind === 'actor') {
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      await f.switchTo({
        format: 'family.native-owner.v1',
        source: t.source,
        native_user: 308301,
        user_id: id(3),
        person_id: id(4),
        family_id: id(2),
      });
    }
    expect((await offlineDb.mutationQueue.toArray()).find((r) => r.id === e.id)?.body).toEqual(e.row.body);
  }
);
it('holds preparation when an older queued Trip edit exists', async () => {
  const w = await open(),
    observed = await w.observe();
  await offlineDb.mutationQueue.add({
    id: id(10),
    tripId: native,
    url: '/trips/' + native,
    method: 'PUT',
    body: { title: 'Kept pending edit' },
    status: 'pending',
    attempts: 0,
    createdAt: 1,
    lastError: null,
  });
  await expect(w.prepare({ operation_id: id(6), action: 'trash', context: observed })).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
});
it('refuses a queue row whose metadata changed instead of deleting it', async () => {
  const w = await open(),
    e = await prepare(w);
  await offlineDb.mutationQueue.update(e.id, { lastError: 'externally changed' });
  await expect(w.submit(e)).rejects.toThrow();
  expect(await rows()).toHaveLength(1);
});
it('recovery remains available when new command admission closes', async () => {
  const w = await open(),
    e = await prepare(w);
  enabled = false;
  expect(await w.inspect(e)).toEqual(e);
  await expect(w.submit(e)).rejects.toThrow();
  expect(await w.withdraw(e)).toMatchObject({ state: 'cancelled' });
});
it('requires the independently qualified export18 prerequisite before retaining a new command', async () => {
  const w = await open(),
    observed = await w.observe();
  vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION', '');
  await expect(w.prepare({ operation_id: id(6), action: 'archive', context: observed })).rejects.toThrow();
  expect(await rows()).toEqual([]);
});

it('preserves pending import bytes when lifecycle preparation is refused', async () => {
  const w = await open(),
    context = await w.observe();
  const original = { jobId: 'keep-import', fileName: 'keep.pdf', blob: new Blob(['kept import']), createdAt: 1 };
  const importKey = await offlineDb.importFiles.put(original);
  await expect(w.prepare({ operation_id: id(6), action: 'trash', context })).rejects.toThrow();
  const kept = await offlineDb.importFiles.get(importKey);
  expect(kept).toEqual(original);
  expect(await kept?.blob.text()).toBe('kept import');
  expect(await rows()).toEqual([]);
  expect(t.rpc.mock.calls.every(([name]) => name === 'get_family_trip_lifecycle_context_v1')).toBe(true);
});
it('holds a prepared lifecycle original when an unsettled private file appears', async () => {
  const w = await open(),
    e = await prepare(w);
  const files = await openTripFileUploadStore(f.repo, id(1));
  const selected = await files.retain(
    id(12),
    await files.prepare(new File(['%PDF-kept'], 'kept.pdf', { type: 'application/pdf' }))
  );
  await expect(w.submit(e)).rejects.toThrow('retained upload');
  expect(await entry()).toEqual(e);
  const kept = await files.read(selected.id);
  expect(kept).toEqual(selected);
  expect(await kept.original.blob.text()).toBe('%PDF-kept');
  expect(t.rpc.mock.calls.some(([name]) => name === 'save_family_trip_lifecycle_v1')).toBe(false);
});
it('can cancel an uncertain original while preserving a newly queued edit', async () => {
  const w = await open(),
    e = await prepare(w);
  t.rpc.mockImplementationOnce(async () => {
    throw Error('uncertain send');
  });
  await expect(w.submit(e)).rejects.toThrow();
  const pending = await entry();
  const edit = {
    id: id(13),
    tripId: native,
    url: '/trips/' + native,
    method: 'PUT' as const,
    body: { title: 'Keep this edit' },
    status: 'pending' as const,
    attempts: 0,
    createdAt: 1,
    lastError: null,
  };
  await offlineDb.mutationQueue.add(edit);
  expect(checkedTripLifecycleEntry(await w.cancel(pending)).phase).toBe('cancelled');
  expect(await rows()).toEqual([edit]);
});
it('refuses preparation without cross-tab locking', async () => {
  const w = await open(),
    context = await w.observe();
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(w.prepare({ operation_id: id(6), action: 'trash', context })).rejects.toThrow('cross-tab queue lock');
  expect(await rows()).toEqual([]);
});
it('serializes competing workspaces without sending a stale original twice', async () => {
  const w = await open(),
    e = await prepare(w),
    other = await open();
  const results = await Promise.allSettled([w.submit(e), other.submit(e)]);
  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(t.rpc.mock.calls.filter(([name]) => name === 'save_family_trip_lifecycle_v1')).toHaveLength(1);
  expect(await phase()).toBe('committed');
});
