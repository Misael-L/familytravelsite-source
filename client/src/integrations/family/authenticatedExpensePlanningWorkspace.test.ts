import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expensePlanningCommandSqlFixture.json';
import * as prior from '../../../tests/fixtures/originalCommandArchive-4db166b';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import {
  currentOfflineDatabase,
  detachOfflineDatabase,
  offlineDb,
  reopenForUser,
  type QueuedMutation,
} from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY } from '../../db/originalCommandArchive';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpensePlanningWorkspace as createWorkspace } from './authenticatedExpensePlanningWorkspace';
import { checkedExpensePlanningEntry, readExpensePlanningJournal } from './expensePlanningJournal';
import { packingDependencyHash } from './packingBagDependencyContract';
const transport = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  auth: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn> },
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => transport.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => transport.source }));
vi.mock('@family/backend/supabase/stayRpc', async (load) => ({
  ...(await load<object>()),
  stayAuthIdentity: () => transport.auth(),
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => transport.native }));
const r = wire.records as any,
  base = {
    format: 'family.expense-planning-original.v1',
    source_url: 'http://127.0.0.1:58071',
    command: structuredClone(r.command),
  },
  p = base.command,
  trip = p.scope.trip_id,
  other = 'fc294000-0000-4000-8000-000000000001';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  sid: string,
  enabled: boolean,
  disposed: boolean,
  terminal: 'unknown' | 'committed' | 'cancelled',
  native: number;
const env = () => ({ source: () => transport.source, disposed: () => disposed, canDispatch: () => enabled });
const open = () => createWorkspace(fixture.repo, env(), trip),
  args = () => ({
    operation_id: p.operation_id,
    expense_id: p.expense_id,
    desired: structuredClone(p.context.desired),
  });
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const entry = async () => (await readExpensePlanningJournal(captureWriteSession())).entries[0];
const phase = async () => checkedExpensePlanningEntry(await entry()).phase;
const context = () => structuredClone(r.write_context);
const response = () => ({
  format: 'family.expense-planning-outcome.v1',
  operation_id: p.operation_id,
  expense_id: p.expense_id,
  current_scope: { ...p.scope, session_id: sid },
  status: terminal,
  acknowledgement: terminal === 'committed' ? structuredClone(r.ack) : null,
});
async function actual(name: string, a: any) {
  if (name === 'get_family_expense_planning_write_context_v1') {
    expect(a).toEqual({ p_trip_id: trip, p_expense_id: p.expense_id, p_desired: p.context.desired });
    return { data: context(), error: null };
  }
  if (name === 'get_family_expense_planning_context_v1') {
    const c = structuredClone(p.context);
    c.money.scope.session_id = sid;
    c.desired = structuredClone(a.p_desired);
    if (terminal === 'committed') c.planning = structuredClone(r.ack.state_after);
    return { data: c, error: null };
  }
  expect(a.p_command).toEqual(p);
  if (name === 'save_family_expense_planning_command_v1') {
    expect(await phase()).toBe('attempted');
    terminal = 'committed';
    return { data: structuredClone(r.ack), error: null };
  }
  if (name === 'get_family_expense_planning_outcome_v1') {
    if (a.p_cancel) {
      expect(['cancellation_pending', 'committed', 'cancelled']).toContain(await phase());
      if (terminal === 'unknown') terminal = 'cancelled';
    }
    return { data: response(), error: null };
  }
  throw Error('Unexpected planning route ' + name);
}
beforeEach(async () => {
  _resetNetworkMode();
  mutationQueue._resetFlushing();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const n of [
    'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION',
  ])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  transport.source = 'http://127.0.0.1:58071';
  transport.native = false;
  sid = p.scope.session_id;
  enabled = true;
  disposed = false;
  terminal = 'unknown';
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: transport.source,
    native_user: 296301,
    user_id: p.scope.user_id,
    person_id: p.scope.person_id,
    family_id: p.scope.family_id,
  });
  await fixture.repo.session();
  native = (await fixture.repo.views()).ids.register('trip', trip);
  vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(
    async (id) => ({ id: String(id), family_id: p.scope.family_id }) as never
  );
  transport.auth.mockReset().mockImplementation(async () => ({ user_id: p.scope.user_id, session_id: sid }));
  transport.client = { rpc: transport.rpc };
  transport.rpc.mockReset().mockImplementation(actual);
});
afterEach(async () => {
  mutationQueue._resetFlushing();
  vi.restoreAllMocks();
  await fixture.close();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});

it('opens without an automatic read, command or outcome lookup', async () => {
  const w = await open();
  expect(await w.entries()).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('captures complete counts, financial observation, scope and source before sending', async () => {
  const w = await open(),
    e = await w.prepare(args());
  expect(e.row.body).toEqual(base);
  expect(e.row_sha256).toBe(await packingDependencyHash(e.row, true));
  expect(await phase()).toBe('prepared');
  expect((await snapshot()).rows).toEqual([e.row]);
});
it('uses sticky archive21 while predecessor archive20 refuses to change its bytes', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    s = await snapshot();
  expect((s.meta!.familyBookingCreationArchive as any).format).toBe('family.original-command-archive.v21');
  expect(prior.originalCommandDomains(s.meta)).toBeNull();
  expect(prior.originalCommandPending(s.meta)).toBe(true);
  expect(() => prior.originalCommandMetadata(s.meta, 'trip_planning_copies', [])).toThrow();
  await w.withdraw(e);
  expect(prior.originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toBeNull();
});
it('marks dispatch before RPC and stores committed proof atomically with row removal', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    done = await w.submit(e);
  expect(checkedExpensePlanningEntry(done).phase).toBe('committed');
  expect(done.row).toEqual(e.row);
  expect((await snapshot()).rows).toEqual([]);
  expect(await w.entries()).toEqual([done]);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_expense_planning_write_context_v1',
    'save_family_expense_planning_command_v1',
  ]);
});
it('recovers a lost committed reply after database close/reopen without resending', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'save_family_expense_planning_command_v1') throw Error('Reply lost');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow('Reply lost');
  expect(await phase()).toBe('attempted');
  const before = await snapshot(),
    db = currentOfflineDatabase(),
    name = db.name;
  db.close();
  detachOfflineDatabase();
  await reopenForUser(296301);
  expect(currentOfflineDatabase().name).toBe(name);
  expect(await snapshot()).toEqual(before);
  fixture.repo.clear();
  await fixture.repo.session();
  transport.rpc.mockClear().mockImplementation(actual);
  const cold = await open();
  expect(transport.rpc).not.toHaveBeenCalled();
  const done = await cold.inspect((await cold.entries())[0]);
  expect(checkedExpensePlanningEntry(done).phase).toBe('committed');
  expect(done.row).toEqual(e.row);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_expense_planning_outcome_v1']);
});
it('unknown inspection leaves the complete attempted original untouched', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.submit(e)).rejects.toThrow();
  const held = await entry(),
    before = await snapshot();
  transport.rpc.mockClear().mockImplementation(actual);
  expect(await w.inspect(held)).toEqual(held);
  expect(await snapshot()).toEqual(before);
  expect(transport.rpc).toHaveBeenCalledOnce();
  expect(transport.rpc.mock.calls[0][1].p_cancel).toBe(false);
});
it('explicit retry preserves operation/context instead of fetching another preparation', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockClear().mockImplementation(actual);
  await w.retry(await entry());
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('save_family_expense_planning_command_v1', { p_command: p });
});
it('withdraws only unsubmitted requests offline, without Auth or RPC', async () => {
  const w = await open(),
    e = await w.prepare(args());
  setForcedOffline(true);
  transport.rpc.mockClear();
  transport.auth.mockClear();
  await w.withdraw(e);
  expect(await phase()).toBe('withdrawn');
  expect((await snapshot()).rows).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(transport.auth).not.toHaveBeenCalled();
});
it('cancels explicitly after a lost save and keeps original history', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  const done = await w.cancel(await entry());
  expect(checkedExpensePlanningEntry(done).phase).toBe('cancelled');
  expect(done.row).toEqual(e.row);
  expect((await snapshot()).rows).toEqual([]);
});
it('a lost cancellation stays pending until inspection and never rearms send', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'get_family_expense_planning_outcome_v1' && a.p_cancel) throw Error('Stop reply lost');
    return out;
  });
  await expect(w.cancel(e)).rejects.toThrow('Stop reply lost');
  expect(await phase()).toBe('cancellation_pending');
  await expect(w.submit(await entry())).rejects.toThrow();
  await expect(w.retry(await entry())).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  expect(checkedExpensePlanningEntry(await w.inspect(await entry())).phase).toBe('cancelled');
});
it('unknown after undelivered stop preserves cancellation pending and blocks replacement operations', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockRejectedValue(Error('Before delivery'));
  await expect(w.cancel(e)).rejects.toThrow();
  const held = await entry(),
    before = await snapshot();
  transport.rpc.mockImplementation(actual);
  expect(await w.inspect(held)).toEqual(held);
  expect(await snapshot()).toEqual(before);
  await expect(w.prepare({ ...args(), operation_id: other })).rejects.toThrow();
  await expect(w.retry(held)).rejects.toThrow();
});
it('stopping an already committed operation returns its committed result without undo', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'save_family_expense_planning_command_v1') throw Error('Lost commit');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  expect(checkedExpensePlanningEntry(await w.cancel(await entry())).phase).toBe('committed');
});
it('successor sign-in may inspect/cancel the old original but cannot submit it', async () => {
  const old = await open(),
    e = await old.prepare(args());
  sid = other;
  const w = await open();
  await expect(w.submit(e)).rejects.toThrow();
  transport.rpc.mockClear();
  const done = await w.cancel((await w.entries())[0]);
  expect(checkedExpensePlanningEntry(done).phase).toBe('cancelled');
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_planning_outcome_v1', {
    p_command: p,
    p_cancel: true,
  });
});
it.each(['source', 'disposed', 'gate', 'native', 'session', 'family'] as const)(
  'refuses %s change before a save',
  async (kind) => {
    const w = await open(),
      e = await w.prepare(args());
    if (kind === 'source') transport.source = 'https://other.invalid';
    else if (kind === 'disposed') disposed = true;
    else if (kind === 'gate') enabled = false;
    else if (kind === 'native') transport.native = true;
    else if (kind === 'session') sid = other;
    else
      await fixture.switchTo({
        format: 'family.native-owner.v1',
        source: transport.source,
        native_user: 296302,
        user_id: p.scope.user_id,
        person_id: p.scope.person_id,
        family_id: other,
      });
    transport.rpc.mockClear();
    await expect(w.submit(e)).rejects.toThrow();
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it.each(['', 'invalid'])('refuses an unqualified planning flag %s before Auth', async (flag) => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION', flag);
  transport.auth.mockClear();
  await expect(open()).rejects.toThrow();
  expect(transport.auth).not.toHaveBeenCalled();
});
it('native controls are refused before Auth, including a new workspace', async () => {
  transport.native = true;
  transport.auth.mockClear();
  await expect(open()).rejects.toThrow();
  expect(transport.auth).not.toHaveBeenCalled();
});
it('no Web Lock means no preparation or request', async () => {
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  const w = await open();
  await expect(w.prepare(args())).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it.each(['prepared', 'attempted', 'cancellation_pending'] as const)(
  'generic queue never replays a %s original',
  async (phase) => {
    const w = await open();
    await w.prepare(args());
    if (phase !== 'prepared') {
      transport.rpc.mockRejectedValue(Error('No delivery'));
      await expect(phase === 'attempted' ? w.submit(await entry()) : w.cancel(await entry())).rejects.toThrow();
    }
    const before = await snapshot();
    transport.rpc.mockClear();
    await mutationQueue.flush();
    expect(await snapshot()).toEqual(before);
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it('confirms only fresh current counts and money, never the historical acknowledgement', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    publish = vi.fn();
  transport.rpc.mockClear();
  await w.confirm(done, publish);
  expect(publish).toHaveBeenCalledOnce();
  expect(publish.mock.calls[0][0].planning).toEqual(r.ack.state_after);
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_planning_context_v1', {
    p_trip_id: trip,
    p_expense_id: p.expense_id,
    p_desired: { format: 'family.expense-planning-desired.v1', person_count: null, day_count: null },
  });
});
it('a newer planning value is displayed from its fresh context instead of replaying old state', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    publish = vi.fn();
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'get_family_expense_planning_context_v1') {
      out.data.planning.planning_revision = '2';
      out.data.planning.desired.day_count = 7;
    }
    return out;
  });
  await w.confirm(done, publish);
  expect(publish.mock.calls[0][0].planning.desired.day_count).toBe(7);
  expect((await entry()).proof).toEqual(done.proof);
});
it('failed current read cannot publish historical success', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    before = await snapshot(),
    publish = vi.fn();
  transport.rpc.mockRejectedValue(Error('Read unavailable'));
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it('sign-in change during fresh confirmation prevents publication', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    publish = vi.fn();
  transport.rpc.mockImplementation(async (n, a) => {
    const out = await actual(n, a);
    if (n === 'get_family_expense_planning_context_v1') sid = other;
    return out;
  });
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
});
it.each(['proof', 'hash', 'original', 'orphan'] as const)(
  'refuses corrupted %s without dispatch or data removal',
  async (kind) => {
    const w = await open(),
      e = await w.prepare(args()),
      m = await offlineDb.syncMeta.get(KEY),
      a = (m!.familyBookingCreationArchive as any).expense_planning_commands[0];
    if (kind === 'proof') a.proof = { format: 'foreign' };
    else if (kind === 'hash') a.row_sha256 = '0'.repeat(64);
    else if (kind === 'original') a.row.body.command.context.desired.day_count = 0;
    else await offlineDb.mutationQueue.delete(e.id);
    if (kind !== 'orphan') await offlineDb.syncMeta.put(m!);
    const before = await snapshot();
    transport.rpc.mockClear();
    await expect(w.entries()).rejects.toThrow();
    await expect(w.submit(e)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);
it('two workspaces cannot submit one stale prepared entry twice', async () => {
  const a = await open(),
    b = await open(),
    e = await a.prepare(args()),
    res = await Promise.allSettled([a.submit(e), b.submit(e)]);
  expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'save_family_expense_planning_command_v1')).toHaveLength(1);
});
it.each(['scope', 'source', 'session', 'disposed', 'surface'] as const)(
  'preserves the original when %s changes during I/O',
  async (key) => {
    const w = await open(),
      e = await w.prepare(args());
    let release!: (v: any) => void, entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    transport.rpc.mockImplementation(async (name, a) => {
      if (name === 'save_family_expense_planning_command_v1') {
        expect(await phase()).toBe('attempted');
        entered();
        return new Promise((r) => (release = r));
      }
      return actual(name, a);
    });
    const pending = w.submit(e);
    await started;
    const before = await snapshot();
    if (key === 'session') sid = other;
    else if (key === 'source') transport.source = 'https://other.invalid';
    else if (key === 'disposed') disposed = true;
    else if (key === 'surface') transport.native = true;
    else fixture.repo.clear();
    release({ data: structuredClone(r.ack), error: null });
    await expect(pending).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  }
);
it('changed journal bytes block dispatch without deletion', async () => {
  const w = await open(),
    e = await w.prepare(args());
  await offlineDb.mutationQueue.update(e.id, { attempts: 9 });
  const before = await snapshot();
  transport.rpc.mockClear();
  await expect(w.submit(e)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('unrelated pending work blocks send but not inspection', async () => {
  const w = await open(),
    e = await w.prepare(args());
  await offlineDb.mutationQueue.add({
    id: other,
    tripId: native,
    method: 'POST',
    url: '/trips/' + trip + '/x',
    body: {},
    status: 'pending',
    attempts: 0,
    createdAt: 0,
    schemaVersion: 2,
  } as QueuedMutation);
  await expect(w.submit(e)).rejects.toThrow();
  const before = await snapshot();
  await w.inspect(e);
  expect(await snapshot()).toEqual(before);
});

it('an atomic attempt-marker failure cannot dispatch a count change', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    before = await snapshot();
  transport.rpc.mockClear();
  const spy = vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Journal write failed'));
  await expect(w.submit(e)).rejects.toThrow();
  spy.mockRestore();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it('a lost terminal-journal write preserves the attempted original for cold inspection', async () => {
  const w = await open(),
    e = await w.prepare(args());
  let spy: ReturnType<typeof vi.spyOn> | undefined;
  transport.rpc.mockImplementation(async (name, a) => {
    const out = await actual(name, a);
    if (name === 'save_family_expense_planning_command_v1')
      spy = vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Terminal journal failed'));
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow('Terminal journal failed');
  spy?.mockRestore();
  expect(await phase()).toBe('attempted');
  expect((await snapshot()).rows).toEqual([e.row]);
  transport.rpc.mockImplementation(actual);
  const done = await (await open()).inspect(await entry());
  expect(checkedExpensePlanningEntry(done).phase).toBe('committed');
});
it('a terminal receipt cannot be overwritten by a contradictory later outcome', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    before = await snapshot();
  terminal = 'cancelled';
  await expect(w.inspect(done)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});

it.each(['prepared', 'committed', 'cancelled'] as const)(
  'exports complete %s archive21 facts without admitting replay',
  async (state) => {
    const w = await open(),
      e = await w.prepare(args());
    if (state === 'committed') await w.submit(e);
    else if (state === 'cancelled') await w.cancel(e);
    const before = await snapshot(),
      exported = await prepareOriginalWorkExport();
    try {
      const envelope = JSON.parse(await exported.blob.text()),
        payload = JSON.parse(envelope.payload);
      expect(envelope.payload).toContain('family.original-command-archive.v21');
      expect(envelope.payload).toContain('family.expense-planning-original.v1');
      expect(envelope.payload).toContain(p.operation_id);
      expect(envelope.payload).toContain(p.context.observation.expense_row_sha256);
      expect(payload.automatic_replay).toBe(false);
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(envelope.payload))),
        (b) => b.toString(16).padStart(2, '0')
      ).join('');
      expect(envelope.sha256).toBe(hash);
      expect(await snapshot()).toEqual(before);
    } finally {
      exported.dispose();
    }
  }
);
it.each([0, -1, 1.5, 2147483648])('refuses invalid desired count %s before context I/O', async (value) => {
  const w = await open();
  transport.rpc.mockClear();
  await expect(w.prepare({ ...args(), desired: { ...args().desired, person_count: value } })).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect((await snapshot()).rows).toEqual([]);
});
it('a refused context never records a draft or upgrades proposal authority to Direct', async () => {
  const w = await open();
  transport.rpc.mockImplementation(async () => {
    const c = context();
    c.context.money.authority.direct = false;
    c.context.money.authority.propose = true;
    return { data: c, error: null };
  });
  await expect(w.prepare(args())).rejects.toThrow();
  expect((await snapshot()).rows).toEqual([]);
});
it('does not substitute a different desired/context returned by the server', async () => {
  const w = await open();
  transport.rpc.mockImplementation(async () => {
    const c = context();
    c.context.desired.day_count = 4;
    return { data: c, error: null };
  });
  await expect(w.prepare(args())).rejects.toThrow();
  expect((await snapshot()).rows).toEqual([]);
});
it('owns caller input before I/O and does not adopt later mutations', async () => {
  const w = await open(),
    input = args(),
    promise = w.prepare(input);
  input.desired.day_count = 17;
  const e = await promise;
  expect(checkedExpensePlanningEntry(e).original.command.context.desired.day_count).toBe(3);
});
it('duplicate initial preparations reuse their retained original without replacing observations', async () => {
  const w = await open(),
    a = w.prepare(args()),
    b = w.prepare(args());
  expect(await a).toEqual(await b);
  expect(transport.rpc).toHaveBeenCalledOnce();
});
it('cancelled requests cannot be confirmed as a completed planning change', async () => {
  const w = await open(),
    done = await w.cancel(await w.prepare(args())),
    publish = vi.fn();
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
});
it('reads current counts separately from write admission and without retaining an original', async () => {
  const w = await open();
  enabled = false;
  transport.rpc.mockClear();
  const current = await w.readCurrent(p.expense_id);
  expect(current.planning.desired).toEqual(p.context.planning.desired);
  expect(transport.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_planning_context_v1', {
    p_trip_id: trip,
    p_expense_id: p.expense_id,
    p_desired: { format: 'family.expense-planning-desired.v1', person_count: null, day_count: null },
  });
  expect((await snapshot()).rows).toEqual([]);
});
it('an explicitly loaded context binds preparation after normalizing only desired counts', async () => {
  const w = await open(),
    current = await w.readCurrent(p.expense_id),
    e = await w.prepare({ ...args(), expected_context: current });
  expect(checkedExpensePlanningEntry(e).original.command.context).toEqual(p.context);
});
it.each(['clock', 'money', 'counts', 'receipts', 'FX'] as const)(
  'refuses changed %s after the editor read instead of rebasing',
  async (kind) => {
    const w = await open(),
      current = await w.readCurrent(p.expense_id);
    transport.rpc.mockImplementation(async (n, a) => {
      const out = await actual(n, a);
      if (n === 'get_family_expense_planning_write_context_v1') {
        const c = out.data.context;
        if (kind === 'clock')
          c.observation.expense_collection_revision = (
            BigInt(c.observation.expense_collection_revision) + 1n
          ).toString();
        else if (kind === 'money') c.money.state.note = 'Changed';
        else if (kind === 'counts') {
          c.planning.desired.person_count = 4;
          c.planning.planning_revision = '1';
        } else if (kind === 'receipts') c.observation.receipts_sha256 = 'f'.repeat(64);
        else c.observation.fx_sha256 = 'f'.repeat(64);
      }
      return out;
    });
    await expect(w.prepare({ ...args(), expected_context: current })).rejects.toThrow();
    expect((await snapshot()).rows).toEqual([]);
  }
);
