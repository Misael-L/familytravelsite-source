import { parseTripFxCopyOutcome } from '@family/backend/lib/costs/expenseFxCopy';
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxCopySqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { CREATION_TERMINAL_ARCHIVE_KEY } from '../../db/creationTerminalArchive';
import { currentOfflineDatabase, offlineDb, type QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
} from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY } from '../../db/packingTerminalArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripFxCopyWorkspace } from './authenticatedTripFxCopyWorkspace';
import { packingDependencyHash } from './packingBagDependencyContract';
import { openTripFileUploadStore } from './tripFileUploadStore';
import { checkedTripFxCopyEntry, markTripFxCopyAttempted, readTripFxCopyJournal } from './tripFxCopyJournal';
import { parseTripFxCopyOriginal, tripFxCopyOriginalUrl } from './tripFxCopyOriginal';
const transport = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => transport.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => transport.source }));
vi.mock('@family/backend/supabase/stayRpc', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  stayAuthIdentity: () => transport.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => transport.native }));
const records = process.env.FAMILY_COPY_DISPATCH_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_COPY_DISPATCH_SQL_FIXTURE, 'utf8')).records
  : wire.records;
const record = parseTripFxCopyOutcome(records.copy_outcome),
  trip = record.source_trip_id,
  next = 'fc275000-0000-4000-8000-000000000099',
  otherTrip = 'fc275000-0000-4000-8000-000000000098';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  enabled: boolean,
  disposed: boolean,
  sid: string,
  committed: boolean,
  native: number;
const environment = () => ({ source: () => transport.source, disposed: () => disposed, canDispatch: () => enabled });
const open = () => createAuthenticatedTripFxCopyWorkspace(fixture.repo, environment(), trip);
const title: string = records.original?.command.title ?? 'Exact copy';
const args = () => ({ operation_id: record.operation_id, title });
const rows = () => offlineDb.mutationQueue.toArray();
const state = async () => ({ rows: await rows(), meta: await offlineDb.syncMeta.get(KEY) });
const saved = async () => (await readTripFxCopyJournal(captureWriteSession())).entries[0];
const phase = async () => checkedTripFxCopyEntry(await saved()).phase;
const reply = () => ({ ...structuredClone(record), scope: { ...record.scope, session_id: sid } });
const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { resolve, promise };
};
async function actual(name: string, p: Record<string, unknown>) {
  if (name === 'copy_family_trip_with_fx_v2') {
    expect(await phase()).toBe('attempted');
    expect(p).toEqual({
      p_operation_id: record.operation_id,
      p_source_trip_id: trip,
      p_title: title,
      p_scope: { ...record.scope, session_id: sid },
    });
    committed = true;
    return { data: structuredClone(record.receipt), error: null };
  }
  if (name === 'get_family_trip_fx_copy_outcome_v2') {
    expect(p).toEqual({
      p_operation_id: record.operation_id,
      p_source_trip_id: trip,
      p_scope: { ...record.scope, session_id: sid },
    });
    return committed
      ? { data: reply(), error: null }
      : { data: null, error: { code: '42501', message: 'Scoped outcome unavailable' } };
  }
  throw Error('Unexpected copy wrapper: ' + name);
}
beforeEach(async () => {
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const name of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
    vi.stubEnv(name, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  transport.source = 'http://127.0.0.1:58071';
  transport.native = false;
  enabled = true;
  disposed = false;
  committed = false;
  sid = record.scope.session_id;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: transport.source,
    native_user: 275301,
    user_id: record.scope.user_id,
    person_id: record.scope.person_id,
    family_id: record.scope.family_id,
  });
  await fixture.repo.session();
  native = (await fixture.repo.views()).ids.register('trip', trip);
  vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(
    async (id) => ({ id: String(id), family_id: record.scope.family_id }) as never
  );
  transport.auth.mockReset().mockImplementation(async () => ({ user_id: record.scope.user_id, session_id: sid }));
  transport.client = { rpc: transport.rpc };
  transport.rpc.mockReset().mockImplementation(actual);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fixture.close();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('opens from the dashboard without a selected Trip or any automatic copy/inspection', async () => {
  const w = await open();
  expect(await w.entries()).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(fixture.repo.core).not.toHaveBeenCalled();
});
it('retains one original atomically and commits its attempt marker before the first copy RPC', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  expect(await phase()).toBe('prepared');
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(await rows()).toEqual([entry.row]);
  const done = await w.submit(entry);
  expect(checkedTripFxCopyEntry(done).outcome).toEqual(reply());
  expect(done.row).toEqual(entry.row);
  expect(await rows()).toEqual([]);
  expect(await w.entries()).toEqual([done]);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'copy_family_trip_with_fx_v2',
    'get_family_trip_fx_copy_outcome_v2',
  ]);
});
it('shares a duplicate click and refuses a competing action in the same workspace', async () => {
  const w = await open(),
    entry = await w.prepare(args()),
    gate = deferred<void>();
  transport.rpc.mockImplementation(async (name, p) => {
    if (name === 'copy_family_trip_with_fx_v2') await gate.promise;
    return actual(name, p);
  });
  const a = w.submit(entry),
    b = w.submit(entry);
  expect(a).toBe(b);
  await expect(w.withdraw(entry)).rejects.toThrow();
  gate.resolve();
  await a;
  expect(transport.rpc).toHaveBeenCalledTimes(2);
});
it('two independent workspaces cannot send the same prepared request twice', async () => {
  const a = await open(),
    b = await open(),
    entry = await a.prepare(args());
  const results = await Promise.allSettled([a.submit(entry), b.submit(entry)]);
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((x) => x.status === 'rejected')).toHaveLength(1);
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'copy_family_trip_with_fx_v2')).toHaveLength(1);
  expect(await phase()).toBe('committed');
});
it('cold inspection resolves a lost reply without repeating the copy', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  transport.rpc.mockImplementationOnce(async (name, p) => {
    await actual(name, p);
    throw Error('lost reply');
  });
  await expect(w.submit(entry)).rejects.toThrow('lost reply');
  const held = await saved();
  expect(await phase()).toBe('attempted');
  expect(await rows()).toEqual([entry.row]);
  const cold = await open();
  expect(await cold.entries()).toEqual([held]);
  const done = await cold.inspect(held);
  expect(checkedTripFxCopyEntry(done).phase).toBe('committed');
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'copy_family_trip_with_fx_v2',
    'get_family_trip_fx_copy_outcome_v2',
  ]);
});
it('an absent outcome never triggers replay; a separate explicit retry keeps the exact operation', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  transport.rpc.mockRejectedValueOnce(Error('never arrived'));
  await expect(w.submit(entry)).rejects.toThrow();
  const held = await saved(),
    before = await state();
  await expect(w.inspect(held)).rejects.toMatchObject({ code: '42501' });
  expect(await state()).toEqual(before);
  expect(transport.rpc).toHaveBeenCalledTimes(2);
  await w.retry(held);
  expect(await phase()).toBe('committed');
  expect((await saved()).row).toEqual(entry.row);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'copy_family_trip_with_fx_v2',
    'get_family_trip_fx_copy_outcome_v2',
    'copy_family_trip_with_fx_v2',
    'get_family_trip_fx_copy_outcome_v2',
  ]);
});
it('a successor workspace retries with its current scope while retaining the original session', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  transport.rpc.mockRejectedValueOnce(Error('not sent'));
  await expect(w.submit(entry)).rejects.toThrow();
  const held = await saved();
  sid = next;
  await expect(w.retry(held)).rejects.toThrow();
  expect(transport.rpc).toHaveBeenCalledTimes(1);
  const done = await (await open()).retry(held);
  expect(checkedTripFxCopyEntry(done).original.command.scope.session_id).toBe(record.scope.session_id);
  expect(checkedTripFxCopyEntry(done).outcome?.scope.session_id).toBe(next);
});
it('a successor cannot arm an old prepared request but may withdraw it locally', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  sid = next;
  const cold = await open();
  await expect(cold.submit(entry)).rejects.toThrow();
  expect(await phase()).toBe('prepared');
  expect(checkedTripFxCopyEntry(await cold.withdraw(entry)).phase).toBe('withdrawn');
  expect(transport.rpc).not.toHaveBeenCalled();
});
it.each([
  'prepared-retry',
  'prepared-inspect',
  'attempted-submit',
  'attempted-withdraw',
  'committed-submit',
  'committed-retry',
  'committed-withdraw',
  'withdrawn-inspect',
] as const)('rejects invalid phase %s without deleting or sending', async (kind) => {
  const w = await open();
  let entry = await w.prepare(args());
  const [p, action] = kind.split('-');
  if (p === 'attempted') entry = await markTripFxCopyAttempted(captureWriteSession(), entry, record.scope);
  if (p === 'committed') entry = await w.submit(entry);
  if (p === 'withdrawn') entry = await w.withdraw(entry);
  transport.rpc.mockClear();
  const before = await state();
  await expect(w[action as 'submit' | 'retry' | 'inspect' | 'withdraw'](entry)).rejects.toThrow();
  expect(await state()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('disabled dispatch blocks sends before arming but leaves inspection and terminal reinspection available', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  enabled = false;
  await expect(w.submit(entry)).rejects.toThrow();
  expect(await phase()).toBe('prepared');
  enabled = true;
  const held = await markTripFxCopyAttempted(captureWriteSession(), entry, record.scope);
  committed = true;
  enabled = false;
  await expect(w.retry(held)).rejects.toThrow();
  const done = await w.inspect(held);
  sid = next;
  const again = await (await open()).inspect(done);
  expect(again).toEqual(done);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_trip_fx_copy_outcome_v2',
    'get_family_trip_fx_copy_outcome_v2',
  ]);
});
it('native dispatch stays closed while existing outcomes can be inspected', async () => {
  const w = await open(),
    entry = await w.prepare(args()),
    held = await markTripFxCopyAttempted(captureWriteSession(), entry, record.scope);
  transport.native = true;
  const native = await open();
  expect(() => native.prepare(args())).toThrow();
  await expect(native.retry(held)).rejects.toThrow();
  committed = true;
  await native.inspect(held);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_trip_fx_copy_outcome_v2']);
});
it('offline withdrawal changes only the prepared local journal and sends nothing', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  setForcedOffline(true);
  enabled = false;
  transport.auth.mockRejectedValue(Error('must not read Auth'));
  const done = await w.withdraw(entry);
  expect(done.row).toEqual(entry.row);
  expect(done.state).toBe('cancelled');
  expect(await rows()).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
});
async function pending(kind: string) {
  if (kind === 'import')
    await offlineDb.importFiles.put({
      jobId: 'held',
      fileName: 'original',
      createdAt: 1,
      blob: new Blob(['original']),
    });
  else if (kind === 'packing')
    await offlineDb.syncMeta.put({
      tripId: PACKING_TERMINAL_ARCHIVE_KEY,
      familyPackingTerminalArchive: { version: 99 },
    } as never);
  else if (kind === 'creation')
    await offlineDb.syncMeta.put({
      tripId: CREATION_TERMINAL_ARCHIVE_KEY,
      familyCreationTerminalArchive: { version: 99 },
    } as never);
  else if (kind === 'file') {
    const store = await openTripFileUploadStore(fixture.repo, trip),
      original = await store.prepare(new File(['%PDF-original'], 'ticket.pdf', { type: 'application/pdf' }));
    await store.retain(crypto.randomUUID(), original);
  } else if (kind === 'other-original') {
    const existing = await saved(),
      p = parseTripFxCopyOriginal({
        ...(existing.row.body as object),
        command: {
          ...checkedTripFxCopyEntry(existing).original.command,
          operation_id: next,
          scope: { ...record.scope, trip_id: otherTrip },
        },
      });
    const row = {
      ...existing.row,
      id: next,
      tripId: (await fixture.repo.views()).ids.register('trip', otherTrip),
      url: tripFxCopyOriginalUrl(p),
      body: p,
    };
    const entry = { ...existing, id: next, row, row_sha256: await packingDependencyHash(row, true) },
      meta = await offlineDb.syncMeta.get(KEY);
    await offlineDb.transaction('rw', offlineDb.syncMeta, offlineDb.mutationQueue, async () => {
      await offlineDb.mutationQueue.add(row);
      await offlineDb.syncMeta.put(originalCommandMetadata(meta, 'trip_fx_copies', [existing, entry]));
    });
  } else
    await offlineDb.mutationQueue.put({
      id: next,
      tripId: kind === 'unknown' ? 0 : native,
      method: 'PATCH',
      url: '/trips/' + trip + '/title',
      body: { title: 'Pending edit' },
      status: 'pending',
      attempts: 0,
      createdAt: 1,
    } as QueuedMutation);
}
it.each(['queue', 'unknown', 'import', 'packing', 'creation', 'file', 'other-original'])(
  'pending %s blocks a new send without arming or discarding originals',
  async (kind) => {
    const w = await open(),
      entry = await w.prepare(args());
    await pending(kind);
    const before = await state();
    await expect(w.submit(entry)).rejects.toThrow();
    expect(await state()).toEqual(before);
    expect(await phase()).toBe('prepared');
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it.each(['queue', 'import', 'packing', 'creation', 'file', 'other-original'])(
  'inspection/completion preserves unrelated pending %s rather than trapping the copy',
  async (kind) => {
    const w = await open(),
      entry = await w.prepare(args()),
      held = await markTripFxCopyAttempted(captureWriteSession(), entry, record.scope);
    await pending(kind);
    const before = await state();
    committed = true;
    await w.inspect(held);
    expect(await rows()).toEqual(before.rows.filter((r) => r.id !== held.id));
    const meta = await offlineDb.syncMeta.get(KEY),
      other = originalCommandDomains(before.meta)!.trip_fx_copies.filter((e) => e.id !== held.id);
    expect(originalCommandDomains(meta)!.trip_fx_copies.filter((e) => e.id !== held.id)).toEqual(other);
    expect(await offlineDb.importFiles.count()).toBe(kind === 'import' ? 1 : 0);
  }
);
it('completion preserves new pending edits that arrive during the copy request', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  transport.rpc.mockImplementationOnce(async (name, p) => {
    await pending('queue');
    return actual(name, p);
  });
  const done = await w.submit(entry);
  expect(done.state).toBe('committed');
  expect((await rows()).map((r) => r.id)).toEqual([next]);
});
it.each(['source', 'session', 'disposed', 'layer', 'native', 'views', 'flag', 'offline'] as const)(
  'a mid-request %s change preserves the attempted original',
  async (kind) => {
    const w = await open(),
      entry = await w.prepare(args());
    transport.rpc.mockImplementationOnce(async (name, p) => {
      const result = await actual(name, p);
      if (kind === 'source') transport.source = 'https://other.invalid';
      if (kind === 'session') sid = next;
      if (kind === 'disposed') disposed = true;
      if (kind === 'layer') fixture.repo.setLayer(trip, 'myDraft');
      if (kind === 'native') transport.native = true;
      if (kind === 'views') fixture.repo.clear();
      if (kind === 'flag') enabled = false;
      if (kind === 'offline') setForcedOffline(true);
      return result;
    });
    await expect(w.submit(entry)).rejects.toThrow();
    expect(await rows()).toEqual([entry.row]);
    expect(originalCommandDomains(await offlineDb.syncMeta.get(KEY))!.trip_fx_copies[0].state).toBe('pending');
    expect(transport.rpc).toHaveBeenCalledTimes(1);
  }
);
it('refuses missing cross-tab locks before dispatch and leaves the prepared request intact', async () => {
  const w = await open(),
    entry = await w.prepare(args()),
    before = await state();
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(w.submit(entry)).rejects.toThrow('queue lock');
  expect(await state()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('refuses read-only mode before arming', async () => {
  const w = await open(),
    entry = await w.prepare(args()),
    before = await state(),
    release = installReadOnlySession();
  try {
    expect(() => w.submit(entry)).toThrow();
  } finally {
    release();
  }
  expect(await state()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('a marker write failure leaves a prepared original and makes no request', async () => {
  const w = await open(),
    entry = await w.prepare(args()),
    before = await state(),
    put = vi.spyOn(currentOfflineDatabase().syncMeta, 'put').mockRejectedValueOnce(Error('disk write failed'));
  await expect(w.submit(entry)).rejects.toThrow('disk write failed');
  put.mockRestore();
  expect(await state()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
  await w.submit(entry);
  expect(await phase()).toBe('committed');
});
it('a completion write failure rolls back row removal, then inspection finishes without another copy', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  let restore = () => {};
  transport.rpc.mockImplementation(async (name, p) => {
    const result = await actual(name, p);
    if (name === 'get_family_trip_fx_copy_outcome_v2') {
      const spy = vi.spyOn(currentOfflineDatabase().syncMeta, 'put').mockRejectedValueOnce(Error('disk write failed'));
      restore = () => spy.mockRestore();
    }
    return result;
  });
  await expect(w.submit(entry)).rejects.toThrow('disk write failed');
  restore();
  transport.rpc.mockImplementation(actual);
  expect(await rows()).toEqual([entry.row]);
  expect(await phase()).toBe('attempted');
  await (await open()).inspect(await saved());
  expect(await rows()).toEqual([]);
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'copy_family_trip_with_fx_v2')).toHaveLength(1);
});
it('captures expected rows before asynchronous dispatch rather than accepting caller mutation', async () => {
  const w = await open(),
    entry = await w.prepare(args()),
    original = structuredClone(entry),
    pending = w.submit(entry);
  entry.row.createdAt++;
  (entry.row.body as { command: { title: string } }).command.title = 'Replacement';
  expect((await pending).row).toEqual(original.row);
  expect(await rows()).toEqual([]);
});
it('a late queue alteration prevents inspection/acknowledgement without cleanup or replay', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  transport.rpc.mockImplementationOnce(async (name, p) => {
    const result = await actual(name, p);
    await offlineDb.mutationQueue.update(entry.id, { createdAt: entry.row.createdAt + 1 });
    return result;
  });
  await expect(w.submit(entry)).rejects.toThrow();
  expect(transport.rpc).toHaveBeenCalledTimes(1);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(originalCommandDomains(await offlineDb.syncMeta.get(KEY))!.trip_fx_copies[0].row).toEqual(entry.row);
});

it.each(['source', 'user_id', 'family_id', 'person_id'] as const)(
  'an account/source switch during RPC preserves the old account original: %s',
  async (kind) => {
    const w = await open(),
      entry = await w.prepare(args());
    const originalOwner = {
      format: 'family.native-owner.v1' as const,
      source: transport.source,
      native_user: 275301,
      user_id: record.scope.user_id,
      person_id: record.scope.person_id,
      family_id: record.scope.family_id,
    };
    transport.rpc.mockImplementationOnce(async (name, p) => {
      const result = await actual(name, p);
      await fixture.switchTo({ ...originalOwner, [kind]: kind === 'source' ? 'https://different.invalid' : next });
      return result;
    });
    await expect(w.submit(entry)).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
    await fixture.switchTo(originalOwner);
    expect(await rows()).toEqual([entry.row]);
    expect(await phase()).toBe('attempted');
    expect(transport.rpc).toHaveBeenCalledTimes(1);
  }
);
it.each(['source', 'family'] as const)('a fresh mismatched source header blocks dispatch: %s', async (kind) => {
  const w = await open(),
    entry = await w.prepare(args()),
    before = await state();
  vi.mocked(fixture.repo.tripHeader).mockResolvedValue({
    id: kind === 'source' ? otherTrip : trip,
    family_id: kind === 'family' ? next : record.scope.family_id,
  } as never);
  await expect(w.submit(entry)).rejects.toThrow();
  expect(await state()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('source access revocation before outcome inspection preserves the uncertain original', async () => {
  const w = await open(),
    entry = await w.prepare(args());
  transport.rpc.mockImplementationOnce(async (name, p) => {
    const result = await actual(name, p);
    vi.mocked(fixture.repo.tripHeader).mockRejectedValueOnce(Error('source access revoked'));
    return result;
  });
  await expect(w.submit(entry)).rejects.toThrow('source access revoked');
  expect(await rows()).toEqual([entry.row]);
  expect(await phase()).toBe('attempted');
  expect(transport.rpc).toHaveBeenCalledTimes(1);
});
it.each(['null', 'legacy', 'source', 'scope'] as const)(
  'an incomplete or mismatched outcome never completes or replays the journal: %s',
  async (kind) => {
    const w = await open(),
      entry = await w.prepare(args());
    transport.rpc.mockImplementation(async (name, p) => {
      if (name === 'copy_family_trip_with_fx_v2') return actual(name, p);
      const value = reply();
      if (kind === 'source') value.source_trip_id = otherTrip;
      if (kind === 'scope') value.scope.session_id = next;
      return { data: kind === 'null' ? null : kind === 'legacy' ? record.receipt : value, error: null };
    });
    await expect(w.submit(entry)).rejects.toThrow();
    expect(await rows()).toEqual([entry.row]);
    expect(await phase()).toBe('attempted');
    expect(transport.rpc).toHaveBeenCalledTimes(2);
  }
);
