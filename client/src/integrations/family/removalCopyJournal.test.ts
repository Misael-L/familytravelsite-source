import { Capacitor } from '@capacitor/core';
import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { createRemovalCopyClient, parseRemovalCopyOriginal } from '@family/backend/lib/costs/removalCopy';
import { createRemovalCopyCancellationClient } from '@family/backend/lib/costs/removalCopyCancellation';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/removalCopyCancellationSqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import {
  currentOfflineDatabase,
  detachOfflineDatabase,
  offlineDb,
  reopenForUser,
  type QueuedMutation,
} from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { packingDependencyHash } from './packingBagDependencyContract';
import { checkedRemovalCopyEntry, markRemovalCopyAttempted, readRemovalCopyJournal } from './removalCopyJournal';
import { removalCopyOriginalUrl } from './removalCopyOriginal';
import { createRemovalCopyRecovery } from './removalCopyRecovery';
const r = wire.records,
  p = parseRemovalCopyOriginal(r.committed_original),
  SOURCE = p.source_url,
  native = 39;
const id = (n: number) => 'fc301200-0000-4000-8000-' + n.toString(16).padStart(12, '0');
let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
let active: boolean, enabled: boolean, scope: ExpenseScope, server: 'unknown' | 'committed' | 'cancelled';
const ownerIdentity = {
  format: 'family.native-owner.v1' as const,
  source: SOURCE,
  native_user: 301200,
  user_id: p.command.scope.user_id,
  person_id: p.command.scope.person_id,
  family_id: p.command.scope.family_id,
};
const phase = async () => checkedRemovalCopyEntry(await entry()).phase;
const entries = () => readRemovalCopyJournal(captureWriteSession());
const entry = async () => (await entries()).entries[0];
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const save = vi.fn(async (_command: unknown) => {
  expect(await phase()).toBe('attempted');
  server = 'committed';
  return structuredClone(r.committed_outcome.acknowledgement);
});
const response = () => ({
  format: 'family.trip-planning-copy-outcome.v4',
  operation_id: p.command.operation_id,
  current_scope: structuredClone(scope),
  status: server,
  acknowledgement: server === 'committed' ? structuredClone(r.committed_outcome.acknowledgement) : null,
  cancellation:
    server === 'cancelled'
      ? {
          ...r.cancelled_outcome.cancellation,
          operation_id: p.command.operation_id,
          source_trip_id: p.command.source_trip_id,
          original_session_id: p.command.scope.session_id,
        }
      : null,
});
const outcome = vi.fn(async (_command: unknown, cancel: boolean): Promise<unknown> => {
  if (cancel) {
    expect(['cancellation_pending', 'cancelled', 'committed']).toContain(await phase());
    if (server === 'unknown') server = 'cancelled';
  }
  return response();
});
const beforeSend = vi.fn(async () => {});
const fence = vi.fn(async () => {
  if (!active) throw Error('Disposed');
});
const check = () => {
  if (!active) throw Error('Disposed');
};
function open(retry = false) {
  const owner = { source: () => SOURCE, scope: () => scope, surface: 'web' as const, assertCurrent: check };
  const copy = createRemovalCopyClient(
    {
      save,
      writeContext: async () => {
        throw Error('No implicit context');
      },
      outcome: async () => {
        throw Error('Old outcome not admitted');
      },
    },
    owner
  );
  const recovery = createRemovalCopyCancellationClient({ outcome }, owner);
  return createRemovalCopyRecovery(
    captureWriteSession(),
    scope,
    native,
    { save: copy.save, ...recovery },
    {
      assertCurrent: check,
      canDispatch: () => enabled,
      currentScope: () => scope,
      fence,
      beforeSend,
      canRetry: () => retry,
    }
  );
}
async function setup() {
  active = true;
  enabled = true;
  server = 'unknown';
  scope = structuredClone(p.command.scope);
  fixture = await familyImportFixture(ownerIdentity);
  return open();
}
async function cold() {
  currentOfflineDatabase().close();
  detachOfflineDatabase();
  await reopenForUser(ownerIdentity.native_user);
  return open();
}
beforeEach(() => {
  _resetNetworkMode();
  mutationQueue._resetFlushing();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  save.mockClear();
  outcome.mockClear();
  beforeSend.mockClear();
  fence.mockClear();
  vi.stubEnv('VITE_SUPABASE_URL', SOURCE);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  for (const n of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (fixture) await fixture.close();
  fixture = undefined;
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('retains an exact detached original and digest before any send, including after cold reopening', async () => {
  const work = await setup(),
    input = structuredClone(p),
    e = await work.retain(input);
  input.command.title = 'Different';
  expect(e.row.body).toEqual(p);
  expect(e.row_sha256).toBe(await packingDependencyHash(e.row, true));
  expect(save).not.toHaveBeenCalled();
  expect(await phase()).toBe('prepared');
  expect((await (await cold()).entries())[0]).toEqual(e);
});
it('stores terminal acknowledgement and removes queue row atomically; cold recovery never sends again', async () => {
  const work = await setup(),
    e = await work.retain(p),
    done = await work.submit(e);
  expect(done.state).toBe('committed');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  const next = await cold();
  expect((await next.entries())[0]).toEqual(done);
  await expect(next.submit(done)).rejects.toThrow();
  expect(save).toHaveBeenCalledTimes(1);
});
it('lost committed reply is recovered by inspection without a second copy', async () => {
  let work = await setup();
  const e = await work.retain(p);
  save.mockImplementationOnce(async () => {
    server = 'committed';
    throw Error('Lost committed reply');
  });
  await expect(work.submit(e)).rejects.toThrow();
  expect(await phase()).toBe('attempted');
  const attempted = await entry();
  work = await cold();
  expect((await work.inspect(attempted)).state).toBe('committed');
  expect(save).toHaveBeenCalledTimes(1);
  expect(outcome).toHaveBeenCalledTimes(1);
});
it('unknown after attempted send remains pending and cannot be resubmitted or withdrawn', async () => {
  let work = await setup();
  const e = await work.retain(p);
  save.mockRejectedValueOnce(Error('Uncertain outcome'));
  await expect(work.submit(e)).rejects.toThrow();
  const attempted = await entry();
  work = await cold();
  expect(await work.inspect(attempted)).toEqual(attempted);
  await expect(work.submit(attempted)).rejects.toThrow();
  await expect(work.withdraw(attempted)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  expect(save).toHaveBeenCalledTimes(1);
});
it('lost cancellation reply keeps cancellation_pending until cold inspection proves the terminal result', async () => {
  let work = await setup();
  const e = await work.retain(p);
  outcome.mockImplementationOnce(async () => {
    expect(await phase()).toBe('cancellation_pending');
    server = 'cancelled';
    throw Error('Lost stop reply');
  });
  await expect(work.cancel(e)).rejects.toThrow();
  const stopping = await entry();
  work = await cold();
  expect(await phase()).toBe('cancellation_pending');
  await expect(work.submit(stopping)).rejects.toThrow();
  await expect(work.withdraw(stopping)).rejects.toThrow();
  expect((await work.inspect(stopping)).state).toBe('cancelled');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(save).not.toHaveBeenCalled();
});
it('unknown cancellation is refused and retained; only another explicit cancellation can resolve it', async () => {
  let work = await setup();
  const e = await work.retain(p);
  outcome.mockImplementationOnce(async () => response());
  await expect(work.cancel(e)).rejects.toThrow();
  const stopping = await entry();
  work = await cold();
  expect(await work.inspect(stopping)).toEqual(stopping);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  await expect(work.submit(stopping)).rejects.toThrow();
  expect((await work.cancel(stopping)).state).toBe('cancelled');
  expect(save).not.toHaveBeenCalled();
});
it('local withdrawal is offline and makes no authenticated request', async () => {
  const work = await setup(),
    e = await work.retain(p);
  setForcedOffline(true);
  fence.mockClear();
  const done = await work.withdraw(e);
  expect(checkedRemovalCopyEntry(done).phase).toBe('withdrawn');
  expect(fence).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect((await (await cold()).entries())[0]).toEqual(done);
});
it('successor may inspect or cancel an old original but cannot submit or retain it as new work', async () => {
  let work = await setup();
  const e = await work.retain(p);
  scope = { ...scope, session_id: id(8) };
  work = await cold();
  expect(await work.inspect(e)).toEqual(e);
  await expect(work.submit(e)).rejects.toThrow();
  await expect(async () => work.retain(p)).rejects.toThrow();
  expect((await work.cancel(e)).state).toBe('cancelled');
  expect(save).not.toHaveBeenCalled();
});
it('rejects a stale workspace after a current-session change before any request', async () => {
  const work = await setup(),
    e = await work.retain(p);
  scope = { ...scope, session_id: id(8) };
  await expect(async () => work.submit(e)).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  expect(await phase()).toBe('prepared');
});
it.each(['attempt', 'terminal'])(
  'storage failure at %s retains recoverable state and rolls back queue deletion',
  async (where) => {
    const work = await setup(),
      e = await work.retain(p),
      put = offlineDb.syncMeta.put.bind(offlineDb.syncMeta);
    if (where === 'attempt') vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Disk full'));
    else
      save.mockImplementationOnce(async () => {
        server = 'committed';
        vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Disk full'));
        return structuredClone(r.committed_outcome.acknowledgement);
      });
    await expect(work.submit(e)).rejects.toThrow();
    vi.mocked(offlineDb.syncMeta.put).mockImplementation(put);
    expect(await phase()).toBe(where === 'attempt' ? 'prepared' : 'attempted');
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    expect(save).toHaveBeenCalledTimes(where === 'attempt' ? 0 : 1);
    if (where === 'terminal') expect((await work.inspect(await entry())).state).toBe('committed');
  }
);
it('competing workspaces admit only one send', async () => {
  const work = await setup(),
    e = await work.retain(p),
    other = open();
  let release: () => void = () => {
    throw Error('Gate unavailable');
  };
  const gate = new Promise<void>((r) => {
    release = r;
  });
  save.mockImplementationOnce(async () => {
    await gate;
    server = 'committed';
    return structuredClone(r.committed_outcome.acknowledgement);
  });
  const first = work.submit(e);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const second = other.submit(e);
  const result = Promise.allSettled([first, second]);
  release();
  expect((await result).map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(save).toHaveBeenCalledTimes(1);
});
it('compare-and-swap permits one durable attempt from the same preparation', async () => {
  const work = await setup(),
    e = await work.retain(p),
    results = await Promise.allSettled([
      markRemovalCopyAttempted(captureWriteSession(), e, scope),
      markRemovalCopyAttempted(captureWriteSession(), e, scope),
    ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await phase()).toBe('attempted');
  expect(save).not.toHaveBeenCalled();
});
it.each(['body', 'hash', 'URL', 'proof', 'orphan', 'live-row', 'terminal-live-row'])(
  'corrupt %s is preserved without repair or dispatch',
  async (change) => {
    const work = await setup();
    let e = await work.retain(p);
    if (change === 'terminal-live-row') e = await work.cancel(e);
    const m = await offlineDb.syncMeta.get(KEY),
      domains = originalCommandDomains(m);
    if (!m || !domains) throw Error('Journal required');
    const saved = domains.removal_copies[0];
    if (change === 'body') (saved.row.body as { command: { title: string } }).command.title = 'Changed';
    else if (change === 'hash') saved.row_sha256 = '0'.repeat(64);
    else if (change === 'URL') saved.row.url = '/wrong';
    else if (change === 'proof') saved.proof = { format: 'family.trip-planning-copy-proof.v1' };
    else if (change === 'orphan')
      (m.familyBookingCreationArchive as { removal_copies: OriginalCommandEntry[] }).removal_copies = [];
    else if (change === 'live-row') await offlineDb.mutationQueue.update(e.id, { createdAt: 123 });
    else await offlineDb.mutationQueue.add(e.row);
    if (['body', 'hash', 'URL', 'proof', 'orphan'].includes(change)) await offlineDb.syncMeta.put(m);
    save.mockClear();
    outcome.mockClear();
    const before = await snapshot();
    await expect(work.inspect(e)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
    expect(save).not.toHaveBeenCalled();
    expect(outcome).not.toHaveBeenCalled();
  }
);
it('terminal evidence cannot be contradicted or interpreted as unknown', async () => {
  const work = await setup(),
    e = await work.retain(p),
    done = await work.cancel(e),
    before = await snapshot();
  server = 'unknown';
  await expect(work.inspect(done)).rejects.toThrow();
  server = 'committed';
  await expect(work.inspect(done)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});
it('disposal after server commit leaves attempted work for a new workspace', async () => {
  const work = await setup(),
    e = await work.retain(p);
  save.mockImplementationOnce(async () => {
    server = 'committed';
    active = false;
    return structuredClone(r.committed_outcome.acknowledgement);
  });
  await expect(work.submit(e)).rejects.toThrow();
  active = true;
  expect(await phase()).toBe('attempted');
  expect((await open().inspect(await entry())).state).toBe('committed');
});
it('a changed source account leaves the original database untouched', async () => {
  const work = await setup(),
    e = await work.retain(p);
  if (!fixture) throw Error('Fixture required');
  await fixture.switchTo({ ...ownerIdentity, user_id: id(51), person_id: id(52), native_user: 301251 });
  await expect(async () => work.inspect(e)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  await fixture.switchTo(ownerIdentity);
  expect((await entries()).entries[0]).toEqual(e);
});
it('without qualification, admission or cross-tab locks no request is sent', async () => {
  const work = await setup(),
    e = await work.retain(p);
  enabled = false;
  await expect(work.submit(e)).rejects.toThrow();
  enabled = true;
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(work.submit(e)).rejects.toThrow();
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', '');
  expect(() => open()).toThrow();
  expect(save).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
});
it('generic flush preserves an unrecognized original route even without a retention marker', async () => {
  await setup();
  const row = {
    id: p.command.operation_id,
    tripId: native,
    url: removalCopyOriginalUrl(p),
    method: 'POST',
    body: { format: 'unknown' },
    status: 'pending',
    attempts: 0,
    createdAt: 1,
    schemaVersion: 2,
  } as QueuedMutation;
  await offlineDb.mutationQueue.add(row);
  const before = await snapshot();
  await mutationQueue.flush();
  expect(await snapshot()).toEqual(before);
  await expect(entries()).rejects.toThrow();
});
it('history capacity refusal does not evict settled originals', async () => {
  const work = await setup(),
    history: OriginalCommandEntry[] = Array.from({ length: 1000 }, (_, i) => ({
      id: id(i + 100),
      row: { id: id(i + 100), body: { index: i } } as QueuedMutation,
      row_sha256: 'a'.repeat(64),
      state: 'committed',
      proof: {},
    }));
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_commands', history));
  const before = await snapshot();
  await expect(work.retain(p)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it('byte capacity refusal leaves both queue and history untouched', async () => {
  const work = await setup(),
    body = { padding: '' },
    old: OriginalCommandEntry = {
      id: id(70),
      row: { id: id(70), body } as QueuedMutation,
      row_sha256: 'a'.repeat(64),
      state: 'committed',
      proof: {},
    };
  let m = originalCommandMetadata(undefined, 'expense_commands', [old]);
  body.padding = 'x'.repeat(
    ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES - new TextEncoder().encode(JSON.stringify(m)).length - 100
  );
  m = originalCommandMetadata(undefined, 'expense_commands', [old]);
  await offlineDb.syncMeta.put(m);
  await expect(work.retain(p)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(m);
});
it('exports exact pending original and terminal proof with automatic replay disabled', async () => {
  const work = await setup(),
    e = await work.retain(p);
  for (const terminal of [false, true]) {
    const expected = terminal ? await work.cancel(e) : e;
    const exported = await prepareOriginalWorkExport();
    try {
      const outer = JSON.parse(await exported.blob.text()) as { payload: string };
      const payload = JSON.parse(outer.payload) as {
        automatic_replay: boolean;
        graph: {
          root: [string, number];
          nodes: { kind: string; length?: number; entries: [string, [string, unknown]][] }[];
        };
      };
      const graph = payload.graph;
      const nodes: Record<string, unknown>[] = graph.nodes.map((n) =>
        n.kind === 'array' ? (new Array(n.length) as unknown as Record<string, unknown>) : {}
      );
      const value = (v: [string, unknown]): unknown =>
        v[0] === 'ref'
          ? nodes[Number(v[1])]
          : v[0] === 'undefined'
            ? undefined
            : v[0] === 'null'
              ? null
              : v[0] === 'number' && v[1] === '-0'
                ? -0
                : v[1];
      graph.nodes.forEach((n, i) => {
        for (const [key, v] of n.entries) nodes[i][key] = value(v);
      });
      const data = value(graph.root) as { booking_creation_terminal_originals: unknown };
      expect(payload.automatic_replay).toBe(false);
      expect(originalCommandDomains(data.booking_creation_terminal_originals)?.removal_copies[0]).toEqual(expected);
    } finally {
      exported.dispose();
    }
  }
});

it('native surface and a change into native never dispatch a retained copy', async () => {
  const work = await setup(),
    e = await work.retain(p);
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  expect(() => open()).toThrow();
  await expect(async () => work.inspect(e)).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
});
it('offline inspection and cancellation leave the original intact', async () => {
  const work = await setup(),
    e = await work.retain(p),
    before = await snapshot();
  setForcedOffline(true);
  await expect(work.inspect(e)).rejects.toThrow();
  await expect(work.cancel(e)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(outcome).not.toHaveBeenCalled();
});
it('an older copy dialect cannot be retained or silently upgraded', async () => {
  const work = await setup(),
    old = { ...structuredClone(p), format: 'family.trip-planning-copy-original.v1' },
    before = await snapshot();
  await expect(async () => work.retain(old as typeof p)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});
it('permission or settled-reference failure prevents an attempt marker', async () => {
  const work = await setup(),
    e = await work.retain(p),
    before = await snapshot();
  beforeSend.mockRejectedValueOnce(Error('Reference not ready'));
  await expect(work.submit(e)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});

it('explicit qualified retry inspects first and resends only an unknown exact original', async () => {
  const old = await setup(),
    e = await old.retain(p);
  save.mockRejectedValueOnce(Error('Before server'));
  await expect(old.submit(e)).rejects.toThrow();
  const attempted = await entry();
  const work = open(true);
  expect((await work.retry(attempted)).state).toBe('committed');
  expect(outcome).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls.every((c) => JSON.stringify(c[0]) === JSON.stringify(p.command))).toBe(true);
});
it.each(['committed', 'cancelled'] as const)('retry learns %s and never resends', async (terminal) => {
  const old = await setup(),
    e = await old.retain(p);
  save.mockRejectedValueOnce(Error('Uncertain'));
  await expect(old.submit(e)).rejects.toThrow();
  server = terminal;
  expect((await open(true).retry(await entry())).state).toBe(terminal);
  expect(save).toHaveBeenCalledTimes(1);
});
it('retry stays closed by default and for successor or cancellation-pending work', async () => {
  const old = await setup(),
    e = await old.retain(p);
  save.mockRejectedValueOnce(Error('Before server'));
  await expect(old.submit(e)).rejects.toThrow();
  const attempted = await entry();
  await expect(old.retry(attempted)).rejects.toThrow();
  scope = { ...scope, session_id: id(9) };
  await expect(open(true).retry(attempted)).rejects.toThrow();
  scope = structuredClone(p.command.scope);
  const work = open(true);
  outcome.mockRejectedValueOnce(Error('Lost stop'));
  await expect(work.cancel(attempted)).rejects.toThrow();
  await expect(work.retry(await entry())).rejects.toThrow();
  expect(save).toHaveBeenCalledTimes(1);
});
