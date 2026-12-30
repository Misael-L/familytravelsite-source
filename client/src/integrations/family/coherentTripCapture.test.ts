import * as expenseAuthRpc from '@family/backend/supabase/stayRpc';
import axios from 'axios';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildUser } from '../../../tests/helpers/factories';
import { coherentTripData } from '../../../tests/helpers/familyCompleteTripV4';
import { exactTripData } from '../../../tests/helpers/familyCompleteTripV5';
import { peopleTripCapture } from '../../../tests/helpers/familyCompleteTripV6';
import { nativeStayFixture } from '../../../tests/helpers/familyNativeStays';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { invalidateOfflineSession, offlineDb, reopenAnonymous, reopenForUser } from '../../db/offlineDb';
import { accommodationRepo } from '../../repo/accommodationRepo';
import { installPlannerReadPort } from '../../repo/plannerReadPort';
import { tripMembersRepo } from '../../repo/tripMembersRepo';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { clearSignedOut } from '../../utils/signedOut';
import { coherentStayQualificationEnabled } from './coherentStayQualification';
import { createCoherentTripCapture } from './coherentTripCapture';
import { readExactTripAncillary } from './completeTripCompanions';
import {
  openCoherentTripRead,
  openCompleteTripRead,
  openExactExpenseTripRead,
  openTripPeopleSavedRead,
} from './completeTripRead';
import { parseCompleteTripV4 } from './completeTripV4';
import { createFamilyExpenseDisplayReader, createFamilyExpenseReader } from './expenseRead';
import * as expenseSb from './legacy/data/supabase/client';
import { withOfflineTripReads } from './offlineTripReadPort';
import { createOfflineTripSession, currentOfflineTripSession } from './offlineTripSession';
import { plannerCacheDb, retirePlannerCacheOwners } from './plannerCache';
import { withdrawCompleteTripGeneration } from './plannerCompleteStorage';
import { FamilyFrontendRepository, familyAuthStore, type FamilySession } from './repository';
import { createFamilyAxiosAdapter, createFamilyFetch, type FamilyRequest } from './transport';
import { createTripPeopleSnapshotReader } from './tripPeopleRead';
function required<T>(v: T | null | undefined): T {
  if (v == null) throw new Error('Missing test observation');
  return v;
}
const env = vi.hoisted(() => ({ source: 'http://127.0.0.1:56471' }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => env.source }));
let data: ReturnType<typeof coherentTripData>,
  repo: FamilyFrontendRepository,
  user: FamilySession,
  sid: string,
  selected: number;
const read = vi.fn(),
  auth = async () => ({ user_id: user.userId, session_id: sid });
const create = () => createCoherentTripCapture(repo, { read, auth });
const load = async () => {
  const { core: _core, ...ancillary } = data;
  return structuredClone(ancillary);
};
const beforeFamily = familyAuthStore.getState();
beforeEach(async () => {
  resetAllStores();
  _resetNetworkMode();
  clearSignedOut();
  setAuthed(true);
  env.source = 'http://127.0.0.1:56471';
  vi.stubEnv('VITE_FAMILY_STAY_READ_QUALIFICATION', 'local-v4');
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  data = coherentTripData();
  sid = crypto.randomUUID();
  const p = data.core;
  user = {
    userId: p.user_id,
    personId: p.person_id,
    familyId: p.family_id,
    user: {
      username: 'Synthetic',
      email: 'fixture@invalid.test',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => user,
    undefined,
    () => ({ userId: user.userId, personId: user.personId, familyId: user.familyId, source: env.source })
  );
  await repo.session();
  const ids = (await repo.views()).ids;
  const person = ids.register('person', p.person_id);
  selected = ids.register('trip', p.trip_id);
  await reopenForUser(person);
  await resetOfflineTestDatabase();
  await Promise.all(plannerCacheDb.tables.map((t) => t.clear()));
  useTripStore.setState({ trip: { id: selected } as never });
  useAuthStore.setState({
    user: buildUser({ id: person }),
    isAuthenticated: true,
    isLoading: false,
    authCheckFailed: false,
    loggingOut: false,
  });
  familyAuthStore.setState({
    isAuthenticated: true,
    isLoading: false,
    authUserId: p.user_id,
    familyId: p.family_id,
    personId: p.person_id,
    authGate: 'ok',
    authCheckFailed: false,
  });
  read.mockReset().mockImplementation(async () => structuredClone(data.core));
});
afterEach(async () => {
  currentOfflineTripSession()?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  setAuthed(false);
  familyAuthStore.setState(beforeFamily, true);
  await resetOfflineTestDatabase();
  await reopenAnonymous();
});
function cold() {
  setAuthed(false);
  familyAuthStore.setState({ authGate: null, authCheckFailed: true });
  useAuthStore.setState({ authCheckFailed: true });
  setForcedOffline(true);
}
it('persists exactly one immutable complete v4 and does not publish native/store/partial rows', async () => {
  const before = useTripStore.getState();
  const c = await create()(selected, load);
  expect(read).toHaveBeenCalledExactlyOnceWith(data.core.trip_id, undefined);
  expect(useTripStore.getState()).toBe(before);
  expect(await plannerCacheDb.snapshots.count()).toBe(0);
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(1);
  expect(await plannerCacheDb.completeHeads.count()).toBe(1);
  expect(await offlineDb.accommodations.count()).toBe(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(c.envelope.data.core).toEqual(data.core);
});
it('cold reopens the actual persisted head without network or cached authorization, and old readers refuse it', async () => {
  const c = await create()(selected, load);
  await plannerCacheDb.close();
  await plannerCacheDb.open();
  cold();
  const lease = await openCoherentTripRead(data.core.trip_id);
  expect(lease.envelope).toEqual(c.envelope);
  let calls = 0;
  await lease.publish(() => calls++);
  expect(calls).toBe(1);
  expect(familyAuthStore.getState().authGate).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
  await expect(openCompleteTripRead(data.core.trip_id)).rejects.toThrow();
  lease.close();
});
it('a capture loader cannot mutate or replace the retained canonical core', async () => {
  const c = await create()(selected, async (core) => {
    core.stays[0].stay.notes = 'Loader mutation';
    return load();
  });
  expect(c.envelope.data.core).toEqual(data.core);
  await expect(create()(selected, async () => ({ ...(await load()), core: data.core }))).rejects.toThrow(
    'cannot replace'
  );
});
it.each(['source', 'family', 'person', 'trip', 'session', 'layer', 'logout', 'abort', 'invalidation'] as const)(
  'refuses a %s change during ancillary capture and leaves no partial head',
  async (kind) => {
    const abort = new AbortController();
    await expect(
      create()(
        selected,
        async () => {
          if (kind === 'source') env.source += '/changed';
          if (kind === 'family') user.familyId = crypto.randomUUID();
          if (kind === 'person') user.personId = crypto.randomUUID();
          if (kind === 'trip') useTripStore.setState({ trip: { id: selected + 1 } as never });
          if (kind === 'session') sid = crypto.randomUUID();
          if (kind === 'layer') repo.setLayer(data.core.trip_id, 'myDraft');
          if (kind === 'logout') {
            setAuthed(false);
            invalidateOfflineSession();
          }
          if (kind === 'abort') abort.abort();
          if (kind === 'invalidation') repo.invalidate(data.core.trip_id);
          return load();
        },
        abort.signal
      )
    ).rejects.toBeDefined();
    expect(await plannerCacheDb.completeHeads.count()).toBe(0);
  }
);
it('never calls the read on an ordinary/hosted build or offline', async () => {
  vi.stubEnv('VITE_FAMILY_STAY_READ_QUALIFICATION', '');
  expect(coherentStayQualificationEnabled()).toBe(false);
  await expect(create()(selected, load)).rejects.toThrow();
  vi.stubEnv('VITE_FAMILY_STAY_READ_QUALIFICATION', 'local-v4');
  setForcedOffline(true);
  await expect(create()(selected, load)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});
it('does not replace a complete old head after a missing API or invalid ancillary reply', async () => {
  const first = await create()(selected, load);
  read.mockRejectedValueOnce({ status: 503, code: 'PGRST202' });
  await expect(create()(selected, load)).rejects.toBeDefined();
  await expect(
    create()(selected, async () => ({ ...(await load()), packing_categories_v2: {} }) as never)
  ).rejects.toThrow();
  const row = await plannerCacheDb.completeSnapshots.get(first.envelope.generation);
  expect(row?.value).toEqual(first.envelope);
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(1);
});
it('a fresh successful capture atomically replaces the head and removes only its previous generation', async () => {
  const first = await create()(selected, load),
    next = await create()(selected, load);
  expect(next.envelope.generation).not.toBe(first.envelope.generation);
  expect(await plannerCacheDb.completeSnapshots.get(first.envelope.generation)).toBeUndefined();
  expect((await plannerCacheDb.completeHeads.toArray())[0].generation).toBe(next.envelope.generation);
});
it('a late competing capture cannot overwrite a newer complete head', async () => {
  let release!: () => void, entered!: () => void;
  const waiting = new Promise<void>((r) => (entered = r)),
    go = new Promise<void>((r) => (release = r));
  const old = create()(selected, async () => {
    entered();
    await go;
    return load();
  });
  await waiting;
  const current = await create()(selected, load);
  release();
  await expect(old).rejects.toThrow('generation advanced');
  expect((await plannerCacheDb.completeHeads.toArray())[0].generation).toBe(current.envelope.generation);
});
it('known online denial evicts its original saved generation', async () => {
  await create()(selected, load);
  read.mockRejectedValueOnce({ status: 403, code: '42501' });
  await expect(create()(selected, load)).rejects.toBeDefined();
  expect(await plannerCacheDb.completeHeads.count()).toBe(0);
});
it.each(['body', 'head', 'owner', 'queue', 'family', 'source', 'expired', 'online', 'logout'] as const)(
  'retires a cold reader after %s change before publication',
  async (kind) => {
    const c = await create()(selected, load);
    cold();
    const lease = await openCoherentTripRead(data.core.trip_id);
    if (kind === 'body') {
      const row = await plannerCacheDb.completeSnapshots.get(c.envelope.generation);
      required(row).value.capturedAt--;
      await plannerCacheDb.completeSnapshots.put(required(row));
    }
    if (kind === 'head') {
      const head = (await plannerCacheDb.completeHeads.toArray())[0];
      await plannerCacheDb.completeHeads.put({ ...head, generation: crypto.randomUUID() });
    }
    if (kind === 'owner')
      await retirePlannerCacheOwners(
        Promise.resolve([{ key: c.envelope.ownership.ownerKey, generation: c.envelope.ownership.ownerGeneration }])
      );
    if (kind === 'queue')
      await offlineDb.mutationQueue.put({
        id: crypto.randomUUID(),
        tripId: selected,
        method: 'POST',
        url: `/trips/${data.core.trip_id}/family/stays/commands`,
        body: {},
        createdAt: Date.now(),
        status: 'pending',
        retryCount: 0,
      } as never);
    if (kind === 'family') familyAuthStore.setState({ familyId: crypto.randomUUID() });
    if (kind === 'source') env.source += '/changed';
    if (kind === 'expired') vi.spyOn(Date, 'now').mockReturnValue(c.envelope.expiresAt + 1);
    if (kind === 'online') setForcedOffline(false);
    if (kind === 'logout') invalidateOfflineSession();
    let publications = 0;
    await expect(lease.publish(() => publications++)).rejects.toBeDefined();
    expect(publications).toBe(0);
    lease.close();
  }
);
it('corrupt persisted manifest fails cold parsing rather than falling back to a partial planner row', async () => {
  const c = await create()(selected, load),
    row = await plannerCacheDb.completeSnapshots.get(c.envelope.generation);
  required(row).value.digest = '0'.repeat(64);
  await plannerCacheDb.completeSnapshots.put(required(row));
  cold();
  await expect(openCoherentTripRead(data.core.trip_id)).rejects.toThrow('digest');
});
it('parser checks a roundtripped database value against its original persisted owner', async () => {
  const c = await create()(selected, load),
    e = c.envelope;
  expect(
    await parseCompleteTripV4(JSON.stringify(e), {
      source: e.source,
      scope: e.scope,
      ownership: e.ownership,
      now: e.verifiedAt,
    })
  ).toEqual(e);
});

it('withdraws its own head when an Auth-session change is observed immediately after its cache commit', async () => {
  const put: typeof plannerCacheDb.completeHeads.put = plannerCacheDb.completeHeads.put.bind(
    plannerCacheDb.completeHeads
  );
  vi.spyOn(plannerCacheDb.completeHeads, 'put').mockImplementationOnce((...args) =>
    put(...args).then((result) => {
      sid = crypto.randomUUID();
      return result;
    })
  );
  await expect(create()(selected, load)).rejects.toBeDefined();
  expect(await plannerCacheDb.completeHeads.count()).toBe(0);
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(0);
});

it('exact-generation withdrawal never deletes a newer complete head', async () => {
  const old = await create()(selected, load),
    current = await create()(selected, load);
  await withdrawCompleteTripGeneration(plannerCacheDb, old.envelope);
  expect((await plannerCacheDb.completeHeads.toArray())[0].generation).toBe(current.envelope.generation);
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(1);
});

it('an accepted live observation can fence retained intent offline, while its capture fence still refuses', async () => {
  const observed = await create()(data.core.trip_id, load);
  setForcedOffline(true);
  await expect(observed.fence()).rejects.toThrow();
  await expect(observed.originalIntentFence()).resolves.toBeUndefined();
  sid = crypto.randomUUID();
  await expect(observed.originalIntentFence()).rejects.toThrow();
});

it.each([null, { id: 999 }])('original intent follows only the captured Trip publication from %s', async (opening) => {
  useTripStore.setState({ trip: opening as never });
  const observed = await create()(data.core.trip_id, load);
  await expect(observed.originalIntentFence()).rejects.toThrow();
  useTripStore.setState({ trip: { id: selected } as never });
  await expect(observed.originalIntentFence()).resolves.toBeUndefined();
  await expect(observed.fence()).rejects.toThrow();
  useTripStore.setState({ trip: { id: selected + 1 } as never });
  await expect(observed.originalIntentFence()).rejects.toThrow();
  useTripStore.setState({ trip: null });
  await expect(observed.originalIntentFence()).rejects.toThrow();
});

it('captures the separately tagged native core then cold reopens explicit ownership without a second reader', async () => {
  const native = nativeStayFixture();
  data = coherentTripData(native.core);
  const nativeRead = vi.fn(async () => structuredClone(native));
  const c = await createCoherentTripCapture(repo, { nativeRead, auth })(selected, load);
  expect(nativeRead).toHaveBeenCalledExactlyOnceWith(native.core.trip_id, undefined);
  expect(read).not.toHaveBeenCalled();
  expect(c.envelope.data.native_stay_format).toBe(native.format);
  expect(c.envelope.data.core).toEqual(native.core);
  await plannerCacheDb.close();
  await plannerCacheDb.open();
  cold();
  const lease = await openCoherentTripRead(native.core.trip_id);
  expect(lease.envelope.data).toEqual(c.envelope.data);
  lease.close();
});
it('refuses an ancillary loader that forges native core provenance', async () => {
  await expect(
    create()(selected, async () => ({ ...(await load()), native_stay_format: 'family.native-stay-view.v1' }))
  ).rejects.toThrow('cannot replace');
  expect(await plannerCacheDb.completeHeads.count()).toBe(0);
});
it('refuses simultaneous old and native core readers', () => {
  expect(() => createCoherentTripCapture(repo, { read, nativeRead: async () => nativeStayFixture(), auth })).toThrow(
    'exactly one'
  );
});

async function savedNativeStays(empty = false) {
  const native = nativeStayFixture();
  native.core.stays[0].stay.notes = 'Private saved lodging note';
  native.core.bookings[0].record.notes = 'Private saved booking note';
  native.core.bookings[0].record.confirmation_code = 'PRIVATE-LOCAL-REFERENCE';
  const booking = native.core.stays[0].booking;
  if (!booking) throw Error('Fixture needs a linked booking');
  booking.record = structuredClone(native.core.bookings[0].record);
  if (empty) {
    native.core.stays = [];
    native.core.bookings = [];
    native.core.planner.state.visits = [];
  }
  data = coherentTripData(native.core);
  await createCoherentTripCapture(repo, { nativeRead: async () => structuredClone(native), auth })(selected, load);
  await plannerCacheDb.close();
  await plannerCacheDb.open();
  cold();
  const saved = await createOfflineTripSession(native.core.trip_id, () => {});
  await saved.load(native.core.trip_id);
  return { saved, native };
}
const savedRequest = (suffix: string, method = 'GET', query = new URLSearchParams()): FamilyRequest => ({
  method,
  pathname: `/trips/${data.core.trip_id}/${suffix}`,
  query,
  body: undefined,
});
it('serves actual saved v4 lodgings through the handler, fetch/Axios and native port from one saved generation', async () => {
  const { saved, native } = await savedNativeStays();
  const paired = required(saved.currentStays(selected));
  expect(paired.accommodations).toHaveLength(native.core.stays.length);
  const api = axios.create({ adapter: createFamilyAxiosAdapter(saved.handle) }),
    network = vi.fn();
  const response = await api.get(`/trips/${selected}/accommodations`);
  expect(response.data.accommodations).toEqual(paired.accommodations);
  expect(response.data.accommodations[0].notes).toBe('Private saved lodging note');
  const fetcher = createFamilyFetch(saved.handle, network, 'https://saved.fixture.invalid');
  expect(await (await fetcher(`/api/trips/${selected}/reservations`)).json()).toEqual({
    reservations: paired.reservations,
  });
  const live = vi.fn(async () => {
    throw Error('No online fallback');
  });
  const release = installPlannerReadPort(
    withOfflineTripReads({
      places: async () => ({ places: [] }),
      days: async () => ({ days: [] }),
      stays: live,
    })
  );
  try {
    expect((await accommodationRepo.list(selected)).accommodations).toEqual(response.data.accommodations);
  } finally {
    release();
  }
  expect(live).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('returns an empty lodging list only for a verified complete v4 core with no stays', async () => {
  const { saved } = await savedNativeStays(true);
  await expect(saved.handle(savedRequest('accommodations'))).resolves.toEqual({ accommodations: [] });
});
it.each(['accommodations', 'reservations'])(
  'refuses filtered saved %s instead of pretending a subset is the whole paired view',
  async (suffix) => {
    const { saved } = await savedNativeStays();
    await expect(saved.handle(savedRequest(suffix, 'GET', new URLSearchParams('limit=1')))).rejects.toMatchObject({
      status: 400,
      code: 'coherent_full_read',
    });
  }
);
it.each(['constructor', 'toString', '__proto__'])('refuses inherited route key %s', async (suffix) => {
  const { saved } = await savedNativeStays();
  await expect(saved.handle(savedRequest(suffix))).rejects.toMatchObject({
    status: 503,
    code: 'saved_resource_unavailable',
  });
});
it.each(['POST', 'PUT', 'DELETE'])('refuses saved lodging %s without mutation or queued fallback', async (method) => {
  const { saved } = await savedNativeStays();
  const before = JSON.stringify(saved.currentStays(selected));
  await expect(saved.handle(savedRequest('accommodations', method))).rejects.toMatchObject({
    status: 503,
    code: 'saved_trip_read_only',
  });
  expect(JSON.stringify(saved.currentStays(selected))).toBe(before);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('does not substitute another Trip or keep serving a lodging after the saved lease ends', async () => {
  const { saved } = await savedNativeStays();
  await expect(
    saved.handle({
      ...savedRequest('accommodations'),
      pathname: `/trips/${crypto.randomUUID()}/accommodations`,
    })
  ).rejects.toThrow();
  saved.dispose();
  await expect(saved.handle(savedRequest('accommodations'))).rejects.toThrow();
});

it.each(['source', 'family', 'person', 'logout', 'online', 'queue', 'head', 'expiry', 'trip'])(
  'refuses the saved lodging endpoint after %s retirement rather than serving an old private pair',
  async (kind) => {
    const { saved } = await savedNativeStays();
    if (kind === 'source') env.source += '/other';
    if (kind === 'family') familyAuthStore.setState({ familyId: crypto.randomUUID() });
    if (kind === 'person') familyAuthStore.setState({ personId: crypto.randomUUID() });
    if (kind === 'logout') {
      invalidateOfflineSession();
      familyAuthStore.setState({ isAuthenticated: false });
    }
    if (kind === 'online') setForcedOffline(false);
    if (kind === 'queue')
      await offlineDb.mutationQueue.put({
        id: crypto.randomUUID(),
        tripId: selected,
        url: '/trips/' + data.core.trip_id + '/places',
        method: 'POST',
        body: {},
        createdAt: Date.now(),
        attempts: 0,
        status: 'pending',
      } as never);
    if (kind === 'head') {
      const head = required((await plannerCacheDb.completeHeads.toArray())[0]);
      await plannerCacheDb.completeHeads.put({ ...head, generation: crypto.randomUUID() });
    }
    if (kind === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86400000);
    if (kind === 'trip') useTripStore.setState({ trip: { id: selected + 1 } as never });
    const api = axios.create({ adapter: createFamilyAxiosAdapter(saved.handle) });
    await expect(api.get(`/trips/${selected}/accommodations`)).rejects.toBeDefined();
  }
);

function exactSetup() {
  env.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  const d = exactTripData();
  d.expenses = { ...d.expenses, scope: { ...d.expenses.scope, session_id: sid } };
  const rpc = vi.fn(async () => structuredClone(d.expenses));
  const financial = createFamilyExpenseReader(repo, { auth, rpc });
  const capture = createCoherentTripCapture(repo, { read, auth, expenseRead: financial });
  const loader = async () => {
    const { core: _c, expenses: _e, ...other } = d;
    return structuredClone(other);
  };
  return { d, rpc, financial, capture, loader };
}
it('captures actual exact expense reader into one v5 head and cold-reopens its projection without network', async () => {
  const x = exactSetup(),
    c = await x.capture(selected, x.loader);
  expect(c.envelope.format).toBe('family.offline-trip.v5');
  expect(c.envelope.data.companions).not.toHaveProperty('expenses');
  await plannerCacheDb.close();
  await plannerCacheDb.open();
  cold();
  const lease = await openExactExpenseTripRead(data.core.trip_id);
  expect(lease.envelope).toEqual(c.envelope);
  lease.close();
  await expect(openCoherentTripRead(data.core.trip_id)).rejects.toThrow();
  const offline = await createOfflineTripSession(data.core.trip_id, () => {});
  await offline.load(selected);
  expect(useTripStore.getState().budgetItems[0].total_price).toBe(-0.03);
  expect(useTripStore.getState().budgetItems[0].members?.map((m) => m.paid)).toEqual([0, 0]);
  expect(x.rpc).toHaveBeenCalledTimes(1);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  offline.dispose();
});
it.each(['session', 'source', 'family', 'person', 'trip', 'layer', 'invalidate', 'logout', 'abort'] as const)(
  'refuses expense read on %s drift, including a failed reply; no cache fallback',
  async (kind) => {
    const x = exactSetup(),
      controller = new AbortController();
    x.rpc.mockImplementationOnce(async () => {
      if (kind === 'session') sid = crypto.randomUUID();
      if (kind === 'source') env.source = 'http://127.0.0.1:57171';
      if (kind === 'family') user.familyId = crypto.randomUUID();
      if (kind === 'person') user.personId = crypto.randomUUID();
      if (kind === 'trip') useTripStore.setState({ trip: { id: selected + 1 } as never });
      if (kind === 'layer') repo.setLayer(data.core.trip_id, 'myDraft');
      if (kind === 'invalidate') repo.invalidate(data.core.trip_id);
      if (kind === 'logout') invalidateOfflineSession();
      if (kind === 'abort') controller.abort();
      throw new Error('Late server error');
    });
    await expect(x.financial(selected, controller.signal)).rejects.toThrow();
    expect(await plannerCacheDb.completeHeads.count()).toBe(0);
  }
);
it('coalesces only current-owner expense flights and re-reads after a failed request', async () => {
  const x = exactSetup();
  let release!: () => void;
  const go = new Promise<void>((r) => (release = r));
  x.rpc.mockImplementationOnce(async () => {
    await go;
    return structuredClone(x.d.expenses);
  });
  const first = x.financial(selected),
    second = x.financial(selected);
  await vi.waitFor(() => expect(x.rpc).toHaveBeenCalledTimes(1));
  release();
  expect((await first).snapshot).toEqual((await second).snapshot);
  x.rpc.mockRejectedValueOnce(new Error('Unavailable'));
  await expect(x.financial(selected)).rejects.toThrow('Unavailable');
  expect((await x.financial(selected)).snapshot).toEqual(x.d.expenses);
  expect(x.rpc).toHaveBeenCalledTimes(3);
});
it('refuses mixed core revisions and preserves the previous complete v5 generation', async () => {
  const x = exactSetup(),
    old = await x.capture(selected, x.loader);
  x.d.expenses = { ...x.d.expenses, trip_revision: x.d.core.trip_revision + 1 };
  await expect(x.capture(selected, x.loader)).rejects.toThrow('Mixed expense/core');
  expect((await plannerCacheDb.completeHeads.toArray())[0].generation).toBe(old.envelope.generation);
});
it('does not admit exact expense reads in hosted/default builds, or reopen v5 through an old selector', async () => {
  const x = exactSetup();
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', '');
  await expect(x.financial(selected)).rejects.toThrow();
  expect(x.rpc).not.toHaveBeenCalled();
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  env.source = 'https://hosted.invalid';
  await expect(x.financial(selected)).rejects.toThrow();
  expect(x.rpc).not.toHaveBeenCalled();
});

it('actual repository expenseList uses the snapshot RPC exclusively and preserves exact read metadata', async () => {
  const x = exactSetup(),
    clientRpc = vi.fn(async () => ({ data: structuredClone(x.d.expenses), error: null }));
  vi.spyOn(expenseAuthRpc, 'stayAuthIdentity').mockImplementation(auth);
  vi.spyOn(expenseSb, 'getSupabaseBrowserClient').mockReturnValue({ rpc: clientRpc } as never);
  const legacy = vi
    .spyOn(repo.readers.expenses, 'listTripExpenses')
    .mockRejectedValue(new Error('Legacy must not run'));
  vi.spyOn(repo.readers, 'listTripTravelers').mockResolvedValue([]);
  const result = await repo.expenseList(selected);
  expect(clientRpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_snapshot_v1', {
    p_trip_id: data.core.trip_id,
  });
  expect(legacy).not.toHaveBeenCalled();
  expect(result.items[0].total_price).toBe(-0.03);
  expect(result).toHaveProperty('familyExpenseSnapshot', x.d.expenses);
  clientRpc.mockResolvedValueOnce({ data: null, error: null } as never);
  await expect(repo.expenseList(selected)).rejects.toThrow();
  expect(legacy).not.toHaveBeenCalled();
});
it('exact companion capture never queries financial tables or emits fake financial arrays', async () => {
  const from = vi.fn((table: string) => {
    if (table.startsWith('trip_expense')) throw new Error('Legacy financial query');
    const query: {
      select: () => unknown;
      eq: () => unknown;
      order: () => unknown;
      is: () => unknown;
      not: () => unknown;
      range: () => Promise<unknown>;
    } = {
      select: () => query,
      eq: () => query,
      order: () => query,
      is: () => query,
      not: () => query,
      range: async () => ({ data: [], error: null, count: 0 }),
    };
    return query;
  });
  vi.spyOn(expenseSb, 'getSupabaseBrowserClient').mockReturnValue({ from } as never);
  const result = await readExactTripAncillary(data.core.trip_id, data.core.family_id, async () => {});
  expect(from.mock.calls.map((c) => c[0]).sort()).toEqual([
    'family_place_categories',
    'trip_file_links',
    'trip_files',
    'trip_travelers',
  ]);
  expect(result).not.toHaveProperty('expenses');
  expect(result).not.toHaveProperty('shares');
  expect(result).not.toHaveProperty('payers');
});
it('v5 cold publication refuses original queue work and an expired immutable head', async () => {
  const x = exactSetup();
  await x.capture(selected, x.loader);
  cold();
  const lease = await openExactExpenseTripRead(data.core.trip_id);
  await offlineDb.mutationQueue.add({
    id: 'expense-original',
    trip_id: selected,
    entity: 'budgetItem',
    type: 'update',
    payload: { id: 7 },
  } as never);
  await expect(lease.publish(() => {})).rejects.toThrow();
  lease.close();
  await offlineDb.mutationQueue.clear();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 900001);
  await expect(openExactExpenseTripRead(data.core.trip_id)).rejects.toThrow();
});

it('preflights actual expense display before replacing a previously usable saved generation', async () => {
  const x = exactSetup(),
    old = await x.capture(selected, x.loader);
  const d = exactTripData(true);
  d.expenses = { ...d.expenses, scope: { ...d.expenses.scope, session_id: sid } };
  const financial = createFamilyExpenseDisplayReader(repo, { auth, rpc: async () => d.expenses });
  const capture = createCoherentTripCapture(repo, { read, auth, expenseRead: financial });
  await expect(capture(selected, x.loader)).rejects.toThrow('exact-money display');
  expect((await plannerCacheDb.completeHeads.toArray())[0].generation).toBe(old.envelope.generation);
  expect((await plannerCacheDb.completeSnapshots.get(old.envelope.generation))?.value).toEqual(old.envelope);
});

function peopleSetup() {
  env.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_SAVED_QUALIFICATION', 'local-v6');
  const d = peopleTripCapture().data;
  d.people.scope.session_id = sid;
  d.expenses = { ...d.expenses, scope: { ...d.expenses.scope, session_id: sid } };
  const rpc = vi.fn(async () => structuredClone(d.people));
  const financial = createFamilyExpenseReader(repo, { auth, rpc: async () => structuredClone(d.expenses) });
  const peopleRead = createTripPeopleSnapshotReader(repo, { auth, rpc });
  const capture = createCoherentTripCapture(repo, { read, auth, expenseRead: financial, peopleRead });
  const loader = async () => {
    const { core: _c, expenses: _e, people: _p, ...ancillary } = d;
    // The old independent roster could be incomplete. It must never replace the complete people read.
    return { ...ancillary, companions: { ...ancillary.companions, members: [] } };
  };
  return { d, rpc, capture, loader };
}
it('publishes V6 as one immutable head, reopens it from IndexedDB and excludes inactive guests without losing historical roster or owner', async () => {
  const x = peopleSetup(),
    before = useTripStore.getState(),
    c = await x.capture(selected, x.loader);
  expect(c.envelope.format).toBe('family.offline-trip.v6');
  expect(useTripStore.getState()).toBe(before);
  expect(await plannerCacheDb.completeHeads.count()).toBe(1);
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(1);
  expect(await offlineDb.tripMembers.count()).toBe(0);
  expect(c.envelope.data.companions).not.toHaveProperty('members');
  await plannerCacheDb.close();
  await plannerCacheDb.open();
  cold();
  for (const old of [openCompleteTripRead, openCoherentTripRead, openExactExpenseTripRead])
    await expect(old(data.core.trip_id)).rejects.toThrow();
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(1);
  const lease = await openTripPeopleSavedRead(data.core.trip_id);
  expect(lease.envelope).toEqual(c.envelope);
  lease.close();
  const saved = await createOfflineTripSession(data.core.trip_id, () => {});
  await saved.load(selected);
  expect(useTripStore.getState()).not.toHaveProperty('familyTripPeopleSnapshot');
  const roster = await saved.people(selected),
    choices = await tripMembersRepo.list(selected);
  expect(roster.owner).toMatchObject({ username: 'Non-traveling owner', is_active: false, selectable: false });
  expect(roster.management_enabled).toBe(false);
  expect(roster.members.filter((r) => r.username === 'Same name')).toHaveLength(2);
  expect(choices.filter((r) => r.username === 'Same name')).toEqual([expect.objectContaining({ is_guest: false })]);
  for (const choice of choices) expect(choice).toMatchObject({ selectable: true });
  const guest = roster.members.find((r) => r.is_guest)!;
  expect(choices.some((r) => r.id === guest.id || r.id === roster.owner?.id)).toBe(false);
  const request = {
    method: 'GET',
    pathname: `/trips/${selected}/members`,
    query: new URLSearchParams(),
    body: undefined,
  };
  expect(await saved.handle(request)).toEqual(roster);
  await expect(saved.handle({ ...request, method: 'POST' })).rejects.toMatchObject({ code: 'saved_trip_read_only' });
  expect(x.rpc).toHaveBeenCalledTimes(1);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  saved.dispose();
  await expect(tripMembersRepo.list(selected)).rejects.toThrow('Reconnect');
  await expect(saved.people(selected)).rejects.toThrow();
});
it('a selected people cohort refuses an older head without deleting it or inventing an active roster', async () => {
  await create()(selected, load);
  peopleSetup();
  cold();
  await expect(createOfflineTripSession(data.core.trip_id, () => {})).rejects.toThrow();
  expect(await plannerCacheDb.completeHeads.count()).toBe(1);
  expect((await plannerCacheDb.completeSnapshots.toArray())[0].value.format).toBe('family.offline-trip.v4');
  await expect(tripMembersRepo.list(selected)).rejects.toThrow('Reconnect');
});
it.each([
  'revision',
  'session',
  'unknown',
  'missing-flag',
  'source',
  'family',
  'person',
  'trip',
  'layer',
  'logout',
  'abort',
])('refuses mixed people %s capture and leaves no partial head', async (field) => {
  const x = peopleSetup(),
    controller = new AbortController();
  if (field === 'revision') x.d.people.revision = String(Number(x.d.people.revision) + 1);
  if (field === 'session') x.d.people.scope.session_id = crypto.randomUUID();
  if (field === 'unknown') Object.assign(x.d.people, { unknown: true });
  if (field === 'missing-flag') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_SAVED_QUALIFICATION', '');
  await expect(
    x.capture(
      selected,
      async () => {
        if (field === 'source') env.source += '/other';
        if (field === 'family') user.familyId = crypto.randomUUID();
        if (field === 'person') user.personId = crypto.randomUUID();
        if (field === 'trip') useTripStore.setState({ trip: { id: selected + 1 } as never });
        if (field === 'layer') repo.setLayer(data.core.trip_id, 'myDraft');
        if (field === 'logout') {
          setAuthed(false);
          invalidateOfflineSession();
        }
        if (field === 'abort') controller.abort();
        return x.loader();
      },
      controller.signal
    )
  ).rejects.toBeDefined();
  expect(await plannerCacheDb.completeHeads.count()).toBe(0);
  expect(await plannerCacheDb.completeSnapshots.count()).toBe(0);
});
it.each(['source', 'family', 'person', 'logout', 'online', 'queue', 'head', 'body', 'expiry', 'trip'])(
  'refuses saved people after %s without an old rows fallback',
  async (field) => {
    const x = peopleSetup();
    await x.capture(selected, x.loader);
    cold();
    const saved = await createOfflineTripSession(data.core.trip_id, () => {});
    await saved.load(selected);
    if (field === 'source') env.source += '/other';
    if (field === 'family') familyAuthStore.setState({ familyId: crypto.randomUUID() });
    if (field === 'person') familyAuthStore.setState({ personId: crypto.randomUUID() });
    if (field === 'logout') {
      invalidateOfflineSession();
      familyAuthStore.setState({ isAuthenticated: false });
    }
    if (field === 'online') setForcedOffline(false);
    if (field === 'queue')
      await offlineDb.mutationQueue.put({
        id: crypto.randomUUID(),
        tripId: selected,
        url: '/trips/' + data.core.trip_id + '/places',
        method: 'POST',
        body: {},
        createdAt: Date.now(),
        attempts: 0,
        status: 'pending',
      } as never);
    if (field === 'head') {
      const h = required((await plannerCacheDb.completeHeads.toArray())[0]);
      await plannerCacheDb.completeHeads.put({ ...h, generation: crypto.randomUUID() });
    }
    if (field === 'body') {
      const row = required((await plannerCacheDb.completeSnapshots.toArray())[0]);
      if (row.value.format !== 'family.offline-trip.v6') throw Error('Expected V6');
      row.value.data.people.roster[0].display_name = 'changed saved bytes';
      await plannerCacheDb.completeSnapshots.put(row);
    }
    if (field === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 900001);
    if (field === 'trip') useTripStore.setState({ trip: { id: selected + 1 } as never });
    await expect(saved.people(selected)).rejects.toBeDefined();
  }
);
