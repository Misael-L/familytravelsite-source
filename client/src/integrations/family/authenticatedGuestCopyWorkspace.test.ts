import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/fixtures/familyGuestCopy322.json';
import * as prior from '../../../tests/fixtures/originalCommandArchive-e238183';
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
import { createAuthenticatedGuestCopyWorkspace as createWorkspace } from './authenticatedGuestCopyWorkspace';
import { checkedGuestCopyEntry, readGuestCopyJournal } from './guestCopyJournal';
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
const r = { ...wire.records, ack: wire.records.committed_outcome.acknowledgement } as any,
  base = structuredClone(r.original),
  p = base.command,
  trip = p.source_trip_id,
  other = 'fc294000-0000-4000-8000-000000000001';
let peopleMissing = false;
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  sid: string,
  enabled: boolean,
  disposed: boolean,
  terminal: 'unknown' | 'committed' | 'cancelled',
  native: number;
const env = () => ({ source: () => transport.source, disposed: () => disposed, canDispatch: () => enabled });
const open = () => createWorkspace(fixture.repo, env(), trip),
  args = () => ({ operation_id: p.operation_id, title: p.title });
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const entry = async () => (await readGuestCopyJournal(captureWriteSession())).entries[0];
const phase = async () => checkedGuestCopyEntry(await entry()).phase;
const context = () => ({
  format: 'family.trip-guest-copy-write-context.v3',
  context: structuredClone(p.context),
  admission: { commands: true, native_controls: false },
});
const response = () => ({
  format: 'family.trip-planning-copy-outcome.v5',
  operation_id: p.operation_id,
  current_scope: { ...p.scope, session_id: sid },
  status: terminal,
  acknowledgement: terminal === 'committed' ? structuredClone(r.ack) : null,
  cancellation:
    terminal === 'cancelled'
      ? {
          ...structuredClone(r.cancelled_outcome.cancellation),
          operation_id: p.operation_id,
          source_trip_id: trip,
          original_session_id: p.scope.session_id,
        }
      : null,
});
function peopleResponse() {
  const rows = r.ack.receipt.identities.person_mappings.map((m: any) => {
    const old = p.context.people.roster.find((row: any) => row.person_id === m.source_person_id);
    return {
      person_id: m.destination_person_id,
      roster_id: m.destination_roster_id,
      display_name: old.display_name,
      color: null,
      kind: m.identity_kind,
      archived: false,
      is_active: m.is_active,
      selectable: m.is_active,
      owner_eligible: m.destination_person_id === p.scope.person_id,
    };
  });
  const owner = rows.find((row: any) => row.person_id === p.scope.person_id);
  return {
    format: 'family.trip-people-view.v1',
    scope: { ...p.scope, session_id: sid, trip_id: r.ack.destination_trip_id },
    revision: '1',
    roster: peopleMissing ? rows.slice(1) : rows,
    directory: rows.filter((row: any) => row.kind === 'family_person'),
    owner,
    ownership: { person_id: owner.person_id, source: 'creator_default', creator_person_id: owner.person_id },
    authority: { manage: true },
    admission: { management_commands: false, native_controls: false },
  };
}
async function actual(name: string, a: any) {
  if (name === 'get_family_trip_people_view_v1') {
    expect(a.p_trip_id).toBe(r.ack.destination_trip_id);
    return { data: peopleResponse(), error: null };
  }
  if (name === 'get_family_trip_guest_copy_write_context_v3') {
    expect(a).toEqual({ p_trip_id: trip });
    return { data: context(), error: null };
  }
  expect(a.p_command).toEqual(p);
  if (name === 'copy_family_trip_with_guest_identities_v3') {
    expect(await phase()).toBe('attempted');
    terminal = 'committed';
    return { data: structuredClone(r.ack), error: null };
  }
  if (name === 'get_family_trip_guest_copy_outcome_v3') {
    if (a.p_cancel) {
      expect(['cancellation_pending', 'committed', 'cancelled']).toContain(await phase());
      if (terminal === 'unknown') terminal = 'cancelled';
    }
    return { data: response(), error: null };
  }
  throw Error('Unexpected planning copy route ' + name);
}
beforeEach(async () => {
  _resetNetworkMode();
  installTestLocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const n of [
    'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
    'VITE_FAMILY_PLANNING_COPY_QUALIFICATION',
  ])
    vi.stubEnv(n, 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_GUEST_COPY_QUALIFICATION', 'local-original-v3');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'local-journal-v2');
  vi.stubEnv('VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION', 'local-workspace-v2');
  transport.source = 'http://127.0.0.1:58071';
  transport.native = false;
  sid = p.scope.session_id;
  enabled = true;
  disposed = false;
  terminal = 'unknown';
  peopleMissing = false;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: transport.source,
    native_user: 294301,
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
  vi.restoreAllMocks();
  await fixture.close();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('opens cold from the dashboard without automatic context, copy or inspection', async () => {
  const w = await open();
  expect(await w.entries()).toEqual([]);
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('retains the complete admitted financial/planning original with a lossless row digest', async () => {
  const e = await (await open()).prepare(args());
  expect(e.row.body).toEqual({ ...base, source_url: transport.source });
  expect(e.row_sha256).toBe(await packingDependencyHash(e.row, true));
  expect(await phase()).toBe('prepared');
  expect((await snapshot()).rows).toEqual([e.row]);
});
it('uses archive27 and makes older writers preserve unknown work', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    state = await snapshot();
  expect((state.meta!.familyBookingCreationArchive as any).format).toBe('family.original-command-archive.v27');
  expect(prior.originalCommandDomains(state.meta)).toBeNull();
  expect(prior.originalCommandPending(state.meta)).toBe(true);
  expect(() => prior.originalCommandMetadata(state.meta, 'trip_fx_copies', [])).toThrow();
  await w.withdraw(e);
  expect(prior.originalCommandDomains(await offlineDb.syncMeta.get(KEY))).toBeNull();
});
it('writes the attempt marker before RPC and stores exact terminal proof before queue removal', async () => {
  const w = await open(),
    e = await w.prepare(args()),
    done = await w.submit(e);
  expect(checkedGuestCopyEntry(done).phase).toBe('committed');
  expect(done.row).toEqual(e.row);
  expect((await snapshot()).rows).toEqual([]);
  expect(await w.entries()).toEqual([done]);
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual([
    'get_family_trip_guest_copy_write_context_v3',
    'copy_family_trip_with_guest_identities_v3',
  ]);
});
it('recovers a lost save after closing and reopening IndexedDB, with no resend', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (name, a) => {
    const out = await actual(name, a);
    if (name === 'copy_family_trip_with_guest_identities_v3') throw Error('Lost copy reply');
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow('Lost copy reply');
  expect(await phase()).toBe('attempted');
  const before = await snapshot(),
    db = currentOfflineDatabase(),
    name = db.name;
  db.close();
  detachOfflineDatabase();
  await reopenForUser(294301);
  expect(currentOfflineDatabase().name).toBe(name);
  expect(await snapshot()).toEqual(before);
  fixture.repo.clear();
  await fixture.repo.session();
  transport.rpc.mockClear().mockImplementation(actual);
  const cold = await open();
  expect(transport.rpc).not.toHaveBeenCalled();
  const done = await cold.inspect((await cold.entries())[0]);
  expect(checkedGuestCopyEntry(done).phase).toBe('committed');
  expect(transport.rpc.mock.calls.map((c) => c[0])).toEqual(['get_family_trip_guest_copy_outcome_v3']);
  expect(done.row).toEqual(e.row);
});
it('keeps an unknown attempted original intact and only retries its exact operation explicitly', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (name, a) => {
    if (name === 'copy_family_trip_with_guest_identities_v3') throw Error('Before server');
    return actual(name, a);
  });
  await expect(w.submit(e)).rejects.toThrow();
  const held = await entry(),
    before = await snapshot();
  expect(await w.inspect(held)).toEqual(held);
  expect(await snapshot()).toEqual(before);
  transport.rpc.mockImplementation(actual);
  await w.retry(held);
  expect(
    transport.rpc.mock.calls
      .filter((c) => c[0] === 'copy_family_trip_with_guest_identities_v3')
      .every((c) => (c[1] as any).p_command.operation_id === p.operation_id)
  ).toBe(true);
});
it('a lost cancellation stays pending, blocks submit/retry/withdraw and recovers by inspection', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (name, a) => {
    const out = await actual(name, a);
    if (name === 'get_family_trip_guest_copy_outcome_v3' && a.p_cancel) throw Error('Lost cancel reply');
    return out;
  });
  await expect(w.cancel(e)).rejects.toThrow('Lost cancel reply');
  const held = await entry();
  expect(await phase()).toBe('cancellation_pending');
  for (const m of ['submit', 'retry', 'withdraw'] as const) await expect(w[m](held)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  const done = await (await open()).inspect(held);
  expect(checkedGuestCopyEntry(done).phase).toBe('cancelled');
  expect(done.row).toEqual(e.row);
  expect((await snapshot()).rows).toEqual([]);
});
it('unknown inspection does not infer cancellation or rearm the original', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (name, a) => {
    if (name === 'get_family_trip_guest_copy_outcome_v3' && a.p_cancel) throw Error('Before server');
    return actual(name, a);
  });
  await expect(w.cancel(e)).rejects.toThrow();
  const held = await entry(),
    before = await snapshot();
  await w.inspect(held);
  expect(await snapshot()).toEqual(before);
  await expect(w.withdraw(held)).rejects.toThrow();
  transport.rpc.mockImplementation(actual);
  expect(checkedGuestCopyEntry(await w.cancel(held)).phase).toBe('cancelled');
});
it('allows successor inspection/cancellation while refusing successor resend', async () => {
  const w = await open(),
    e = await w.prepare(args());
  transport.rpc.mockImplementation(async (name, a) => {
    if (name === 'copy_family_trip_with_guest_identities_v3') throw Error('Before server');
    return actual(name, a);
  });
  await expect(w.submit(e)).rejects.toThrow();
  const held = await entry();
  sid = other;
  transport.rpc.mockClear().mockImplementation(actual);
  const cold = await open();
  await expect(cold.retry(held)).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
  const done = await cold.cancel(held);
  expect(checkedGuestCopyEntry(done).phase).toBe('cancelled');
  expect((done.row.body as any).command.scope.session_id).toBe(p.scope.session_id);
});
it('does not undo a committed copy when cancellation is requested', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args()));
  expect(await w.cancel(done)).toEqual(done);
});
it('permits offline local withdrawal only before any attempted send or cancellation', async () => {
  const w = await open(),
    e = await w.prepare(args());
  setForcedOffline(true);
  expect(checkedGuestCopyEntry(await w.withdraw(e)).phase).toBe('withdrawn');
  expect(transport.rpc).toHaveBeenCalledTimes(1);
});
// Independent reader for the object/array/primitive graph used by these originals.
async function exportedData(blob: Blob) {
  const envelope = JSON.parse(await blob.text()) as { payload: string; sha256: string };
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(envelope.payload))),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
  expect(envelope.sha256).toBe(digest);
  type Value = [string, unknown?];
  type Node = { kind: 'object' | 'array'; length?: number; entries: [string, Value][] };
  const payload = JSON.parse(envelope.payload) as { automatic_replay: boolean; graph: { root: Value; nodes: Node[] } };
  expect(payload.automatic_replay).toBe(false);
  const objects: object[] = payload.graph.nodes.map((n) => {
    if (n.kind === 'object') return {};
    if (n.kind === 'array') return new Array(n.length);
    throw Error('Unexpected graph node');
  });
  const value = ([kind, data]: Value): unknown => {
    if (kind === 'ref') return objects[Number(data)];
    if (kind === 'null') return null;
    if (kind === 'undefined') return undefined;
    if (kind === 'number') return data === '-0' ? -0 : Number(data);
    if (kind === 'boolean' || kind === 'string') return data;
    throw Error('Unexpected graph value');
  };
  payload.graph.nodes.forEach((node, index) => {
    for (const [key, v] of node.entries)
      Object.defineProperty(objects[index], key, { value: value(v), enumerable: true });
  });
  return value(payload.graph.root) as {
    booking_creation_terminal_originals: unknown;
    queue: { key: string; row: QueuedMutation }[];
    imports: unknown[];
  };
}
it.each(['pending', 'committed', 'cancelled', 'withdrawn'] as const)(
  'exports exact %s V3 original and terminal proof without rewriting or replay admission',
  async (state) => {
    const w = await open(),
      e = await w.prepare(args());
    if (state === 'committed') await w.submit(e);
    if (state === 'cancelled') await w.cancel(e);
    if (state === 'withdrawn') await w.withdraw(e);
    const before = await snapshot(),
      out = await prepareOriginalWorkExport();
    try {
      const data = await exportedData(out.blob);
      expect(data.booking_creation_terminal_originals).toEqual(before.meta);
      expect(data.queue).toEqual(before.rows.map((row) => ({ key: row.id, row })));
      expect(data.imports).toEqual([]);
      out.assertCurrent();
      expect(await snapshot()).toEqual(before);
    } finally {
      out.dispose();
    }
  }
);
it.each(['submit', 'cancel', 'retry'] as const)('does not dispatch %s when local admission closes', async (method) => {
  const w = await open(),
    e = await w.prepare(args());
  enabled = false;
  transport.rpc.mockClear();
  await expect(w[method](e)).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('keeps read-only inspection available when write admission closes', async () => {
  const w = await open(),
    e = await w.prepare(args());
  enabled = false;
  await w.inspect(e);
  expect(await phase()).toBe('prepared');
});
it('requires the separate local planning-copy qualification', async () => {
  vi.stubEnv('VITE_FAMILY_PLANNING_COPY_QUALIFICATION', '');
  await expect(open()).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it.each(['prepare', 'submit', 'cancel'] as const)('refuses native %s before dispatch', async (method) => {
  const w = await open(),
    e = await w.prepare(args());
  transport.native = true;
  transport.rpc.mockClear();
  await expect(open()).rejects.toThrow();
  await expect(async () => (method === 'prepare' ? w.prepare(args()) : w[method](e))).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
});
it('requires a cross-tab lock for preparation', async () => {
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect((await open()).prepare(args())).rejects.toThrow();
  expect(transport.rpc).not.toHaveBeenCalled();
  expect((await snapshot()).rows).toEqual([]);
});
it('two workspaces cannot submit one stale prepared entry twice', async () => {
  const a = await open(),
    b = await open(),
    e = await a.prepare(args()),
    res = await Promise.allSettled([a.submit(e), b.submit(e)]);
  expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(transport.rpc.mock.calls.filter((c) => c[0] === 'copy_family_trip_with_guest_identities_v3')).toHaveLength(1);
});
it.each(['scope', 'source', 'session', 'disposed', 'surface'] as const)(
  'preserves the original when %s changes during I/O',
  async (key) => {
    const w = await open(),
      e = await w.prepare(args());
    let release!: (v: any) => void, entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    transport.rpc.mockImplementation(async (name, a) => {
      if (name === 'copy_family_trip_with_guest_identities_v3') {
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

it('an atomic attempt-marker failure cannot dispatch a copy', async () => {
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
    if (name === 'copy_family_trip_with_guest_identities_v3')
      spy = vi.spyOn(offlineDb.syncMeta, 'put').mockRejectedValue(Error('Terminal journal failed'));
    return out;
  });
  await expect(w.submit(e)).rejects.toThrow('Terminal journal failed');
  spy?.mockRestore();
  expect(await phase()).toBe('attempted');
  expect((await snapshot()).rows).toEqual([e.row]);
  transport.rpc.mockImplementation(actual);
  const done = await (await open()).inspect(await entry());
  expect(checkedGuestCopyEntry(done).phase).toBe('committed');
});
it('a terminal receipt cannot be overwritten by a contradictory later outcome', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    before = await snapshot();
  terminal = 'cancelled';
  await expect(w.inspect(done)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});

it.each(['prepared', 'attempted', 'cancellation_pending'] as const)(
  'generic queue flush never replays %s planning copies',
  async (phase) => {
    mutationQueue._resetFlushing();
    const w = await open(),
      e = await w.prepare(args());
    if (phase !== 'prepared') {
      transport.rpc.mockImplementation(async (name, a) => {
        if (
          name === 'copy_family_trip_with_guest_identities_v3' ||
          (name === 'get_family_trip_guest_copy_outcome_v3' && a.p_cancel)
        )
          throw Error('Before server');
        return actual(name, a);
      });
      await expect(phase === 'attempted' ? w.submit(e) : w.cancel(e)).rejects.toThrow();
    }
    const before = await snapshot();
    transport.rpc.mockClear();
    await mutationQueue.flush();
    expect(await snapshot()).toEqual(before);
    expect(transport.rpc).not.toHaveBeenCalled();
    mutationQueue._resetFlushing();
  }
);
it('confirms a committed destination with a current header and fresh list before publication', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    destination = r.ack.destination_trip_id,
    ids = (await fixture.repo.views()).ids,
    list = { trips: [{ id: ids.register('trip', destination) }] };
  vi.spyOn(fixture.repo, 'listTrips').mockResolvedValue(list as never);
  const publish = vi.fn();
  await w.confirm(done, publish);
  expect(fixture.repo.listTrips).toHaveBeenCalledWith(false);
  expect(publish).toHaveBeenCalledExactlyOnceWith(list);
});
it('refuses to publish success if authentication changes during destination confirmation', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args()));
  vi.spyOn(fixture.repo, 'listTrips').mockImplementation(async () => {
    sid = other;
    return { trips: [{ id: (await fixture.repo.views()).ids.register('trip', r.ack.destination_trip_id) }] } as never;
  });
  const publish = vi.fn();
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
});
it.each(['proof', 'hash', 'original', 'orphan'] as const)(
  'holds a corrupted %s journal without dispatch',
  async (kind) => {
    const w = await open(),
      e = await w.prepare(args()),
      m = await offlineDb.syncMeta.get(KEY),
      a = (m!.familyBookingCreationArchive as any).guest_copies[0];
    if (kind === 'proof') a.proof = { format: 'foreign' };
    else if (kind === 'hash') a.row_sha256 = '0'.repeat(64);
    else if (kind === 'original') a.row.body.command.title = 'Forged';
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

it.each(['VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION', 'VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION'])(
  'requires exact newer-copy host flag %s',
  async (key) => {
    vi.stubEnv(key, '');
    await expect(open()).rejects.toThrow();
    expect(transport.rpc).not.toHaveBeenCalled();
  }
);

it('requires complete current destination people before publishing success and preserves the committed original when that read is incomplete', async () => {
  const w = await open(),
    done = await w.submit(await w.prepare(args())),
    destination = r.ack.destination_trip_id,
    list = { trips: [{ id: (await fixture.repo.views()).ids.register('trip', destination) }] };
  vi.spyOn(fixture.repo, 'listTrips').mockResolvedValue(list as never);
  const publish = vi.fn();
  peopleMissing = true;
  await expect(w.confirm(done, publish)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(checkedGuestCopyEntry((await w.entries())[0]).phase).toBe('committed');
  peopleMissing = false;
  await w.confirm(done, publish);
  expect(publish).toHaveBeenCalledOnce();
  expect(
    transport.rpc.mock.calls.filter(([name]) => name === 'copy_family_trip_with_guest_identities_v3')
  ).toHaveLength(1);
});
it('keeps a closed server Copy context as an observation instead of retaining an executable request', async () => {
  transport.rpc.mockResolvedValue({
    data: { ...context(), admission: { commands: false, native_controls: false } },
    error: null,
  });
  const w = await open();
  await expect(w.prepare(args())).rejects.toThrow();
  expect(await snapshot()).toEqual({ rows: [], meta: undefined });
});
