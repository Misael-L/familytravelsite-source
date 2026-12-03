import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import packets from '../../../tests/helpers/fixtures/bookingConversionForms.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import api from '../../api/client';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { bookingConversionContext } from './bookingConversionContextContract';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { createCompletePlannerReader } from './completePlannerRead';
import { openObservedBookingConversion } from './observedBookingConversion';
import { createFamilyPlannerCohort } from './plannerCohort';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
const sdk = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
const adapter = api.defaults.adapter,
  source = 'https://read.fixture.invalid';
let repo: FamilyFrontendRepository;
beforeEach(async () => {
  await resetOfflineTestDatabase();
  _resetNetworkMode();
  setAuthed(true);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  sdk.rpc.mockReset();
});
afterEach(() => {
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});
async function bind(scope: (typeof packets)[0]['view']['scope']) {
  const actor: FamilySession = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: {
      username: 'Synthetic projected reader',
      email: 'read@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  const native = repo.knownViews().ids.register('trip', scope.trip_id);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic projected Trip' } as never });
  return native;
}
const reader = () =>
  createCompletePlannerReader(
    repo,
    () => false,
    () => source,
    true,
    { ordinaryBookings: true, timedBookingRead: true, hotelBookingRead: true, bookingConversionRead: true }
  );
it.each(packets)('reads and reopens the actual $name form result without losing facts', async (packet) => {
  const native = await bind(packet.view.scope);
  sdk.rpc.mockResolvedValue({ data: packet.view, error: null });
  const result = await reader().read(packet.view.scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v6', {
    p_trip_id: packet.view.scope.trip_id,
  });
  expect(result.view).toEqual(packet.view);
  const original = result.booking.reservations.find(
    (r) => r.family_booking_snapshot.record.id === packet.command.reservation_id
  );
  expect(original).toBeTruthy();
  const context = bookingConversionContext.parse(packet.after_context),
    auth = async () => ({ user_id: context.scope.user_id, session_id: context.scope.session_id });
  const rpc = vi.fn(async (name: string) => {
    expect(name).toBe('get_family_booking_unit_context_v6');
    return structuredClone(context);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(createBookingUnitHandler(repo, { source: () => source, rpc, auth }));
  const opening = await openObservedBookingConversion(
    repo,
    { tripId: native, original, places: [], accommodations: [], withCheckInEnd: true },
    async () => {},
    { qualified: true, source: () => source, disposed: () => false, auth }
  );
  expect(opening.context).toEqual(context);
  opening.close();
  await result.fence();
});
it('refuses an older response instead of falling back to a read without conversion facts', async () => {
  const packet = packets[0];
  await bind(packet.view.scope);
  sdk.rpc.mockResolvedValue({ data: { ...packet.view, format: 'family.complete-planner-view.v5' }, error: null });
  await expect(reader().read(packet.view.scope.trip_id)).rejects.toThrow('another read generation');
  expect(sdk.rpc).toHaveBeenCalledTimes(1);
});
function realSdk(transport: typeof fetch) {
  const client = createClient(source, 'synthetic-public-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: transport },
  });
  sdk.rpc.mockImplementation((name: string, args: Record<string, unknown>) => client.rpc(name, args));
}
it('passes a live signal through the actual SDK and preserves the complete v6 response', async () => {
  const packet = packets[0], abort = new AbortController();
  await bind(packet.view.scope);
  const transport = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toBe(source + '/rest/v1/rpc/get_family_complete_planner_view_v6');
    expect(init?.signal).toBe(abort.signal);
    return new Response(JSON.stringify(packet.view), { headers: { 'content-type': 'application/json' } });
  });
  realSdk(transport);
  const result = await reader().read(packet.view.scope.trip_id, abort.signal);
  expect(result.view).toEqual(packet.view);
  expect(transport).toHaveBeenCalledTimes(1);
});
it('refuses an already aborted read before creating an SDK request', async () => {
  await bind(packets[0].view.scope);
  const abort = new AbortController();
  abort.abort();
  await expect(reader().read(packets[0].view.scope.trip_id, abort.signal)).rejects.toMatchObject({
    code: 'complete_planner_opening',
  });
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('aborts the in-flight SDK fetch without waiting for a server reply', async () => {
  const packet = packets[0], abort = new AbortController();
  await bind(packet.view.scope);
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const stopped = vi.fn();
  const transport = vi.fn<typeof fetch>((_url, init) => new Promise<Response>((resolve, reject) => {
    release = () => resolve(new Response(JSON.stringify(packet.view)));
    init?.signal?.addEventListener('abort', () => {
      stopped();
      reject(init?.signal?.reason);
    }, { once: true });
    started();
  }));
  realSdk(transport);
  const pending = reader().read(packet.view.scope.trip_id, abort.signal);
  const refused = expect(pending).rejects.toMatchObject({ code: 'complete_planner_scope' });
  try {
    await ready;
    expect(transport.mock.calls[0][1]?.signal).toBe(abort.signal);
    abort.abort();
    await refused;
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledTimes(1);
  } finally {
    abort.abort();
    release();
    await Promise.allSettled([pending]);
  }
});
it('still rejects a late successful reply when a transport ignores cancellation', async () => {
  const packet = packets[0], abort = new AbortController();
  await bind(packet.view.scope);
  let started!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  realSdk(async () => {
    await new Promise<void>(resolve => { release = resolve; started(); });
    return new Response(JSON.stringify(packet.view), { headers: { 'content-type': 'application/json' } });
  });
  const pending = reader().read(packet.view.scope.trip_id, abort.signal);
  const refused = expect(pending).rejects.toMatchObject({ code: 'complete_planner_scope' });
  await ready;
  abort.abort();
  release();
  await refused;
});
it('requires the full hotel/timing candidate before either conversion read or form admission', async () => {
  await bind(packets[0].view.scope);
  expect(() =>
    createCompletePlannerReader(
      repo,
      () => false,
      () => source,
      true,
      { bookingConversionRead: true }
    )
  ).toThrow('complete hotel read');
  expect(() => createFamilyPlannerCohort(repo, { reportError: vi.fn(), bookingConversions: true })).toThrow(
    'complete hotel/timing'
  );
  expect(sdk.rpc).not.toHaveBeenCalled();
});
