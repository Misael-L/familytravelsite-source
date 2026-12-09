import {recoveryEnglish} from '../../../tests/helpers/recoveryText';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  lifecycleTestIntent,
  lifecycleTestOutcome,
  lifecycleTestReceipt,
  lifecycleTestReview,
  lifecycleTestScope,
} from '../../../tests/helpers/bookingLifecycle';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { invalidateOfflineSession, offlineDb, type QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains, originalCommandMetadata } from '../../db/originalCommandArchive';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import {
  bookingLifecycleUrl,
  isLifecycleReview,
  sameLifecycle,
  type BookingLifecycleIntent,
} from './bookingLifecycleContract';
import { createBookingLifecycleHandler } from './bookingLifecycleHandler';
import {
  bookingLifecycleArchiveSnapshot,
  parseBookingLifecycleRow,
  retainBookingLifecycle,
} from './bookingLifecycleQueue';
import { createBookingLifecycleRecovery } from './bookingLifecycleRecovery';
import { createPlannerBookingLifecycleRecovery } from './plannerBookingLifecycleRecovery';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => auth(),
}));
let repo: FamilyFrontendRepository,
  actor: FamilySession,
  source: string,
  sid: string,
  native: number,
  disposed: boolean,
  stop: () => void;
let loseSave: boolean, loseCancel: boolean, refuseCancel: boolean, direct: boolean;
let afterReply: (name: string) => void | Promise<void>;
const adapter = api.defaults.adapter,
  rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const intents = new Map<string, BookingLifecycleIntent>(),
  statuses = new Map<string, string>(),
  acks = new Map<string, unknown>();
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const scope = () => ({ ...lifecycleTestScope(), session_id: sid });
const rows = () => offlineDb.mutationQueue.toArray();
const archive = () => bookingLifecycleArchiveSnapshot(captureWriteSession());
const dispatches = () => rpc.mock.calls.filter(([name]) => /^(save_family|review_family)_booking_lifecycle/.test(name));
const cancels = () => rpc.mock.calls.filter(([, args]) => args.p_cancel === true);
const recovery = (row: QueuedMutation, signal?: AbortSignal) =>
  createBookingLifecycleRecovery(repo, row, { source: () => source, disposed: () => disposed, auth, signal });
async function retain(p = lifecycleTestIntent()) {
  intents.set(p.command.operation_id, structuredClone(p));
  return retainBookingLifecycle(captureWriteSession(), p, native);
}
function result(p: BookingLifecycleIntent) {
  const status = statuses.get(p.command.operation_id) ?? 'unknown';
  return {
    ...(lifecycleTestOutcome(p, status, scope()) as object),
    acknowledgement: acks.get(p.command.operation_id) ?? null,
  };
}
beforeEach(async () => {
  await resetOfflineTestDatabase();
  resetAllStores();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  intents.clear();
  statuses.clear();
  acks.clear();
  source = 'https://lifecycle.fixture.invalid';
  sid = lifecycleTestScope().session_id;
  disposed = loseSave = loseCancel = refuseCancel = false;
  direct = true;
  afterReply = () => {};
  const s = lifecycleTestScope();
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: { username: 'Fixture actor', email: 'lifecycle@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({
    trip: { id: native, title: 'Lifecycle fixture' } as never,
    days: [],
    places: [],
    files: [],
    assignments: {},
    budgetItems: [{ id: 91, reservation_id: 2, name: 'Kept cost' }] as never,
  });
  rpc.mockReset().mockImplementation(async (name, args) => {
    const command = args.p_command as { operation_id: string },
      p = intents.get(command.operation_id);
    if (!p || !sameLifecycle(p.command, args.p_command)) throw new Error('Unknown or changed exact original');
    const id = p.command.operation_id;
    if (name.startsWith('get_')) {
      if (args.p_cancel === true) {
        if (refuseCancel) throw new Error('Cancellation unavailable');
        const status = statuses.get(id) ?? 'unknown';
        if (status === 'unknown' || status === 'proposed') {
          statuses.set(id, 'cancelled');
          if (status === 'proposed' && !isLifecycleReview(p)) acks.set(id, lifecycleTestReceipt(p, 'cancelled'));
          else acks.delete(id);
          if (loseCancel) {
            loseCancel = false;
            throw new Error('Cancellation reply lost');
          }
        }
      }
      await afterReply(name);
      return result(p);
    }
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0].body).toEqual(p);
    if (!direct) throw { code: '42501', message: 'Current Direct authority required' };
    if (!statuses.has(id)) {
      const status = isLifecycleReview(p) ? 'committed' : p.command.publication === 'direct' ? 'committed' : 'proposed';
      statuses.set(id, status);
      acks.set(id, lifecycleTestReceipt(p, status));
    }
    await afterReply(name);
    if (loseSave) {
      loseSave = false;
      throw new Error('Committed reply lost');
    }
    return acks.get(id);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createBookingLifecycleHandler(repo, { qualified: true, source: () => source, rpc, auth })
  );
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  stop();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});

it.each([
  () => lifecycleTestIntent(),
  () => lifecycleTestIntent('propose'),
  () => lifecycleTestReview(true),
  () => lifecycleTestReview(false),
])('persists an exact original before dispatch and archives the durable decision', async (make) => {
  const p = make(),
    row = await retain(p);
  expect(isSupportedMutationFormat(row)).toBe(false);
  const engine = await recovery(row),
    [a, b] = await Promise.all([engine.retry(), engine.retry()]);
  expect(a).toEqual(b);
  expect(dispatches()).toHaveLength(1);
  expect(await rows()).toEqual([]);
  const kept = (await archive()).entries[0];
  expect(kept.row).toEqual(row);
  expect(kept.state).toBe('committed');
  expect(kept.proof).toEqual(a);
  expect(useTripStore.getState().budgetItems).toHaveLength(1);
});
it.each([false, true])(
  'recovers lost lifecycle/review dispatch replies from retained IndexedDB after reopening: review=%s',
  async (review) => {
    const row = await retain(review ? lifecycleTestReview() : lifecycleTestIntent());
    loseSave = true;
    await expect((await recovery(row)).retry()).rejects.toThrow('reply lost');
    expect(await rows()).toEqual([row]);
    offlineDb.close();
    await offlineDb.open();
    sid = crypto.randomUUID();
    expect((await (await recovery(row)).check()).status).toBe('committed');
    expect(dispatches()).toHaveLength(1);
    expect(await rows()).toEqual([]);
    expect((await archive()).entries[0].row).toEqual(row);
  }
);
it('a successor session can inspect and cancel unknown work but cannot dispatch it', async () => {
  const row = await retain();
  sid = crypto.randomUUID();
  const engine = await recovery(row);
  expect((await engine.check()).status).toBe('unknown');
  await expect(engine.retry()).rejects.toThrow('earlier sign-in');
  expect(dispatches()).toEqual([]);
  expect((await engine.cancel()).status).toBe('cancelled');
  expect((await archive()).entries[0].state).toBe('cancelled');
});
it.each([false, true])(
  'retains an armed cancellation after a lost reply and never replays its original: review=%s',
  async (review) => {
    const row = await retain(review ? lifecycleTestReview() : lifecycleTestIntent());
    loseCancel = true;
    await expect((await recovery(row)).cancel()).rejects.toThrow('reply lost');
    expect((await archive()).entries[0].state).toBe('pending');
    sid = crypto.randomUUID();
    expect((await (await recovery(row)).retry()).status).toBe('cancelled');
    expect(dispatches()).toEqual([]);
  }
);
it('checking an armed proposal withdrawal does not disarm it or resubmit the original', async () => {
  const p = lifecycleTestIntent('propose'),
    row = await retain(p),
    engine = await recovery(row);
  expect((await engine.retry()).status).toBe('proposed');
  refuseCancel = true;
  await expect(engine.cancel()).rejects.toThrow('Cancellation unavailable');
  expect((await archive()).entries[0].state).toBe('pending');
  const cold = await recovery(row);
  expect((await cold.check()).status).toBe('proposed');
  expect((await archive()).entries[0].state).toBe('pending');
  refuseCancel = false;
  expect((await cold.retry()).status).toBe('cancelled');
  expect(dispatches()).toHaveLength(1);
  expect((await archive()).entries[0].row).toEqual(row);
});
it('recovers a reviewed proposal without resubmitting its historical proposal command', async () => {
  const p = lifecycleTestIntent('propose'),
    row = await retain(p),
    engine = await recovery(row);
  await engine.retry();
  statuses.set(row.id, 'rejected');
  acks.set(row.id, lifecycleTestReceipt(p, 'rejected'));
  expect((await engine.check()).status).toBe('rejected');
  expect(dispatches()).toHaveLength(1);
  expect((await archive()).entries[0].row).toEqual(row);
});
it('keeps terminal proof even if the subsequent planner refresh fails', async () => {
  const row = await retain(),
    engine = await recovery(row);
  await engine.retry();
  await expect(Promise.reject(new Error('Fresh planner unavailable'))).rejects.toThrow();
  expect((await archive()).entries[0].state).toBe('committed');
  expect((await engine.check()).status).toBe('committed');
  expect(dispatches()).toHaveLength(1);
});
it('never turns a missing previously durable result into a new dispatch', async () => {
  const row = await retain(),
    engine = await recovery(row);
  await engine.retry();
  statuses.delete(row.id);
  acks.delete(row.id);
  await expect(engine.retry()).rejects.toThrow('previously durable');
  expect(dispatches()).toHaveLength(1);
  expect((await archive()).entries[0].state).toBe('committed');
});
it.each(['source', 'actor', 'family', 'person', 'Trip', 'layer', 'offline', 'disposed', 'owner'] as const)(
  'refuses a changed %s before any recovery RPC',
  async (kind) => {
    const row = await retain(),
      engine = await recovery(row);
    if (kind === 'source') source = 'https://another.fixture.invalid';
    else if (kind === 'actor') actor = { ...actor, userId: crypto.randomUUID() };
    else if (kind === 'family') actor = { ...actor, familyId: crypto.randomUUID() };
    else if (kind === 'person') actor = { ...actor, personId: crypto.randomUUID() };
    else if (kind === 'Trip') useTripStore.setState({ trip: { id: native + 1 } as never });
    else if (kind === 'layer') repo.setLayer(lifecycleTestScope().trip_id, 'myDraft');
    else if (kind === 'offline') setForcedOffline(true);
    else if (kind === 'disposed') disposed = true;
    else invalidateOfflineSession();
    await expect(engine.retry()).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
    expect(await rows()).toEqual([row]);
  }
);
it.each(['source', 'session', 'row', 'abort'] as const)(
  'preserves the row if %s changes after a server commit',
  async (kind) => {
    const row = await retain(),
      abort = new AbortController(),
      engine = await recovery(row, abort.signal);
    afterReply = async (name) => {
      if (!name.startsWith('save_')) return;
      if (kind === 'source') source = 'https://another.fixture.invalid';
      else if (kind === 'session') sid = crypto.randomUUID();
      else if (kind === 'abort') abort.abort();
      else await offlineDb.mutationQueue.update(row.id, { createdAt: row.createdAt + 1 });
    };
    await expect(engine.retry()).rejects.toThrow();
    expect(await rows()).toHaveLength(1);
    if (kind !== 'row') expect((await rows())[0]).toEqual(row);
  }
);
it('preserves the original when current Direct authority refuses submission', async () => {
  const row = await retain();
  direct = false;
  await expect((await recovery(row)).retry()).rejects.toThrow('Direct authority');
  expect(await rows()).toEqual([row]);
});
it('does not dispatch while another Trip original or foreign pending cancellation exists', async () => {
  const row = await retain(),
    other = { ...row, id: crypto.randomUUID(), url: '/trips/another/family/unknown' };
  await offlineDb.mutationQueue.add(other);
  await expect((await recovery(row)).retry()).rejects.toThrow('other retained');
  expect(dispatches()).toEqual([]);
  await offlineDb.mutationQueue.delete(other.id);
  const meta = originalCommandMetadata(undefined, 'transport_route', [
    { id: other.id, row: other, row_sha256: 'a'.repeat(64), state: 'pending', proof: null },
  ]);
  await offlineDb.syncMeta.put(meta);
  await expect((await recovery(row)).retry()).rejects.toThrow('other retained');
  expect(dispatches()).toEqual([]);
});
it('serializes independent recovery objects through the shared queue lock', async () => {
  const row = await retain(),
    a = await recovery(row),
    b = await recovery(row);
  await Promise.all([a.retry(), b.retry()]);
  expect(dispatches()).toHaveLength(1);
  expect((await archive()).entries).toHaveLength(1);
});
it('rejects competing actions on one recovery object', async () => {
  const row = await retain(),
    engine = await recovery(row),
    check = engine.check();
  await expect(engine.cancel()).rejects.toThrow('Wait');
  await check;
  expect(cancels()).toEqual([]);
});
it('cold planner recovery can cancel before any complete planner read', async () => {
  const row = await retain(),
    cold = createPlannerBookingLifecycleRecovery(repo, lifecycleTestScope().trip_id, {
      source: () => source,
      current: () => !disposed,
    });
  const task = await cold.inspect();
  expect(task?.domain).toBe('booking');
  expect(task?.name).toBe('Fixture booking');
  if (!task?.creation) throw new Error('Expected original recovery controls');
  const prepared = await task.creation.prepare();
  expect(prepared.original).toEqual(row);
  expect(await prepared.cancel()).toBe('cancelled');
  expect((await archive()).entries[0].state).toBe('cancelled');
  expect(dispatches()).toEqual([]);
});
it('cold recovery identifies an unexecuted review as superseded without claiming it ran', async () => {
  const p = lifecycleTestReview(),
    row = await retain(p);
  statuses.set(row.id, 'superseded');
  const cold = createPlannerBookingLifecycleRecovery(repo, lifecycleTestScope().trip_id, {
      source: () => source,
      current: () => true,
    }),
    task = await cold.inspect();
  if (!task) throw new Error('Expected review recovery controls');
  expect(await task.check()).toBe('committed');
  expect(recoveryEnglish(task.settlementMessage?.('committed'))).toContain('This review did not run');
  expect(dispatches()).toEqual([]);
  expect((await archive()).entries[0].proof).toMatchObject({ status: 'superseded', acknowledgement: null });
});
it('the candidate handler refuses normal startup before authentication or RPC', async () => {
  const handler = createBookingLifecycleHandler(repo, { source: () => source, rpc, auth: vi.fn(auth) }),
    p = lifecycleTestIntent();
  await expect(
    handler({
      method: 'POST',
      pathname: bookingLifecycleUrl(p.command.scope.trip_id) + '/commands',
      query: new URLSearchParams(),
      body: p,
    })
  ).rejects.toThrow('not admitted');
  expect(rpc).not.toHaveBeenCalled();
});
it.each(['header', 'query', 'patch-header', 'kind-route', 'source'] as const)(
  'rejects malformed guarded API %s requests without RPC',
  async (kind) => {
    const p = lifecycleTestIntent();
    intents.set(p.command.operation_id, p);
    const handler = createBookingLifecycleHandler(repo, { qualified: true, source: () => source, rpc, auth });
    await expect(
      handler({
        method: 'POST',
        pathname: bookingLifecycleUrl(p.command.scope.trip_id) + (kind === 'kind-route' ? '/reviews' : '/commands'),
        query: new URLSearchParams(kind === 'query' ? 'silent=1' : ''),
        body: kind === 'source' ? { ...p, source_url: 'https://wrong.fixture.invalid' } : p,
        headers:
          kind === 'header'
            ? {}
            : {
                'x-idempotency-key': p.command.operation_id,
                ...(kind === 'patch-header' ? { 'x-base-updated-at': 'x' } : {}),
              },
      })
    ).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  }
);
it('reserves an operation ID across lifecycle and review originals', async () => {
  const p = lifecycleTestIntent(),
    row = await retain(p),
    review = lifecycleTestReview();
  review.command.operation_id = p.command.operation_id;
  await expect(retainBookingLifecycle(captureWriteSession(), review, native)).rejects.toThrow();
  expect(await rows()).toEqual([row]);
});
it('refuses unknown queue fields rather than normalizing away the retained row', async () => {
  const row = await retain();
  expect(() => parseBookingLifecycleRow({ ...row, retryAfter: 0 })).toThrow();
  expect(await rows()).toEqual([row]);
});
it('refuses a queue row changed during the outcome request before a dispatch is sent', async () => {
  const row = await retain();
  let altered = false;
  afterReply = async (name) => {
    if (!altered && name.startsWith('get_')) {
      altered = true;
      await offlineDb.mutationQueue.update(row.id, { createdAt: row.createdAt + 1 });
    }
  };
  await expect((await recovery(row)).retry()).rejects.toThrow();
  expect(dispatches()).toEqual([]);
  expect(await rows()).toHaveLength(1);
});
it('keeps the submitted proposal receipt while a withdrawal is armed', async () => {
  const row = await retain(lifecycleTestIntent('propose')),
    engine = await recovery(row);
  await engine.retry();
  const prior = (await archive()).entries[0].proof;
  refuseCancel = true;
  await expect(engine.cancel()).rejects.toThrow();
  expect((await archive()).entries[0].proof).toEqual({
    format: 'family.booking-lifecycle-cancellation.v1',
    previous_outcome: prior,
  });
});
it('accepts an approved proposal between its submission receipt and outcome without resubmitting', async () => {
  const p = lifecycleTestIntent('propose'),
    row = await retain(p);
  let written = false;
  afterReply = (name) => {
    if (name.startsWith('save_')) written = true;
    else if (written && name.startsWith('get_')) {
      statuses.set(row.id, 'committed');
      acks.set(row.id, lifecycleTestReceipt(p, 'committed'));
    }
  };
  expect((await (await recovery(row)).retry()).status).toBe('committed');
  expect(dispatches()).toHaveLength(1);
  expect((await archive()).entries[0].row).toEqual(row);
});
it('refuses a replacement proposal identity while a withdrawal is armed', async () => {
  const p = lifecycleTestIntent('propose'),
    row = await retain(p),
    engine = await recovery(row);
  await engine.retry();
  refuseCancel = true;
  await expect(engine.cancel()).rejects.toThrow();
  const prior = structuredClone((await archive()).entries[0]);
  acks.set(row.id, { ...(lifecycleTestReceipt(p, 'proposed') as object), proposal_id: crypto.randomUUID() });
  await expect((await recovery(row)).check()).rejects.toThrow();
  expect((await archive()).entries[0]).toEqual(prior);
});
it('requires cross-tab coordination and preserves work when Web Locks are unavailable', async () => {
  const row = await retain();
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  await expect((await recovery(row)).retry()).rejects.toThrow('cross-tab queue lock');
  expect(rpc).not.toHaveBeenCalled();
  expect(await rows()).toEqual([row]);
});
it('refuses a corrupted archived row hash before any recovery request', async () => {
  const row = await retain(),
    engine = await recovery(row);
  await engine.retry();
  const meta = await offlineDb.syncMeta.get(-4),
    domains = originalCommandDomains(meta);
  if (!domains) throw new Error('Expected lifecycle journal');
  const entries = domains.booking_lifecycle;
  entries[0].row_sha256 = 'f'.repeat(64);
  await offlineDb.syncMeta.put(originalCommandMetadata(meta, 'booking_lifecycle', entries));
  rpc.mockClear();
  await expect((await recovery(row)).check()).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it('cold recovery keeps a proposal withdrawal unresolved until it is actually cancelled', async () => {
  const row = await retain(lifecycleTestIntent('propose')),
    engine = await recovery(row);
  await engine.retry();
  refuseCancel = true;
  await expect(engine.cancel()).rejects.toThrow();
  const cold = createPlannerBookingLifecycleRecovery(repo, lifecycleTestScope().trip_id, {
      source: () => source,
      current: () => true,
    }),
    task = await cold.inspect();
  if (!task) throw new Error('Expected withdrawal recovery controls');
  expect(task.intent).toBe('cancel-command');
  expect(await task.check()).toBe('unknown');
  expect((await archive()).entries[0].state).toBe('pending');
  refuseCancel = false;
  expect(await task.retry()).toBe('cancelled');
  expect(dispatches()).toHaveLength(1);
});

it('the explicit candidate composes cold lifecycle recovery ahead of older command interpreters', async () => {
  const row = await retain();
  const combined = createPlannerCommandRecovery(repo, lifecycleTestScope().trip_id, {
    source: () => source,
    current: () => true,
    bookingLifecycle: true,
  });
  const task = await combined.inspect();
  if (!task?.creation) throw new Error('Expected candidate original controls');
  const prepared = await task.creation.prepare();
  expect(prepared.original).toEqual(row);
  expect(await prepared.cancel()).toBe('cancelled');
  expect(dispatches()).toEqual([]);
});
