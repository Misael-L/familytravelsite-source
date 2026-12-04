import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canonicalPackingList } from '../../../tests/helpers/familyPacking';
import { canonicalTaskScope } from '../../../tests/helpers/familyTasks';
import conversions from '../../../tests/helpers/fixtures/bookingConversionTransfer.json';
import captured from '../../../tests/helpers/fixtures/bookingLifecycleApi.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import api from '../../api/client';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingLifecycleCommand, bookingLifecycleIntent } from './bookingLifecycleContract';
import {
  bookingLifecycleArchiveSnapshot,
  retainBookingLifecycle,
  saveBookingLifecycleDecision,
} from './bookingLifecycleQueue';
import { completeLifecyclePlannerView } from './bookingLifecycleReadContract';
import { familyBookingLifecycleRepo } from './bookingLifecycleTransport';
import { checkedCompletePlannerView, completeConversionBookingPlannerView } from './completePlannerContract';
import { FamilyIdentityRegistry } from './identity';
import { retainedOrdinaryBookingLinks } from './ordinaryBookingRelations';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { createFamilyPlannerCohort } from './plannerCohort';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter, type FamilyRequest } from './transport';

const sdk = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: async () => ({ user_id: packet.scope.user_id, session_id: packet.scope.session_id }),
}));
const examples: Record<string, unknown> = captured.examples;
const fresh = () => completeLifecyclePlannerView.parse(structuredClone(examples.complete_trashed));
const flags = {
  completePlanner: true,
  bookingAllocations: true,
  bookingUnits: true,
  bookingReview: true,
  ordinaryBookings: true,
  timedBookingRead: true,
  timedBookings: true,
  hotelBookingRead: true,
  hotelBookings: true,
  bookingConversions: true,
  bookingLifecycle: true,
};
let packet: ReturnType<typeof fresh>, repo: FamilyFrontendRepository, actor: FamilySession, source: string;
let cohort: ReturnType<typeof createFamilyPlannerCohort>, release: (() => void) | undefined;
let budget: unknown[], files: unknown[], members: unknown[], native: number, retained: number;
let hold: (() => Promise<void>) | undefined;
let failing = '';
let cancelled = false;
const adapter = api.defaults.adapter;
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function open(lifecycle = true) {
  cohort = createFamilyPlannerCohort(repo, {
    ...flags,
    bookingLifecycle: lifecycle,
    reportError: vi.fn(),
    source: () => source,
    application: async (r: FamilyRequest) => {
      if (r.pathname.endsWith('/budget')) {
        await hold?.();
        if (failing === 'budget') throw new Error('Synthetic budget unavailable');
        return { items: structuredClone(budget) };
      }
      if (r.pathname.endsWith('/files')) {
        if (failing === 'files') throw new Error('Synthetic files unavailable');
        return { files: structuredClone(files) };
      }
      if (r.pathname.endsWith('/members')) return { members: structuredClone(members) };
      if (r.pathname === '/tags') return { tags: [] };
      throw new Error('Unexpected application route ' + r.pathname);
    },
  });
  release = cohort.install();
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  source = 'https://lifecycle-cohort.fixture.invalid';
  packet = fresh();
  hold = undefined;
  failing = '';
  cancelled = false;
  const s = packet.scope;
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic cohort reader',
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
  const ids = (await repo.views()).ids;
  native = ids.register('trip', s.trip_id);
  retained = ids.register('reservation', packet.lifecycle[0].reservation_id);
  vi.spyOn(repo, 'tripHeader').mockImplementation(
    async () =>
      ({
        id: s.trip_id,
        family_id: s.family_id,
        title: 'Synthetic lifecycle Trip',
        start_date: null,
        end_date: null,
      }) as never
  );
  vi.spyOn(repo, 'categories').mockResolvedValue({ categories: [] });
  budget = [
    {
      id: 901,
      trip_id: native,
      reservation_id: retained,
      name: 'Preserved cost',
      category: 'Other',
      total_price: 77.25,
      currency: 'EUR',
      note: 'Keep exact bill',
      members: [],
      payers: [],
    },
  ];
  files = [
    {
      id: 902,
      trip_id: native,
      reservation_id: retained,
      place_id: null,
      note_id: null,
      uploaded_by: null,
      filename: 'fixture.pdf',
      original_name: 'fixture.pdf',
      file_size: 123,
      mime_type: 'application/pdf',
      description: 'Preserved attachment',
      created_at: '2026-12-01',
      starred: 0,
      deleted_at: null,
      message_id: null,
      reservation_title: 'Preserved API booking',
      uploaded_by_name: null,
      uploaded_by_avatar: null,
      url: 'https://media.fixture.invalid/file',
    },
  ];
  members = [];
  sdk.rpc.mockReset().mockImplementation(async (name, args) => {
    if ('p_trip_id' in args) expect(args.p_trip_id).toBe(s.trip_id);
    if (name === 'get_family_complete_planner_view_v7') return { data: structuredClone(packet), error: null };
    if (name === 'get_family_complete_planner_view_v6') return { data: structuredClone(packet.complete), error: null };
    if (name === 'get_family_trip_tasks_v1')
      return {
        data: {
          version: 1,
          scope: canonicalTaskScope({
            trip_id: s.trip_id,
            family_id: s.family_id,
            user_id: s.user_id,
            person_id: s.person_id,
          }),
          collection_revision: 1,
          trash_count: 0,
          tasks: [],
        },
        error: null,
      };
    if (name === 'get_family_trip_packing_v1')
      return {
        data: canonicalPackingList(
          { trip_id: s.trip_id, family_id: s.family_id, user_id: s.user_id, person_id: s.person_id },
          true
        ),
        error: null,
      };
    if (name === 'get_family_booking_lifecycle_outcome_v1') {
      const command = bookingLifecycleCommand.parse(args.p_command);
      expect(command.scope.trip_id).toBe(s.trip_id);
      if (args.p_cancel === true) cancelled = true;
      return {
        data: {
          format: 'family.booking-lifecycle-outcome.v1',
          current_scope: packet.scope,
          operation_id: command.operation_id,
          reservation_id: command.reservation_id,
          status: cancelled ? 'cancelled' : 'unknown',
          acknowledgement: cancelled
            ? {
                format: 'family.booking-lifecycle-receipt.v1',
                operation_id: command.operation_id,
                trip_id: command.scope.trip_id,
                reservation_id: command.reservation_id,
                action: command.action,
                status: 'cancelled',
                changed: false,
                lifecycle_revision: null,
                proposal_id: null,
                read_current_required: true,
              }
            : null,
        },
        error: null,
      };
    }
    if (name === 'get_family_booking_lifecycle_context_v1')
      return { data: structuredClone(examples.context_trashed), error: null };
    if (name === 'get_family_booking_lifecycle_proposals_v1')
      return { data: structuredClone(examples.proposals), error: null };
    throw new Error('Unexpected RPC ' + name);
  });
});
afterEach(async () => {
  release?.();
  release = undefined;
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
it('loads one complete v7 source and atomically publishes active/retained bookings with preserved costs/files', async () => {
  open();
  const publications: ReturnType<typeof useTripStore.getState>[] = [];
  const stop = useTripStore.subscribe((state) => {
    if (state.trip) publications.push(state);
  });
  await useTripStore.getState().loadTrip(packet.scope.trip_id);
  stop();
  const state = useTripStore.getState();
  expect(state.reservations).toHaveLength(1);
  expect(state.reservations[0].id).not.toBe(retained);
  expect(state.familyBookingLifecycle?.retainedReservations.map((r) => r.id)).toEqual([retained]);
  expect(state.familyBookingLifecycle?.view).toEqual(packet);
  expect(state.budgetItems).toEqual(budget);
  expect(state.files).toEqual(files);
  expect(
    publications.every(
      (p) =>
        p.familyBookingLifecycle?.view === state.familyBookingLifecycle?.view &&
        p.reservations.length === 1 &&
        p.budgetItems.length === 1 &&
        p.files.length === 1
    )
  ).toBe(true);
  expect(sdk.rpc.mock.calls.filter(([name]) => name === 'get_family_complete_planner_view_v7')).toHaveLength(1);
  expect(await offlineDb.reservations.count()).toBe(0);
  expect(await offlineDb.budgetItems.count()).toBe(0);
  expect(currentPlannerBoundaryOwner()?.get()?.trip).toBe(packet.scope.trip_id);
});
it('restoring the same UUID moves it back to active without losing bill/file links or its lifecycle generation', async () => {
  open();
  await cohort.loadTrip(packet.scope.trip_id);
  packet.lifecycle[0] = { ...packet.lifecycle[0], revision: 2, trashed_at: null, trashed_by_person_id: null };
  await useTripStore.getState().hydrateActiveTrip(native);
  const state = useTripStore.getState();
  expect(state.reservations.map((r) => r.id)).toContain(retained);
  expect(state.familyBookingLifecycle?.retainedReservations).toEqual([]);
  expect(state.familyBookingLifecycle?.view.lifecycle[0].revision).toBe(2);
  expect(state.budgetItems).toEqual(budget);
  expect(state.files).toEqual(files);
});
it('enriches retained travelers from the canonical Person roster without copying account identities', async () => {
  const person = packet.scope.person_id,
    id = (await repo.views()).ids.register('person', person);
  packet.complete.booking_roster[0].display_name = 'Synthetic traveler';
  packet.complete.booking_allocations[0].person_ids = [person];
  members = [{ id, username: 'Synthetic traveler', avatar_url: 'https://media.fixture.invalid/avatar' }];
  open();
  await cohort.loadTrip(native);
  expect(useTripStore.getState().familyBookingLifecycle?.retainedReservations[0].travelers).toEqual([
    {
      user_id: id,
      username: 'Synthetic traveler',
      is_guest: 0,
      avatar: undefined,
      avatar_url: 'https://media.fixture.invalid/avatar',
    },
  ]);
});
it('ordinary conversion candidates retain v6 and clear a previous lifecycle presentation', async () => {
  open();
  await cohort.loadTrip(native);
  release?.();
  release = undefined;
  open(false);
  await cohort.loadTrip(native);
  expect(useTripStore.getState().familyBookingLifecycle).toBeNull();
  expect(useTripStore.getState().reservations).toHaveLength(2);
});
it('resetTrip clears retained lifecycle data with every other Trip field', async () => {
  open();
  await cohort.loadTrip(native);
  useTripStore.getState().resetTrip();
  expect(useTripStore.getState().trip).toBeNull();
  expect(useTripStore.getState().familyBookingLifecycle).toBeNull();
  expect(currentPlannerBoundaryOwner()?.get()).toBeNull();
});
it('the explicitly composed cohort routes context/proposals through the checked lifecycle adapter', async () => {
  open();
  await cohort.loadTrip(native);
  const s = packet.scope,
    id = packet.lifecycle[0].reservation_id;
  expect(await familyBookingLifecycleRepo.context(s.trip_id, id)).toEqual(examples.context_trashed);
  expect(await familyBookingLifecycleRepo.proposals(s.trip_id)).toEqual(examples.proposals);
  expect(useTripStore.getState().familyBookingLifecycle?.view.native_controls).toBe(false);
});
it('a cohort without lifecycle qualification refuses those routes before SQL', async () => {
  open(false);
  sdk.rpc.mockClear();
  await expect(familyBookingLifecycleRepo.proposals(packet.scope.trip_id)).rejects.toMatchObject({
    response: { status: 501, data: { code: 'booking_lifecycle_unqualified' } },
  });
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('requires complete conversion prerequisites before installing a lifecycle cohort', () => {
  expect(() => createFamilyPlannerCohort(repo, { reportError: vi.fn(), bookingLifecycle: true })).toThrow(
    'complete conversion'
  );
  expect(currentPlannerBoundaryOwner()).toBeNull();
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it.each(['queued', 'archive-only'] as const)(
  'cold cohort offers original recovery before reading a Trip with %s lifecycle work',
  async (kind) => {
    open();
    const p = bookingLifecycleIntent.parse({
      format: 'family.booking-lifecycle-intent.v1',
      source_url: source,
      display_name: 'Preserved API booking',
      command: examples.command_direct,
    });
    const owner = captureWriteSession(),
      row = await retainBookingLifecycle(owner, p, native);
    if (kind === 'archive-only') {
      await saveBookingLifecycleDecision(owner, await bookingLifecycleArchiveSnapshot(owner), row, null);
      await offlineDb.mutationQueue.delete(row.id);
    }
    const before = await bookingLifecycleArchiveSnapshot(owner);
    await expect(cohort.loadTrip(native)).rejects.toMatchObject({ code: 'planner_local_work' });
    expect(sdk.rpc).not.toHaveBeenCalled();
    const problem = currentPlannerBoundaryOwner()?.getProblem();
    const task = await problem?.taskRecovery?.inspect();
    expect(task).toMatchObject({ domain: 'booking', name: 'Preserved API booking', action: 'trash' });
    expect(task?.intent).toBe(kind === 'archive-only' ? 'cancel-command' : undefined);
    expect(await bookingLifecycleArchiveSnapshot(owner)).toEqual(before);
    expect(useTripStore.getState().trip).toBeNull();
  }
);
it('malformed lifecycle history blocks a cold read without silently ignoring it', async () => {
  open();
  await offlineDb.syncMeta.put({ tripId: ORIGINAL_COMMAND_ARCHIVE_KEY, opaque: 'Unrecognized original' } as never);
  await expect(cohort.loadTrip(native)).rejects.toMatchObject({ code: 'planner_local_work' });
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it.each(['budget', 'files'] as const)(
  'a failed %s read preserves the entire previously published Trip',
  async (failure) => {
    open();
    await cohort.loadTrip(native);
    const before = useTripStore.getState();
    failing = failure;
    await expect(useTripStore.getState().hydrateActiveTrip(native)).rejects.toThrow('unavailable');
    const after = useTripStore.getState();
    for (const field of ['trip', 'reservations', 'familyBookingLifecycle', 'budgetItems', 'files'] as const)
      expect(after[field]).toBe(before[field]);
    expect(currentPlannerBoundaryOwner()?.get()).toBeNull();
  }
);
it.each(['source', 'actor', 'offline', 'private owner', 'layer', 'disposal', 'local lifecycle edit'] as const)(
  'a delayed bundle cannot replace retained data after %s changes',
  async (kind) => {
    open();
    await cohort.loadTrip(native);
    const before = useTripStore.getState();
    const entered = gate(),
      finish = gate();
    hold = async () => {
      entered.resolve();
      await finish.promise;
    };
    const pending = useTripStore.getState().hydrateActiveTrip(native);
    await entered.promise;
    if (kind === 'source') source = 'https://changed.fixture.invalid';
    if (kind === 'actor') actor = { ...actor, personId: actor.userId };
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'private owner') invalidateOfflineSession();
    if (kind === 'layer') repo.setLayer(packet.scope.trip_id, 'myDraft');
    if (kind === 'disposal') {
      release?.();
      release = undefined;
    }
    if (kind === 'local lifecycle edit')
      useTripStore.setState({ familyBookingLifecycle: structuredClone(before.familyBookingLifecycle) });
    const preserved = useTripStore.getState().familyBookingLifecycle;
    finish.resolve();
    await expect(pending).rejects.toThrow();
    expect(useTripStore.getState().familyBookingLifecycle).toBe(preserved);
    expect(useTripStore.getState().reservations).toBe(before.reservations);
    expect(useTripStore.getState().budgetItems).toBe(before.budgetItems);
  }
);

async function archiveOnlyCancellation(trip = packet.scope.trip_id) {
  const command = structuredClone(examples.command_direct) as { scope: { trip_id: string } };
  command.scope.trip_id = trip;
  const p = bookingLifecycleIntent.parse({ format: 'family.booking-lifecycle-intent.v1', source_url: source, command });
  const owner = captureWriteSession(),
    id = (await repo.views()).ids.register('trip', trip);
  const row = await retainBookingLifecycle(owner, p, id);
  await saveBookingLifecycleDecision(owner, await bookingLifecycleArchiveSnapshot(owner), row, null);
  await offlineDb.mutationQueue.delete(row.id);
  return row;
}
it('an unrelated Trip cancellation stays retained without blocking this complete read', async () => {
  open();
  const row = await archiveOnlyCancellation('20000000-0000-4000-8000-000000000001');
  await cohort.loadTrip(native);
  expect(useTripStore.getState().familyBookingLifecycle?.retainedReservations).toHaveLength(1);
  const after = await bookingLifecycleArchiveSnapshot(captureWriteSession());
  expect(after.entries[0]).toMatchObject({ state: 'pending', row });
});
it('a journal-only cancellation arriving during a bundle read prevents the final store commit', async () => {
  open();
  await cohort.loadTrip(native);
  const before = useTripStore.getState();
  const entered = gate(),
    finish = gate();
  hold = async () => {
    entered.resolve();
    await finish.promise;
  };
  const refusal = expect(useTripStore.getState().hydrateActiveTrip(native)).rejects.toMatchObject({
    code: 'planner_local_work',
  });
  await entered.promise;
  const row = await archiveOnlyCancellation();
  finish.resolve();
  await refusal;
  expect(useTripStore.getState().familyBookingLifecycle).toBe(before.familyBookingLifecycle);
  expect(useTripStore.getState().reservations).toBe(before.reservations);
  expect(useTripStore.getState().budgetItems).toBe(before.budgetItems);
  const after = await bookingLifecycleArchiveSnapshot(captureWriteSession());
  expect(after.entries[0]).toMatchObject({ state: 'pending', row });
});
it('an incomplete lifecycle registry cannot partially replace the currently published Trip', async () => {
  open();
  await cohort.loadTrip(native);
  const before = useTripStore.getState();
  packet.lifecycle.pop();
  await expect(useTripStore.getState().hydrateActiveTrip(native)).rejects.toThrow();
  expect(useTripStore.getState().familyBookingLifecycle).toBe(before.familyBookingLifecycle);
  expect(useTripStore.getState().reservations).toBe(before.reservations);
  expect(useTripStore.getState().budgetItems).toBe(before.budgetItems);
});
it('replacing lifecycle data retires the existing planner publication even when its core fields are unchanged', async () => {
  open();
  await cohort.loadTrip(native);
  expect(currentPlannerBoundaryOwner()?.get()).not.toBeNull();
  useTripStore.setState({ familyBookingLifecycle: structuredClone(useTripStore.getState().familyBookingLifecycle) });
  expect(currentPlannerBoundaryOwner()?.get()).toBeNull();
});

it('retains the complete v6 hotel reference classification used inside lifecycle reads', async () => {
  const view = completeConversionBookingPlannerView.parse(structuredClone(conversions.baseline));
  const checked = await checkedCompletePlannerView(view, view.planner.scope);
  const ids = new FamilyIdentityRegistry(view.scope.family_id);
  const hotel = view.transport.booking_view.bookings.find((r) => r.record.type === 'hotel');
  if (!hotel) throw new Error('SQL-produced hotel fixture required');
  expect(retainedOrdinaryBookingLinks(checked.view, ids).has(ids.register('reservation', hotel.record.id))).toBe(true);
});

it.each(['queued', 'archive-only'] as const)(
  'cold %s cancellation settles through the candidate API and then loads the current Trip',
  async (kind) => {
    open();
    const owner = captureWriteSession();
    let id: string;
    if (kind === 'archive-only') id = (await archiveOnlyCancellation()).id;
    else {
      const p = bookingLifecycleIntent.parse({
        format: 'family.booking-lifecycle-intent.v1',
        source_url: source,
        command: examples.command_direct,
      });
      id = (await retainBookingLifecycle(owner, p, native)).id;
    }
    await expect(cohort.loadTrip(native)).rejects.toMatchObject({ code: 'planner_local_work' });
    const problem = currentPlannerBoundaryOwner()?.getProblem();
    const task = await problem?.taskRecovery?.inspect();
    if (!problem || !task) throw new Error('Original recovery surface required');
    if (kind === 'queued') {
      const prepared = await task.creation?.prepare();
      if (!prepared) throw new Error('Queued original controls required');
      expect(await prepared.cancel()).toBe('cancelled');
    } else expect(await task.retry()).toBe('cancelled');
    const archive = await bookingLifecycleArchiveSnapshot(owner);
    expect(archive.rows).toEqual([]);
    expect(archive.entries.find((e) => e.id === id)).toMatchObject({
      state: 'cancelled',
      proof: { status: 'cancelled' },
    });
    await problem.retry();
    expect(useTripStore.getState().familyBookingLifecycle?.retainedReservations).toHaveLength(1);
    expect(useTripStore.getState().budgetItems).toEqual(budget);
    expect(useTripStore.getState().files).toEqual(files);
    expect(currentPlannerBoundaryOwner()?.getProblem()).toBeNull();
    expect(
      sdk.rpc.mock.calls.some(([name]) => /^save_family_booking_lifecycle|^review_family_booking_lifecycle/.test(name))
    ).toBe(false);
  }
);
