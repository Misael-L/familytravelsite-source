import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { prepareBookingReviewIntent } from './bookingReviewIntent';
import { checkBookingReviewScope, type BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import type { BookingUnitReviewIntent } from './bookingUnitReviewContract';
import { retainBookingUnitReview } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { familyBookingUnitReviewRepo } from './bookingUnitReviewTransport';
import {
  bookingUnitGeneration,
  bookingUnitOriginal as bookingUnitIntent,
  type BookingUnitOriginal as BookingUnitIntent,
} from './bookingUnitVersions';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
type Lifetime = {
  qualified?: boolean;
  requireNativeControls?: boolean;
  ordinary?: boolean;
  timed?: boolean;
  hotel?: boolean;
  conversion?: boolean;
  source?: () => string;
  disposed?: () => boolean;
  auth?: typeof stayAuthIdentity;
};
type Refresh = (trip: string) => Promise<void>;
export type BookingReviewWorkspacePort = ReturnType<typeof createBookingReviewWorkspacePort>;
export type BookingReviewWorkspaceSession = Awaited<ReturnType<BookingReviewWorkspacePort['open']>>;
export type BookingReviewForm = ReturnType<BookingReviewWorkspaceSession['review']>;
/** Candidate only. The same port owns both desktop and phone review controls. */
export function createBookingReviewWorkspacePort(
  repo: FamilyFrontendRepository,
  refresh: Refresh,
  lifetime: Lifetime = {}
) {
  let epoch = 0;
  const sessions = new Set<() => void>();
  return {
    reset: () => {
      epoch++;
      for (const close of sessions) close();
      sessions.clear();
    },
    open: (tripId: string | number) => {
      const generation = epoch;
      return openBookingReviewWorkspace(repo, refresh, lifetime, tripId, {
        current: () => generation === epoch,
        add: (close) => sessions.add(close),
        remove: (close) => sessions.delete(close),
      });
    },
  };
}
type Registration = { current: () => boolean; add: (close: () => void) => void; remove: (close: () => void) => void };
async function captureReviewWorkspace(
  repo: FamilyFrontendRepository,
  lifetime: Lifetime,
  tripId: string | number,
  registration: Registration
) {
  if (lifetime.qualified !== true) bookingUnitFailure('Booking proposal review is not admitted in this session.');
  const base = captureWriteSession(),
    source = lifetime.source ?? getSupabaseUrl,
    origin = source(),
    abort = new AbortController();
  const openingTrip = useTripStore.getState().trip?.id,
    initial = repo.captureContext(undefined, { revision: false });
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(tripId),
    context = repo.captureContext(trip, { revision: false });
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
      String(openingTrip) !== String(ids.register('trip', trip))
    )
      bookingUnitFailure('This booking review session ended. Original work remains retained.');
  };
  const online = () => {
    if (isEffectivelyOffline())
      throw new FamilyApiError(
        503,
        'booking_review_offline',
        'Reconnect to review or withdraw a booking proposal. Your original work is kept.'
      );
  };
  try {
    check();
    online();
    const first = await familyBookingUnitReviewRepo.view(
      trip,
      lifetime.ordinary,
      lifetime.timed,
      lifetime.hotel,
      lifetime.conversion
    );
    check();
    if (lifetime.requireNativeControls && first.native_controls !== true)
      bookingUnitFailure('This server has not admitted complete booking review. Your original work is kept.');
    if (
      first.scope.trip_id !== trip ||
      first.scope.user_id !== actor.userId ||
      first.scope.family_id !== actor.familyId ||
      first.scope.person_id !== actor.personId
    )
      bookingUnitFailure('The booking proposal view belongs to another account.');
    const privateFence = createStayCommandFence(
      first.scope,
      repo,
      lifetime.auth ?? stayAuthIdentity,
      check,
      () => new FamilyApiError(409, 'booking_review_session', 'The original booking review sign-in changed.')
    );
    const fence = async (write = false) => {
      online();
      return privateFence(write);
    };
    await fence(true);
    return { first, fence, close, check, owner: { ...base, assertCurrent: check }, ids, trip, source, origin, abort };
  } catch (error) {
    close();
    throw error;
  }
}
async function openBookingReviewWorkspace(
  repo: FamilyFrontendRepository,
  refresh: Refresh,
  lifetime: Lifetime,
  tripId: string | number,
  registration: Registration
) {
  const captured = await captureReviewWorkspace(repo, lifetime, tripId, registration);
  const { first, fence, close, check, owner, ids, trip, source, origin, abort } = captured;
  const views = new WeakMap<object, string>();
  views.set(first, bookingUnitOriginalIdentity(first));
  const read = async () => {
    await fence();
    const value = checkBookingReviewScope(
      await familyBookingUnitReviewRepo.view(
        trip,
        lifetime.ordinary,
        lifetime.timed,
        lifetime.hotel,
        lifetime.conversion
      ),
      first.scope
    );
    await fence();
    views.set(value, bookingUnitOriginalIdentity(value));
    return value;
  };
  const refreshed = async () => {
    await fence();
    try {
      await refresh(trip);
    } catch {
      await fence();
      bookingUnitFailure('The original decision is confirmed. Retry its unchanged original to refresh the Trip.');
    }
    await fence();
    return read();
  };
  const select = (view: BookingReviewWorkspaceView, id: string) => {
    check();
    if (views.get(view) !== bookingUnitOriginalIdentity(view))
      bookingUnitFailure('Use the complete original proposal view.');
    const q = view.proposals.find((p) => p.id === id);
    if (!q) bookingUnitFailure('The submitted proposal is unavailable.');
    return structuredClone(q);
  };
  const current = () => {
    try {
      check();
      return true;
    } catch {
      return false;
    }
  };
  const dependencies = { repo, owner, source, lifetime, signal: abort.signal, fence, refreshed };
  return {
    close,
    current,
    read,
    initial: first,
    refresh: refreshed,
    recovery: createPlannerCommandRecovery(repo, trip, { source, current }),
    retained: () => hasRetainedReviewWork(owner, fence, trip, ids.register('trip', trip)),
    review: (view: BookingReviewWorkspaceView, id: string) => {
      const q = select(view, id);
      if (!q.can_review) bookingUnitFailure('Current Direct Family review authority is required.');
      return reviewForm(dependencies, q, first.scope, origin);
    },
    withdraw: (view: BookingReviewWorkspaceView, id: string) =>
      withdrawProposal(dependencies, select(view, id), ids.register('trip', trip), origin),
  };
}
async function hasRetainedReviewWork(
  owner: ReturnType<typeof captureWriteSession>,
  fence: () => Promise<unknown>,
  trip: string,
  native: number
) {
  await fence();
  const rows = await owner.db.mutationQueue.toArray(),
    meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  owner.assertCurrent();
  const domains = originalCommandDomains(meta);
  return (
    domains === null ||
    rows.some((row) => creationAffects(row, trip, native)) ||
    Object.values(domains).some((entries) =>
      entries.some((e) => e.state === 'pending' && creationAffects(e.row, trip, native))
    )
  );
}
async function withdrawProposal(
  d: SessionDependencies,
  q: BookingReviewWorkspaceView['proposals'][number],
  native: number,
  origin: string
) {
  if (!q.own_original) bookingUnitFailure('Only the exact author may withdraw this proposal.');
  await d.fence();
  const p = bookingUnitIntent.parse({
    format: `family.booking-unit-intent.v${bookingUnitGeneration(q.own_original)}`,
    source_url: origin,
    command: q.own_original,
  });
  const row = await authorOriginal(d.owner, p, native);
  await d.fence();
  const recovery = await createBookingUnitRecovery(d.repo, row, {
    owner: d.owner,
    source: d.source,
    auth: d.lifetime.auth,
    signal: d.signal,
  });
  const result = await recovery.cancel();
  await d.fence();
  if (result.status === 'unknown' || result.status === 'proposed')
    bookingUnitFailure('Withdrawal remains unresolved. Its exact original is retained.');
  return {
    status:
      result.status === 'cancelled'
        ? 'withdrawn'
        : result.status === 'committed'
          ? 'already_published'
          : 'already_rejected',
    data: await d.refreshed(),
  };
}
type SessionDependencies = {
  repo: FamilyFrontendRepository;
  owner: ReturnType<typeof captureWriteSession>;
  source: () => string;
  lifetime: Lifetime;
  signal: AbortSignal;
  fence: (write?: boolean) => Promise<unknown>;
  refreshed: () => Promise<BookingReviewWorkspaceView>;
};
function reviewForm(
  d: SessionDependencies,
  q: BookingReviewWorkspaceView['proposals'][number],
  scope: BookingReviewWorkspaceView['scope'],
  origin: string
) {
  const abort = new AbortController();
  let flight: Promise<Awaited<ReturnType<typeof finish>>> | undefined;
  let original: BookingUnitReviewIntent | undefined, row: QueuedMutation | undefined;
  const check = () => {
    d.owner.assertCurrent();
    if (abort.signal.aborted || d.signal.aborted)
      bookingUnitFailure('This original review form ended. Its work remains retained.');
  };
  const owner = { ...d.owner, assertCurrent: check };
  const recovery = async () => {
    check();
    if (!row) bookingUnitFailure('Submit an explicit review decision first.');
    return createBookingUnitReviewRecovery(d.repo, row, {
      owner,
      source: d.source,
      auth: d.lifetime.auth,
      signal: abort.signal,
    });
  };
  const finish = async (result: Awaited<ReturnType<Awaited<ReturnType<typeof recovery>>['retry']>>) => {
    check();
    await d.fence();
    if (result.status === 'unknown')
      bookingUnitFailure('This review is unresolved. Retry its unchanged original or explicitly cancel the attempt.');
    const data = await d.refreshed();
    check();
    return {
      status: result.status === 'committed' ? (original.command.accept ? 'approved' : 'rejected') : result.status,
      data,
    };
  };
  return {
    close: () => abort.abort(),
    submit: async (decision: { accept: boolean; note: string | null }) => {
      check();
      await d.fence();
      const p = prepareBookingReviewIntent(
        q,
        scope,
        origin,
        original?.command.operation_id ?? crypto.randomUUID(),
        decision
      );
      if (original && bookingUnitOriginalIdentity(original) !== bookingUnitOriginalIdentity(p))
        bookingUnitFailure('Retry the original review decision and note unchanged.');
      original ??= p;
      if (flight !== undefined) return flight;
      const execute = async () => {
        row ??= await retainBookingUnitReview(owner, original, Number(useTripStore.getState().trip.id));
        check();
        return finish(await (await recovery()).retry());
      };
      flight = execute();
      try {
        return await flight;
      } finally {
        flight = undefined;
      }
    },
    cancel: async () => {
      check();
      if (flight !== undefined) bookingUnitFailure('Wait for the original review attempt before cancellation.');
      await d.fence();
      return finish(await (await recovery()).cancel());
    },
  };
}
async function authorOriginal(owner: ReturnType<typeof captureWriteSession>, p: BookingUnitIntent, native: number) {
  const snapshot = await bookingUnitArchiveSnapshot(owner),
    id = p.command.operation_id;
  const row = snapshot.rows.find((r) => r.id === id) ?? snapshot.entries.find((e) => e.id === id)?.row;
  if (row) {
    if (bookingUnitOriginalIdentity(parseBookingUnitRow(row)) !== bookingUnitOriginalIdentity(p))
      bookingUnitFailure('The retained author original changed. Nothing was removed.');
    return row;
  }
  return retainBookingUnit(owner, p, native);
}
