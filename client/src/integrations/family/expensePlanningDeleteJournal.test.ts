import {
  createExpensePlanningDeleteCommandClient,
  prepareExpensePlanningDeleteReviewOriginal,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningDeleteCommandSqlFixture.json';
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
  originalCommandMetadata,
} from '../../db/originalCommandArchive';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import {
  checkedExpensePlanningDeleteEntry,
  markExpensePlanningDeleteAttempted,
  readExpensePlanningDeleteJournal,
} from './expensePlanningDeleteJournal';
import { createExpensePlanningDeleteRecovery as createRecovery } from './expensePlanningDeleteRecovery';
import { packingDependencyHash } from './packingBagDependencyContract';
const r = wire.records as any,
  SOURCE = 'http://127.0.0.1:58071',
  native = 39;
const id = (n: number) => 'fc296200-0000-4000-8000-' + n.toString(16).padStart(12, '0');
const original = (kind = 'direct') =>
  kind === 'review'
    ? prepareExpensePlanningDeleteReviewOriginal({
        source_url: SOURCE,
        operation_id: r.approve_original.operation_id,
        proposal: r.proposal_detail,
        decision: 'approve',
        note: null,
      })
    : ({
        format: 'family.expense-fx-delete-intent.v2',
        source_url: SOURCE,
        command: structuredClone(kind === 'propose' ? r.proposal_original : r.planned_original),
      } as any);
let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined,
  active: boolean,
  enabled: boolean,
  scope: any,
  server: string,
  ownerIdentity: any,
  save: Mock<(...args: any[]) => Promise<any>>,
  outcome: Mock<(_p: any, cancel: boolean) => Promise<any>>,
  beforeSend: Mock<() => Promise<void>>,
  fence: Mock<() => Promise<void>>,
  client: ReturnType<typeof createExpensePlanningDeleteCommandClient>,
  p: any;
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const entries = () => readExpensePlanningDeleteJournal(captureWriteSession());
const entry = async () => (await entries()).entries[0];
const phase = async () => checkedExpensePlanningDeleteEntry(await entry()).phase;
function ack() {
  return structuredClone(
    p.format === 'family.expense-fx-delete-review-intent.v2'
      ? r.approve_ack
      : p.command.publication === 'propose'
        ? r.proposal_ack
        : r.direct_ack
  );
}
function response() {
  const a = ack();
  return {
    format: 'family.expense-fx-delete-outcome.v2',
    current_scope: structuredClone(scope),
    operation_id: p.command.operation_id,
    expense_id: a.expense_id,
    status: server,
    acknowledgement: ['committed', 'proposed'].includes(server) ? a : null,
  };
}
const check = () => {
  if (!active) throw Error('Disposed');
};
const open = () =>
  createRecovery(captureWriteSession(), scope, native, client, {
    assertCurrent: check,
    canDispatch: () => enabled,
    fence,
    beforeSend,
  });
async function setup(kind = 'direct') {
  p = original(kind);
  scope = structuredClone(p.command.scope);
  active = true;
  enabled = true;
  server = 'unknown';
  ownerIdentity = {
    format: 'family.native-owner.v1',
    source: SOURCE,
    native_user: 296200,
    user_id: scope.user_id,
    person_id: scope.person_id,
    family_id: scope.family_id,
  };
  fixture = await familyImportFixture(ownerIdentity);
  save = vi.fn(async () => {
    expect(await phase()).toBe('attempted');
    server =
      p.format === 'family.expense-fx-delete-review-intent.v2' || p.command.publication === 'direct'
        ? 'committed'
        : 'proposed';
    return ack();
  });
  outcome = vi.fn(async (_p: any, cancel: boolean) => {
    if (cancel) {
      expect(['cancellation_pending', 'committed', 'proposed', 'cancelled']).toContain(await phase());
      if (server === 'unknown') server = 'cancelled';
    }
    return response();
  });
  beforeSend = vi.fn(async () => {});
  fence = vi.fn(async () => {
    check();
  });
  client = createExpensePlanningDeleteCommandClient(
    {
      save,
      review: save,
      outcome,
      proposal: async () => {
        throw Error('No implicit read');
      },
      proposals: async () => {
        throw Error('No implicit read');
      },
    },
    { source: () => SOURCE, scope: () => scope, surface: 'web', assertCurrent: check }
  );
  return open();
}
beforeEach(() => {
  _resetNetworkMode();
  mutationQueue._resetFlushing();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  vi.stubEnv('VITE_SUPABASE_URL', SOURCE);
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  for (const n of ['VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION'])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION', 'local-journal-v2');
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (fixture) await fixture.close();
  fixture = undefined;
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
async function cold() {
  currentOfflineDatabase().close();
  detachOfflineDatabase();
  await reopenForUser(ownerIdentity.native_user);
  return open();
}
for (const kind of ['direct', 'propose', 'review'])
  describe(kind + ' journal', () => {
    it('persists the whole immutable original before any send', async () => {
      const work = await setup(kind),
        input = structuredClone(p),
        e = await work.retain(input);
      input.command.scope.session_id = id(8);
      expect(e.row.body).toEqual(p);
      expect(e.row_sha256).toBe(await packingDependencyHash(e.row, true));
      expect(await phase()).toBe('prepared');
      expect(save).not.toHaveBeenCalled();
      const next = await cold();
      expect((await next.entries())[0]).toEqual(e);
    });
    it('commits terminal proof and queue removal together', async () => {
      const work = await setup(kind),
        e = await work.retain(p),
        done = await work.submit(e);
      expect(save).toHaveBeenCalledTimes(1);
      expect(done.state).toBe(kind === 'propose' ? 'proposed' : 'committed');
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      const reopened = await cold();
      expect((await reopened.entries())[0]).toEqual(done);
      await expect(reopened.submit(done)).rejects.toThrow();
      expect(save).toHaveBeenCalledTimes(1);
    });
    it('keeps attempted work after a lost reply and recovers after restart', async () => {
      let work = await setup(kind);
      const e = await work.retain(p);
      save.mockImplementationOnce(async () => {
        server = kind === 'propose' ? 'proposed' : 'committed';
        throw Error('Lost committed reply');
      });
      await expect(work.submit(e)).rejects.toThrow();
      expect(await phase()).toBe('attempted');
      const attempted = await entry();
      work = await cold();
      const done = await work.inspect(attempted);
      expect(done.state).toBe(server);
      expect(save).toHaveBeenCalledTimes(1);
      expect(outcome).toHaveBeenCalledTimes(1);
    });
    it('never resubmits an attempted original after unknown lookup', async () => {
      const work = await setup(kind),
        e = await work.retain(p);
      save.mockRejectedValue(Error('Lost before reply'));
      await expect(work.submit(e)).rejects.toThrow();
      const attempted = await entry();
      expect(await work.inspect(attempted)).toEqual(attempted);
      await expect(work.submit(attempted)).rejects.toThrow();
      await expect(work.withdraw(attempted)).rejects.toThrow();
      expect(save).toHaveBeenCalledTimes(1);
    });
    it('durably marks cancellation before lookup and preserves a lost stop reply', async () => {
      let work = await setup(kind);
      const e = await work.retain(p);
      outcome.mockImplementationOnce(async () => {
        expect(await phase()).toBe('cancellation_pending');
        server = 'cancelled';
        throw Error('Lost stop reply');
      });
      await expect(work.cancel(e)).rejects.toThrow();
      const stopping = await entry();
      expect(await phase()).toBe('cancellation_pending');
      work = await cold();
      await expect(work.submit(stopping)).rejects.toThrow();
      await expect(work.withdraw(stopping)).rejects.toThrow();
      expect((await work.inspect(stopping)).state).toBe('cancelled');
      expect(save).not.toHaveBeenCalled();
    });
    it('preserves cancellation-pending after an unknown result', async () => {
      const work = await setup(kind),
        e = await work.retain(p);
      outcome.mockImplementation(async () => response());
      const next = await work.cancel(e);
      expect(checkedExpensePlanningDeleteEntry(next).phase).toBe('cancellation_pending');
      expect(await work.inspect(next)).toEqual(next);
      expect(await offlineDb.mutationQueue.count()).toBe(1);
    });
    it('withdraws prepared work offline without invoking Auth or server', async () => {
      const work = await setup(kind),
        e = await work.retain(p);
      fence.mockClear();
      setForcedOffline(true);
      const next = await work.withdraw(e);
      expect(checkedExpensePlanningDeleteEntry(next).phase).toBe('withdrawn');
      expect(save).not.toHaveBeenCalled();
      expect(outcome).not.toHaveBeenCalled();
      expect(fence).not.toHaveBeenCalled();
      expect(await offlineDb.mutationQueue.count()).toBe(0);
    });
    it('allows successor inspection/cancellation but not send', async () => {
      let work = await setup(kind);
      const e = await work.retain(p);
      scope = { ...scope, session_id: id(8) };
      work = await cold();
      expect(await work.inspect(e)).toEqual(e);
      await expect(work.submit(e)).rejects.toThrow();
      expect((await work.cancel(e)).state).toBe('cancelled');
      expect(save).not.toHaveBeenCalled();
    });
  });
it('rolls back terminal proof and queue deletion if metadata storage fails', async () => {
  const work = await setup(),
    e = await work.retain(p),
    put = offlineDb.syncMeta.put.bind(offlineDb.syncMeta);
  vi.spyOn(offlineDb.syncMeta, 'put').mockImplementation(() => {
    throw Error('Quota failure');
  });
  await expect(work.submit(e)).rejects.toThrow();
  vi.mocked(offlineDb.syncMeta.put).mockImplementation(put);
  expect(await phase()).toBe('prepared');
  expect(save).not.toHaveBeenCalled();
});
it('keeps attempted recovery if the terminal journal transaction fails after commit', async () => {
  const work = await setup(),
    e = await work.retain(p),
    put = offlineDb.syncMeta.put.bind(offlineDb.syncMeta);
  save.mockImplementationOnce(async () => {
    server = 'committed';
    vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Disk full'));
    return ack();
  });
  await expect(work.submit(e)).rejects.toThrow();
  vi.mocked(offlineDb.syncMeta.put).mockImplementation(put);
  expect(await phase()).toBe('attempted');
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  const done = await work.inspect(await entry());
  expect(done.state).toBe('committed');
  expect(save).toHaveBeenCalledTimes(1);
});
it('compares the exact expected entry and refuses contradictory terminal evidence', async () => {
  const work = await setup(),
    e = await work.retain(p),
    done = await work.submit(e),
    before = await snapshot();
  await expect(work.inspect(e)).rejects.toThrow();
  server = 'cancelled';
  await expect(work.inspect(done)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it.each(['body', 'hash', 'URL', 'proof', 'orphan'])('preserves corrupt %s without a write', async (change) => {
  const work = await setup(),
    e = await work.retain(p),
    m = await offlineDb.syncMeta.get(KEY),
    domains = m!.familyBookingCreationArchive as any,
    row = domains.expense_planning_deletions[0];
  if (change === 'body') row.row.body.command.context.planning.desired.day_count = 99;
  else if (change === 'hash') row.row_sha256 = '0'.repeat(64);
  else if (change === 'URL') row.row.url = '/trips/wrong/family/original';
  else if (change === 'proof') row.proof = { format: 'unknown' };
  else domains.expense_planning_deletions = [];
  await offlineDb.syncMeta.put(m!);
  const before = await snapshot();
  await expect(work.inspect(e)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(save).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
});
it('refuses new work while imports or older queue work remain', async () => {
  const work = await setup();
  await offlineDb.mutationQueue.add({
    id: id(60),
    tripId: native,
    url: '/trips/' + scope.trip_id + '/todo',
    method: 'POST',
    body: {},
    status: 'pending',
    attempts: 0,
    createdAt: 1,
  } as QueuedMutation);
  const before = await snapshot();
  await expect(work.retain(p)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it('does not send without admission or cross-tab locks', async () => {
  const work = await setup(),
    e = await work.retain(p);
  enabled = false;
  await expect(work.submit(e)).rejects.toThrow();
  enabled = true;
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect(work.submit(e)).rejects.toThrow();
  expect(await phase()).toBe('prepared');
  expect(save).not.toHaveBeenCalled();
});
it('holds unknown protocol rows in the generic queue even without a retention marker', async () => {
  await setup();
  const row = {
    id: p.command.operation_id,
    tripId: native,
    url: `/trips/${scope.trip_id}/family/expense-planning-deletions/${p.command.operation_id}/original`,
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
it('serializes competing workspaces so only one dispatch is admitted', async () => {
  const work = await setup(),
    e = await work.retain(p),
    other = open();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  save.mockImplementationOnce(async () => {
    await gate;
    server = 'committed';
    return ack();
  });
  const first = work.submit(e);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const second = other.submit(e);
  release();
  await first;
  await expect(second).rejects.toThrow();
  expect(save).toHaveBeenCalledTimes(1);
});
it('compare-and-swap admits only one durable attempt from the same preparation', async () => {
  const work = await setup(),
    e = await work.retain(p),
    results = await Promise.allSettled([
      markExpensePlanningDeleteAttempted(captureWriteSession(), e, scope),
      markExpensePlanningDeleteAttempted(captureWriteSession(), e, scope),
    ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await phase()).toBe('attempted');
  expect(save).not.toHaveBeenCalled();
});
it('capacity refusal preserves 1000 settled originals and adds no row', async () => {
  const work = await setup();
  const history = Array.from({ length: 1000 }, (_, i) => ({
    id: id(i + 100),
    row: { id: id(i + 100), body: { index: i } } as QueuedMutation,
    row_sha256: 'a'.repeat(64),
    state: 'committed' as const,
    proof: {},
  }));
  await offlineDb.syncMeta.put(originalCommandMetadata(undefined, 'expense_commands', history));
  const before = await snapshot();
  await expect(work.retain(p)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it('byte-capacity refusal never evicts existing history', async () => {
  const work = await setup();
  const old = {
    id: id(70),
    row: { id: id(70), body: { padding: '' } } as QueuedMutation,
    row_sha256: 'a'.repeat(64),
    state: 'committed' as const,
    proof: {},
  };
  let meta = originalCommandMetadata(undefined, 'expense_commands', [old]);
  (old.row.body as any).padding = 'x'.repeat(
    ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES - new TextEncoder().encode(JSON.stringify(meta)).length - 100
  );
  meta = originalCommandMetadata(undefined, 'expense_commands', [old]);
  await offlineDb.syncMeta.put(meta);
  await expect(work.retain(p)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(meta);
});
it('a changed source account leaves the original database untouched', async () => {
  const work = await setup(),
    e = await work.retain(p),
    name = currentOfflineDatabase().name;
  await fixture!.switchTo({ ...ownerIdentity, user_id: id(51), person_id: id(52), native_user: 296251 });
  await expect(async () => work.inspect(e)).rejects.toThrow();
  expect(currentOfflineDatabase().name).not.toBe(name);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  await fixture!.switchTo(ownerIdentity);
  expect((await entries()).entries[0]).toEqual(e);
});
it('disposal after a server commit leaves a recoverable attempted original', async () => {
  const work = await setup(),
    e = await work.retain(p);
  save.mockImplementationOnce(async () => {
    server = 'committed';
    active = false;
    return ack();
  });
  await expect(work.submit(e)).rejects.toThrow();
  active = true;
  expect(await phase()).toBe('attempted');
  expect((await open().inspect(await entry())).state).toBe('committed');
});
it('unknown cancellation can be retried only as cancellation, never as save', async () => {
  const work = await setup(),
    e = await work.retain(p);
  outcome.mockImplementationOnce(async () => response());
  const stop = await work.cancel(e);
  const done = await work.cancel(stop);
  expect(done.state).toBe('cancelled');
  expect(outcome).toHaveBeenCalledTimes(2);
  expect(save).not.toHaveBeenCalled();
});
it('exports pending and settled v23 originals without automatic replay', async () => {
  const work = await setup(),
    e = await work.retain(p);
  const exported = await prepareOriginalWorkExport();
  try {
    const outer = JSON.parse(await exported.blob.text()),
      payload = JSON.parse(outer.payload),
      graph = payload.graph,
      nodes = graph.nodes.map((n: any) => (n.kind === 'array' ? new Array(n.length) : {}));
    const val = (v: any): any =>
      v[0] === 'ref'
        ? nodes[v[1]]
        : v[0] === 'undefined'
          ? undefined
          : v[0] === 'null'
            ? null
            : v[0] === 'number' && v[1] === '-0'
              ? -0
              : v[1];
    graph.nodes.forEach((n: any, i: number) => {
      for (const [key, v] of n.entries || []) nodes[i][key] = val(v);
    });
    const data = val(graph.root);
    expect(payload.automatic_replay).toBe(false);
    expect(data.queue[0].row.body).toEqual(p);
    expect(data.booking_creation_terminal_originals.familyBookingCreationArchive.expense_planning_deletions[0]).toEqual(
      e
    );
    expect((data.booking_creation_terminal_originals.familyBookingCreationArchive as any).format).toBe(
      'family.original-command-archive.v23'
    );
  } finally {
    exported.dispose();
  }
  expect(await phase()).toBe('prepared');
});
it('the qualification flag is required before recovery construction', async () => {
  await setup();
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION', '');
  expect(() => open()).toThrow();
  expect(save).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
});
