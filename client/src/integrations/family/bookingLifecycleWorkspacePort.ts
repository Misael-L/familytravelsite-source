import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingLifecycleProposals, type BookingLifecycleContext } from './bookingLifecycleContextContract';
import { bookingLifecycleIntent, isLifecycleReview, lifecycleFailure, sameLifecycle } from './bookingLifecycleContract';
import { createLifecycleForm, type LifecycleFormOwner } from './bookingLifecycleForm';
import {
  bookingLifecycleArchiveSnapshot,
  lifecyclePreviousOutcome,
  parseBookingLifecycleRow,
} from './bookingLifecycleQueue';
import { createBookingLifecycleRecovery } from './bookingLifecycleRecovery';
import { familyBookingLifecycleRepo } from './bookingLifecycleTransport';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';

type Lifetime = { qualified?: boolean; requireAdmission?: boolean; source?: () => string; disposed?: () => boolean };
export type LifecycleProposal = ReturnType<typeof bookingLifecycleProposals.parse>['proposals'][number];
export type BookingLifecycleWorkspacePort = ReturnType<typeof createBookingLifecycleWorkspacePort>;
export type BookingLifecycleWorkspaceSession = Awaited<ReturnType<BookingLifecycleWorkspacePort['open']>>;
export type BookingLifecycleWorkspaceData = {
  snapshot: NonNullable<ReturnType<typeof useTripStore.getState>['familyBookingLifecycle']>;
  active: ReturnType<typeof useTripStore.getState>['reservations'];
  proposals: LifecycleProposal[];
  own: string[];
  retained: boolean;
};
export function createBookingLifecycleWorkspacePort(
  repo: FamilyFrontendRepository,
  refresh: (trip: string) => Promise<void>,
  lifetime: Lifetime = {}
) {
  let epoch = 0,
    launch: { tripId: string | number; reservationId?: number } | null = null;
  const listeners = new Set<() => void>(),
    sessions = new Set<() => void>();
  const notify = () => {
    for (const fn of listeners) fn();
  };
  const clear = () => {
    launch = null;
    notify();
  };
  const show = (tripId: string | number, reservationId?: number) => {
    if (!lifetime.qualified || lifetime.disposed?.())
      lifecycleFailure('Booking Trash controls are not available in this planner.');
    if (launch) lifecycleFailure('Close the current booking Trash dialog first.');
    const state = useTripStore.getState(),
      ids = repo.knownViews()?.ids;
    if (
      !state.trip ||
      !state.familyBookingLifecycle ||
      !ids ||
      ids.register('trip', state.familyBookingLifecycle.view.scope.trip_id) !== state.trip.id ||
      ![String(state.trip.id), state.familyBookingLifecycle.view.scope.trip_id].includes(String(tripId)) ||
      (reservationId !== undefined && !state.reservations.some((r) => r.id === reservationId))
    )
      lifecycleFailure('Reopen the current booking before moving it to Trash.');
    launch = { tripId, reservationId };
    notify();
  };
  return {
    navigation: {
      get: () => launch,
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
      show,
      clear,
    },
    requestTrash: (tripId: string | number, reservationId: number) => show(tripId, reservationId),
    reset: () => {
      epoch++;
      for (const close of sessions) close();
      sessions.clear();
      clear();
    },
    open: (tripId: string | number) => {
      const generation = epoch;
      return openLifecycleWorkspace(repo, refresh, lifetime, tripId, {
        current: () => generation === epoch,
        add: (fn) => sessions.add(fn),
        remove: (fn) => sessions.delete(fn),
      });
    },
  };
}
type Registration = { current: () => boolean; add: (fn: () => void) => void; remove: (fn: () => void) => void };
async function capture(
  repo: FamilyFrontendRepository,
  refresh: (trip: string) => Promise<void>,
  lifetime: Lifetime,
  tripId: string | number,
  registration: Registration
) {
  if (!lifetime.qualified) lifecycleFailure('Booking Trash controls are not admitted in this session.');
  const base = captureWriteSession(),
    source = lifetime.source ?? getSupabaseUrl,
    origin = source(),
    abort = new AbortController();
  const initial = repo.captureContext(undefined, { revision: false }),
    openingTrip = useTripStore.getState().trip?.id;
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(tripId);
  const context = repo.captureContext(trip, { revision: false });
  const close = () => {
    abort.abort();
    registration.remove(close);
  };
  registration.add(close);
  const check = () => {
    base.assertCurrent();
    initial.assertCurrent();
    context.assertCurrent();
    if (
      abort.signal.aborted ||
      !registration.current() ||
      lifetime.disposed?.() ||
      source() !== origin ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published' ||
      openingTrip === undefined ||
      useTripStore.getState().trip?.id !== openingTrip ||
      openingTrip !== ids.register('trip', trip)
    )
      lifecycleFailure('This booking Trash view ended. Original work remains retained.');
  };
  try {
    check();
    const snapshot = useTripStore.getState().familyBookingLifecycle;
    if (
      !snapshot ||
      snapshot.view.scope.trip_id !== trip ||
      snapshot.view.scope.user_id !== actor.userId ||
      snapshot.view.scope.person_id !== actor.personId ||
      snapshot.view.scope.family_id !== actor.familyId
    )
      lifecycleFailure('Load the complete current booking view first.');
    const privateFence = createStayCommandFence(
      snapshot.view.scope,
      repo,
      stayAuthIdentity,
      check,
      () =>
        new FamilyApiError(
          409,
          'booking_lifecycle_session',
          'The original booking sign-in changed. Reopen this dialog; retained work is kept.'
        )
    );
    const fence = async (write = false) => {
      check();
      if (isEffectivelyOffline())
        lifecycleFailure('Reconnect to change or review booking Trash. Your original is kept.');
      return privateFence(write);
    };
    await fence();
    const d: LifecycleFormOwner = {
      repo,
      owner: { ...base, assertCurrent: check },
      native: openingTrip,
      source,
      check,
      fence,
      signal: abort.signal,
      requireAdmission: lifetime.requireAdmission !== false,
      refresh: async () => {
        await fence();
        await refresh(trip);
        await fence();
      },
    };
    return {
      ...d,
      trip,
      ids,
      origin,
      close,
      current: () => {
        try {
          check();
          return true;
        } catch {
          return false;
        }
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
async function openLifecycleWorkspace(
  repo: FamilyFrontendRepository,
  refresh: (trip: string) => Promise<void>,
  lifetime: Lifetime,
  tripId: string | number,
  registration: Registration
) {
  const d = await capture(repo, refresh, lifetime, tripId, registration);
  const proposals = new WeakMap<object, string>();
  const read = async (): Promise<BookingLifecycleWorkspaceData> => {
    await d.fence();
    const queue = await familyBookingLifecycleRepo.proposals(d.trip, d.signal);
    await d.fence();
    const s = await d.fence();
    if (!sameLifecycle(queue.scope, s)) lifecycleFailure('The proposal queue belongs to another sign-in.');
    const state = useTripStore.getState(),
      snapshot = state.familyBookingLifecycle;
    if (!snapshot || snapshot.view.scope.trip_id !== d.trip) lifecycleFailure('Reload the complete booking view.');
    for (const q of queue.proposals) proposals.set(q, JSON.stringify(q));
    const retained = await bookingLifecycleArchiveSnapshot(d.owner);
    d.check();
    return {
      snapshot,
      active: state.reservations,
      proposals: queue.proposals,
      retained:
        retained.rows.some((r) => creationAffects(r, d.trip, d.native)) ||
        retained.entries.some((e) => e.state === 'pending' && creationAffects(e.row, d.trip, d.native)),
      own: queue.proposals
        .filter((q) =>
          retained.entries.some(
            (e) =>
              e.id === q.operation_id &&
              !isLifecycleReview(parseBookingLifecycleRow(e.row)) &&
              q.author_person_id === queue.scope.person_id
          )
        )
        .map((q) => q.id),
    };
  };
  const select = (data: BookingLifecycleWorkspaceData, id: string): LifecycleProposal => {
    d.check();
    const q = data.proposals.find((p) => p.id === id);
    if (!q || proposals.get(q) !== JSON.stringify(q))
      lifecycleFailure('Refresh the original lifecycle proposal before reviewing it.');
    return q;
  };
  const observed = async (id: number) => {
    await d.fence();
    const context = await familyBookingLifecycleRepo.context(d.trip, d.ids.uuid('reservation', id), d.signal);
    await d.fence();
    const scope = await d.fence();
    if (!sameLifecycle(context.scope, scope)) lifecycleFailure('The booking context belongs to another sign-in.');
    return context;
  };
  return {
    close: d.close,
    current: d.current,
    read,
    recovery: createPlannerCommandRecovery(repo, d.trip, {
      source: d.source,
      current: d.current,
      bookingLifecycle: true,
    }),
    prepare: async (id: number, action: 'trash' | 'restore') => {
      const context = await observed(id);
      if ((context.state.trashed_at !== null) !== (action === 'restore'))
        lifecycleFailure('This booking changed. Refresh its current Trash state.');
      return createLifecycleForm(d, context, action, (publication: 'direct' | 'propose', operation) => {
        allowLifecycle(context, action, publication);
        return bookingLifecycleIntent.parse({
          format: 'family.booking-lifecycle-intent.v1',
          source_url: d.origin,
          command: {
            format: 'family.booking-lifecycle.v1',
            operation_id: operation,
            reservation_id: context.state.reservation_id,
            scope: context.scope,
            observation: context.observation,
            action,
            publication,
          },
        });
      });
    },
    review: async (data: BookingLifecycleWorkspaceData, id: string) => {
      const q = select(data, id);
      if (!q.can_review) lifecycleFailure('Current Direct Family review permission is required.');
      const context = await observed(d.ids.register('reservation', q.reservation_id));
      if (!context.authority.direct) lifecycleFailure('Current Direct Family review permission is required.');
      return createLifecycleForm(
        d,
        context,
        q.action,
        (decision: { accept: boolean; note: string | null }, operation) => {
          if (decision.accept && context.dependency_blocks[q.action])
            lifecycleFailure('Resolve the linked booking blockers before approving.');
          const { can_review: _permission, ...proposal } = q;
          return bookingLifecycleIntent.parse({
            format: 'family.booking-lifecycle-review-intent.v1',
            source_url: d.origin,
            proposal,
            command: {
              format: 'family.booking-lifecycle-review.v1',
              operation_id: operation,
              scope: context.scope,
              proposal_id: q.id,
              command_sha256: q.command_sha256,
              accept: decision.accept,
              note: decision.note,
            },
          });
        }
      );
    },
    withdraw: (data: BookingLifecycleWorkspaceData, id: string) => withdrawLifecycle(d, select(data, id)),
  };
}
function allowLifecycle(
  context: BookingLifecycleContext,
  action: 'trash' | 'restore',
  publication: 'direct' | 'propose'
) {
  if (!context.authority[publication])
    lifecycleFailure('Current Family permission is required for that publication choice.');
  if (context.dependency_blocks[action]) lifecycleFailure('Resolve the linked booking blockers before this action.');
}

async function withdrawLifecycle(d: Awaited<ReturnType<typeof capture>>, q: LifecycleProposal) {
  await d.fence();
  const snapshot = await bookingLifecycleArchiveSnapshot(d.owner),
    entry = snapshot.entries.find((e) => e.id === q.operation_id);
  if (!entry) lifecycleFailure('Withdraw this proposal from the device retaining its exact original.');
  const original = parseBookingLifecycleRow(entry.row);
  const proof = lifecyclePreviousOutcome(original, entry);
  if (
    !proof ||
    !proof.acknowledgement ||
    !('proposal_id' in proof.acknowledgement) ||
    proof.acknowledgement.proposal_id !== q.id
  )
    lifecycleFailure('The retained receipt belongs to another proposal.');
  if (
    isLifecycleReview(original) ||
    original.command.scope.person_id !== q.author_person_id ||
    original.command.scope.person_id !== (await d.fence()).person_id ||
    original.command.reservation_id !== q.reservation_id ||
    original.command.action !== q.action
  )
    lifecycleFailure('This is not the retained author original.');
  const engine = await createBookingLifecycleRecovery(d.repo, entry.row, {
    owner: d.owner,
    source: d.source,
    signal: d.signal,
  });
  const outcome = await engine.cancel();
  await d.fence();
  if (outcome.status === 'unknown' || outcome.status === 'proposed')
    lifecycleFailure('Withdrawal remains pending. Keep its exact original.');
  await d.refresh();
  return outcome;
}
