import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import captured from '../../../tests/helpers/fixtures/bookingLifecycleApi.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import api from '../../api/client';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import {
  bookingLifecycleContext,
  bookingLifecycleProposals,
  checkedLifecycleContext,
} from './bookingLifecycleContextContract';
import {
  bookingLifecycleIntent,
  checkedLifecycleOutcome,
  checkedLifecycleReceipt,
  type BookingLifecycleIntent,
} from './bookingLifecycleContract';
import { createBookingLifecycleHandler } from './bookingLifecycleHandler';
import { checkedLifecyclePlannerView, completeLifecyclePlannerView } from './bookingLifecycleReadContract';
import { familyBookingLifecycleRepo } from './bookingLifecycleTransport';
import { createCompletePlannerReader } from './completePlannerRead';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
const wire: Record<string, unknown> = captured.examples;
const packet = () => completeLifecyclePlannerView.parse(structuredClone(wire.complete_trashed));
const context = () => bookingLifecycleContext.parse(structuredClone(wire.context_active));
const minimalScope = () => {
  const s = context().scope;
  return {
    trip_id: s.trip_id,
    family_id: s.family_id,
    user_id: s.user_id,
    person_id: s.person_id,
    layer: 'published' as const,
  };
};
function original(name: string): BookingLifecycleIntent {
  return bookingLifecycleIntent.parse({
    format: 'family.booking-lifecycle-intent.v1',
    source_url: 'https://lifecycle-api.fixture.invalid',
    command: wire[name],
  });
}
function reviewOriginal(name: string): BookingLifecycleIntent {
  const target = bookingLifecycleProposals.parse(wire.proposals).proposals[0];
  const { can_review: _review, ...proposal } = target;
  return bookingLifecycleIntent.parse({
    format: 'family.booking-lifecycle-review-intent.v1',
    source_url: 'https://lifecycle-api.fixture.invalid',
    command: wire[name],
    proposal,
  });
}
for (const name of Object.keys(wire).filter((k) => k.startsWith('context_')))
  it(`accepts actual SQL ${name} through the strict public context grammar`, () => {
    const raw = wire[name],
      c = bookingLifecycleContext.parse(raw);
    expect(checkedLifecycleContext(raw, c.scope.trip_id, c.state.reservation_id)).toEqual(raw);
  });
it.each([
  ['command_direct', 'receipt_direct'],
  ['command_restore', 'receipt_restore'],
  ['command_propose', 'receipt_propose'],
])('accepts actual SQL %s receipt bound to its unchanged original', (cmd, receipt) => {
  expect(checkedLifecycleReceipt(original(cmd), wire[receipt])).toEqual(wire[receipt]);
});
it.each([
  ['command_direct', 'outcome_direct'],
  ['command_cancelled', 'outcome_cancelled'],
  ['command_propose', 'outcome_approved_proposal'],
])('accepts actual SQL %s outcome bound to its unchanged original', (cmd, outcome) => {
  expect(checkedLifecycleOutcome(original(cmd), wire[outcome])).toEqual(wire[outcome]);
});
it('accepts actual SQL review approval, cancellation and supersession without conflating them', () => {
  expect(checkedLifecycleReceipt(reviewOriginal('review_command_approved'), wire.review_receipt_approved)).toEqual(
    wire.review_receipt_approved
  );
  for (const suffix of ['approved', 'cancelled', 'superseded'])
    expect(
      checkedLifecycleOutcome(reviewOriginal('review_command_' + suffix), wire['review_outcome_' + suffix])
    ).toEqual(wire['review_outcome_' + suffix]);
});
it('validates the actual SQL v7 complete packet and preserves all underlying booking facts', async () => {
  const v = packet(),
    result = await checkedLifecyclePlannerView(v, minimalScope());
  expect(result.complete.view).toEqual(v.complete);
  expect(result.trashedReservationIds).toHaveLength(1);
  expect(result.activeReservationIds).toHaveLength(1);
});
it.each<[string, (c: ReturnType<typeof context>) => void]>([
  [
    'foreign state Trip',
    (c) => {
      c.state.trip_id = c.scope.family_id;
    },
  ],
  [
    'stale lifecycle generation',
    (c) => {
      c.observation.lifecycle_revision++;
    },
  ],
  [
    'invented Trash dependency block',
    (c) => {
      c.dependency_blocks.trash = true;
    },
  ],
  [
    'invented restore dependency block',
    (c) => {
      c.dependency_blocks.restore = true;
    },
  ],
  [
    'unsupported blocker exposing an identifier',
    (c) => {
      Object.assign(c.blockers, [{ kind: 'unsupported_reference', id: c.scope.person_id }]);
    },
  ],
  [
    'extra private inventory',
    (c) => {
      Object.assign(c, { references: { foreign_keys: [] } });
    },
  ],
  [
    'negative preserved count',
    (c) => {
      c.preserved_counts.expenses = -1;
    },
  ],
  [
    'unqualified native control',
    (c) => {
      Object.assign(c.admission, { native_controls: true });
    },
  ],
])('refuses %s instead of partially accepting a context', (_label, change) => {
  const c = context();
  change(c);
  expect(bookingLifecycleContext.safeParse(c).success).toBe(false);
});
it('allows equal operation UUIDs for different proposal authors, retaining the backend namespace', () => {
  const q = bookingLifecycleProposals.parse(wire.proposals),
    copy = structuredClone(q.proposals[0]);
  copy.id = '20000000-0000-4000-8000-000000000001';
  copy.author_person_id = '20000000-0000-4000-8000-000000000002';
  q.proposals.push(copy);
  expect(bookingLifecycleProposals.parse(q).proposals).toHaveLength(2);
  copy.author_person_id = q.proposals[0].author_person_id;
  expect(bookingLifecycleProposals.safeParse(q).success).toBe(false);
});

const sdk = vi.hoisted(() => ({ rpc: vi.fn(), native: false }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('./bookingLifecycleProfile', () => ({ bookingLifecycleProfileEnabled: () => sdk.native }));
let repo: FamilyFrontendRepository, actor: FamilySession, source: string, disposed: boolean, native: number;
let response: unknown, afterReply: () => void;
const adapter = api.defaults.adapter;
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const auth = async () => ({ user_id: context().scope.user_id, session_id: context().scope.session_id });
const read = (nativeLifecycle = false) =>
  createCompletePlannerReader(
    repo,
    () => disposed,
    () => source,
    true,
    {
      ordinaryBookings: true,
      timedBookingRead: true,
      hotelBookingRead: true,
      bookingConversionRead: true,
      bookingLifecycleRead: true,
      nativeLifecycle,
    }
  );
beforeEach(async () => {
  sdk.native = false;
  await resetOfflineTestDatabase();
  resetAllStores();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  source = 'https://lifecycle-api.fixture.invalid';
  disposed = false;
  afterReply = () => {};
  const s = context().scope;
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic lifecycle reader',
      email: 'reader@fixture.invalid',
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
  native = (await repo.views()).ids.register('trip', s.trip_id);
  useTripStore.setState({
    trip: { id: native, title: 'Synthetic lifecycle Trip' } as never,
    reservations: [],
    budgetItems: [{ id: 91, name: 'Preserved cost' }] as never,
  });
  response = packet();
  sdk.rpc.mockReset().mockImplementation(() => {
    const answer = Promise.resolve().then(() => {
      afterReply();
      return { data: response, error: null };
    });
    return Object.assign(answer, { abortSignal: () => answer });
  });
  rpc.mockReset().mockImplementation(async (name, args) => {
    afterReply();
    if (name === 'get_family_booking_lifecycle_context_v1') {
      expect(args).toEqual({ p_trip_id: s.trip_id, p_reservation_id: context().state.reservation_id });
      return structuredClone(wire.context_active);
    }
    if (name === 'get_family_booking_lifecycle_proposals_v1') return structuredClone(wire.proposals);
    throw new Error('Unexpected API RPC');
  });
  api.defaults.adapter = createFamilyAxiosAdapter(
    createBookingLifecycleHandler(repo, { qualified: true, source: () => source, rpc, auth })
  );
});
afterEach(async () => {
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
it('the guarded API and transport validate SQL-produced public context and proposal grammar', async () => {
  const c = context();
  expect(await familyBookingLifecycleRepo.context(c.scope.trip_id, c.state.reservation_id)).toEqual(
    wire.context_active
  );
  expect(await familyBookingLifecycleRepo.proposals(c.scope.trip_id)).toEqual(wire.proposals);
  expect(rpc).toHaveBeenCalledTimes(2);
});
it('the candidate reader selects v7 and separates active and retained projections without touching linked costs', async () => {
  const before = useTripStore.getState(),
    result = await read().read(context().scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v7', {
    p_trip_id: context().scope.trip_id,
  });
  expect(result.booking.reservations).toHaveLength(1);
  expect(result.booking.packet.bookings).toHaveLength(2);
  expect(result.lifecycle?.retainedReservations).toHaveLength(1);
  expect(result.lifecycle?.view).toEqual(packet());
  expect(useTripStore.getState().budgetItems).toBe(before.budgetItems);
  expect(useTripStore.getState().reservations).toBe(before.reservations);
  await result.fence();
});
it('normal complete conversion reads keep v6 and never silently upgrade to lifecycle grammar', async () => {
  response = packet().complete;
  const current = createCompletePlannerReader(
    repo,
    () => false,
    () => source,
    true,
    { ordinaryBookings: true, timedBookingRead: true, hotelBookingRead: true, bookingConversionRead: true }
  );
  const result = await current.read(context().scope.trip_id);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_complete_planner_view_v6', {
    p_trip_id: context().scope.trip_id,
  });
  expect(result.lifecycle).toBeUndefined();
  expect(result.booking.reservations).toHaveLength(2);
});
it('requires the complete conversion read before selecting lifecycle v7', () => {
  expect(() =>
    createCompletePlannerReader(
      repo,
      () => false,
      () => source,
      true,
      { bookingLifecycleRead: true }
    )
  ).toThrow('complete conversion read');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it.each(['source', 'person', 'owner', 'layer', 'offline', 'disposal'] as const)(
  'rejects a changed %s after v7 response without publishing projections',
  async (kind) => {
    afterReply = () => {
      if (kind === 'source') source = 'https://another.fixture.invalid';
      else if (kind === 'person') actor = { ...actor, personId: actor.userId };
      else if (kind === 'owner') invalidateOfflineSession();
      else if (kind === 'layer') repo.setLayer(context().scope.trip_id, 'myDraft');
      else if (kind === 'offline') setForcedOffline(true);
      else disposed = true;
    };
    const before = useTripStore.getState();
    await expect(read().read(context().scope.trip_id)).rejects.toThrow();
    expect(useTripStore.getState().budgetItems).toBe(before.budgetItems);
  }
);
it.each(['context', 'proposals'] as const)(
  'the API %s read rejects a response arriving after its source changes',
  async (kind) => {
    afterReply = () => {
      source = 'https://another.fixture.invalid';
    };
    const c = context();
    await expect(
      kind === 'context'
        ? familyBookingLifecycleRepo.context(c.scope.trip_id, c.state.reservation_id)
        : familyBookingLifecycleRepo.proposals(c.scope.trip_id)
    ).rejects.toThrow();
  }
);

it.each([
  ['context', '42501', 403],
  ['proposals', '42501', 403],
  ['context', '55000', 503],
  ['proposals', '55000', 503],
] as const)('the %s API maps asynchronous %s failures to %s', async (kind, code, status) => {
  rpc.mockRejectedValue({ code, message: 'Synthetic SQL refusal' });
  const c = context();
  await expect(
    kind === 'context'
      ? familyBookingLifecycleRepo.context(c.scope.trip_id, c.state.reservation_id)
      : familyBookingLifecycleRepo.proposals(c.scope.trip_id)
  ).rejects.toMatchObject({ response: { status, data: { code: 'visit_' + code } } });
});
it.each(['context', 'proposals'] as const)('the %s API rejects malformed input before RPC', async (kind) => {
  const c = context(),
    body = kind === 'context' ? { reservation_id: 'invalid' } : { unexpected: true };
  await expect(api.post(`/trips/${c.scope.trip_id}/family/booking-lifecycle/${kind}`, body)).rejects.toMatchObject({
    response: { status: 400, data: { code: 'invalid_visit_command' } },
  });
  expect(rpc).not.toHaveBeenCalled();
});

it('native adapter and transport require v2 declarations and preserve the original command/receipt grammar', async () => {
  sdk.native = true;
  const c = {
    ...context(),
    format: 'family.booking-lifecycle-api-context.v2',
    admission: { dispatch: true, native_controls: true },
  };
  const q = {
    ...bookingLifecycleProposals.parse(wire.proposals),
    format: 'family.booking-lifecycle-proposals.v2',
    native_controls: true,
  };
  api.defaults.adapter = createFamilyAxiosAdapter(
    createBookingLifecycleHandler(repo, { qualified: true, nativeLifecycle: true, source: () => source, rpc, auth })
  );
  rpc.mockImplementation(async (name) => {
    if (name === 'get_family_booking_lifecycle_context_v2') return c;
    if (name === 'get_family_booking_lifecycle_proposals_v2') return q;
    if (name === 'save_family_booking_lifecycle_v2') return wire.receipt_direct;
    if (name === 'get_family_booking_lifecycle_outcome_v2') return wire.outcome_direct;
    throw Error('Unexpected native lifecycle RPC');
  });
  expect(await familyBookingLifecycleRepo.context(c.scope.trip_id, c.state.reservation_id)).toEqual(c);
  expect(await familyBookingLifecycleRepo.proposals(c.scope.trip_id)).toEqual(q);
  const p = original('command_direct');
  expect(await familyBookingLifecycleRepo.execute(p)).toEqual(wire.receipt_direct);
  expect(await familyBookingLifecycleRepo.outcome(p)).toEqual(wire.outcome_direct);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([
    'get_family_booking_lifecycle_context_v2',
    'get_family_booking_lifecycle_proposals_v2',
    'save_family_booking_lifecycle_v2',
    'get_family_booking_lifecycle_outcome_v2',
  ]);
  expect(rpc.mock.calls[2][1]).toEqual({ p_command: p.command });
  rpc.mockResolvedValue(wire.context_active);
  await expect(familyBookingLifecycleRepo.context(c.scope.trip_id, c.state.reservation_id)).rejects.toThrow();
});
it('native complete reader selects v8 and refuses an old envelope without fallback', async () => {
  response = { ...packet(), format: 'family.complete-planner-view.v8', native_controls: true };
  const result = await read(true).read(context().scope.trip_id);
  expect(result.lifecycle?.view.native_controls).toBe(true);
  expect(sdk.rpc.mock.calls.map(([name]) => name)).toEqual(['get_family_complete_planner_view_v8']);
  response = packet();
  await expect(read(true).read(context().scope.trip_id)).rejects.toMatchObject({ code: 'complete_planner_generation' });
  expect(sdk.rpc.mock.calls.every(([name]) => name === 'get_family_complete_planner_view_v8')).toBe(true);
});
