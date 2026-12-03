import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandPending } from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import {
  bookingUnitFailure,
  bookingUnitReviewOriginalIdentity,
  checkedBookingUnitReviewOutcome,
} from './bookingUnitReviewContract';
import {
  bookingUnitReviewArchiveSnapshot,
  parseBookingUnitReviewRow,
  saveBookingUnitReviewDecision,
} from './bookingUnitReviewQueue';
import { familyBookingUnitReviewRepo } from './bookingUnitReviewTransport';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import { FamilyApiError } from './repository';
import { createStayCommandFence } from './stayCommandFence';
type RecoveryOptions = {
  source?: () => string;
  disposed?: () => boolean;
  signal?: AbortSignal;
  owner?: ReturnType<typeof captureWriteSession>;
  auth?: typeof stayAuthIdentity;
};
async function captureBookingUnitReviewRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions
) {
  const row = structuredClone(original),
    p = parseBookingUnitReviewRow(row),
    base = options.owner ?? captureWriteSession(),
    source = options.source ?? getSupabaseUrl,
    origin = source(),
    trip = p.command.scope.trip_id,
    contextOwner = repo.captureContext(trip, { revision: false });
  const actor = await repo.session(),
    ids = (await repo.views()).ids;
  const check = () => {
    base.assertCurrent();
    contextOwner.assertCurrent();
    if (
      options.disposed?.() ||
      options.signal?.aborted ||
      source() !== origin ||
      origin.replace(/\/$/, '') !== p.source_url.replace(/\/$/, '') ||
      isEffectivelyOffline() ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published' ||
      ids.register('trip', trip) !== row.tripId ||
      actor.userId !== p.command.scope.user_id ||
      actor.familyId !== p.command.scope.family_id ||
      actor.personId !== p.command.scope.person_id
    )
      bookingUnitFailure('The original booking account, server or itinerary ended. Nothing was removed.');
  };
  const owner = { ...base, assertCurrent: check };
  const fence = createStayCommandFence(
    p.command.scope,
    repo,
    options.auth ?? stayAuthIdentity,
    check,
    () =>
      new FamilyApiError(
        409,
        'booking_unit_session',
        'This booking belongs to an earlier sign-in or account. Check or cancel its original.'
      )
  );
  await fence();
  const snapshot = async () => {
    await fence();
    const state = await bookingUnitReviewArchiveSnapshot(owner);
    const live = state.rows.find((r) => r.id === row.id),
      archived = state.entries.find((e) => e.id === row.id);
    if (
      (!live && !archived) ||
      (live && bookingUnitReviewOriginalIdentity(live) !== bookingUnitReviewOriginalIdentity(row)) ||
      (archived && bookingUnitReviewOriginalIdentity(archived.row) !== bookingUnitReviewOriginalIdentity(row))
    )
      bookingUnitFailure('The original booking record changed. Nothing was removed.');
    await fence();
    return state;
  };
  return { row, p, trip, owner, fence, snapshot };
}
function verifyBookingUnitReviewRetry(
  result: ReturnType<typeof checkedBookingUnitReviewOutcome>,
  receipt: Awaited<ReturnType<typeof familyBookingUnitReviewRepo.execute>>
) {
  if (
    result.status !== 'committed' ||
    bookingUnitReviewOriginalIdentity(receipt) !== bookingUnitReviewOriginalIdentity(result.acknowledgement)
  )
    bookingUnitFailure('The booking review has no matching durable decision yet. Keep its original.');
}
/** Explicit original recovery, without deciding or withdrawing the proposal. Never rebases or reconstructs an original. */
export async function createBookingUnitReviewRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions = {}
) {
  const { row, p, trip, owner, fence, snapshot } = await captureBookingUnitReviewRecovery(repo, original, options);
  let flight: { action: string; promise: Promise<ReturnType<typeof checkedBookingUnitReviewOutcome>> } | undefined;
  const run = (action: 'check' | 'retry' | 'cancel') => {
    if (flight) {
      if (flight.action !== action)
        return Promise.reject(new FamilyApiError(409, 'booking_unit_busy', 'Wait for the original booking decision.'));
      return flight.promise;
    }
    const execute = async () => {
      await fence();
      const release = await acquireQueueLock(owner, 'exclusive', true, options.signal);
      if (!release) bookingUnitFailure('The booking session ended while waiting.');
      try {
        let before = await snapshot(),
          result = checkedBookingUnitReviewOutcome(p, await familyBookingUnitReviewRepo.outcome(p));
        await fence();
        const archived = before.entries.find((e) => e.id === row.id),
          pendingCancel = archived?.state === 'pending';
        const cancellation = action === 'cancel' || (action === 'retry' && pendingCancel);
        if (cancellation && result.status === 'unknown') {
          if (!pendingCancel) await saveBookingUnitReviewDecision(owner, before, row, null);
          before = await snapshot();
          result = checkedBookingUnitReviewOutcome(p, await familyBookingUnitReviewRepo.outcome(p, true));
          await fence();
          if (result.status === 'unknown')
            bookingUnitFailure('Review cancellation has no final result yet. The original decision remains retained.');
        } else if (result.status === 'unknown' && action === 'retry') {
          if (originalCommandPending(before.meta))
            bookingUnitFailure('Finish the pending cancellation before another original review.');
          await fence(true);
          if (before.rows.some((r) => r.id !== row.id && creationAffects(r, trip, row.tripId)))
            bookingUnitFailure('Resolve the other original Trip work before retrying this booking.');
          const receipt = await familyBookingUnitReviewRepo.execute(p);
          await fence(true);
          result = checkedBookingUnitReviewOutcome(p, await familyBookingUnitReviewRepo.outcome(p));
          await fence();
          verifyBookingUnitReviewRetry(result, receipt);
        }
        if (result.status !== 'unknown') {
          await saveBookingUnitReviewDecision(owner, before, row, result);
          await fence();
        }
        return result;
      } finally {
        release();
      }
    };
    const promise = Promise.resolve().then(execute),
      slot = { action, promise };
    flight = slot;
    const clear = () => {
      if (flight === slot) flight = undefined;
    };
    void promise.then(clear, clear);
    return promise;
  };
  return { check: () => run('check'), retry: () => run('retry'), cancel: () => run('cancel') };
}
