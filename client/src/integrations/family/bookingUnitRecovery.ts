import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandPending } from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitFailure, bookingUnitOriginalIdentity, checkedBookingUnitOutcome } from './bookingUnitProtocol';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow, saveBookingUnitDecision } from './bookingUnitQueue';
import { familyBookingUnitRepo } from './bookingUnitTransport';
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
async function captureBookingUnitRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions
) {
  const row = structuredClone(original),
    p = parseBookingUnitRow(row),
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
    const state = await bookingUnitArchiveSnapshot(owner);
    const live = state.rows.find((r) => r.id === row.id),
      archived = state.entries.find((e) => e.id === row.id);
    if (
      (!live && !archived) ||
      (live && bookingUnitOriginalIdentity(live) !== bookingUnitOriginalIdentity(row)) ||
      (archived && bookingUnitOriginalIdentity(archived.row) !== bookingUnitOriginalIdentity(row))
    )
      bookingUnitFailure('The original booking record changed. Nothing was removed.');
    await fence();
    return state;
  };
  return { row, p, trip, owner, fence, snapshot };
}
function verifyBookingUnitRetry(
  result: ReturnType<typeof checkedBookingUnitOutcome>,
  receipt: Awaited<ReturnType<typeof familyBookingUnitRepo.execute>>
) {
  // A proposal may have been reviewed meanwhile. Its submission receipt remains historical.
  if (
    result.status === 'unknown' ||
    (receipt.status === 'committed' && result.status !== 'committed') ||
    (result.status === receipt.status &&
      bookingUnitOriginalIdentity(receipt) !== bookingUnitOriginalIdentity(result.acknowledgement))
  )
    bookingUnitFailure('The booking has no matching durable decision yet. Keep its original.');
}
/** Explicit original recovery, including proposal withdrawal. Never rebases or reconstructs an original. */
export async function createBookingUnitRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions = {}
) {
  const { row, p, trip, owner, fence, snapshot } = await captureBookingUnitRecovery(repo, original, options);
  let flight: { action: string; promise: Promise<ReturnType<typeof checkedBookingUnitOutcome>> } | undefined;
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
          result = checkedBookingUnitOutcome(p, await familyBookingUnitRepo.outcome(p));
        await fence();
        const archived = before.entries.find((e) => e.id === row.id),
          pendingCancel = archived?.state === 'pending';
        const cancellation = action === 'cancel' || (action === 'retry' && pendingCancel);
        if (cancellation && (result.status === 'unknown' || result.status === 'proposed')) {
          if (!pendingCancel) await saveBookingUnitDecision(owner, before, row, null);
          before = await snapshot();
          result = checkedBookingUnitOutcome(p, await familyBookingUnitRepo.outcome(p, true));
          await fence();
          if (result.status === 'unknown' || result.status === 'proposed')
            bookingUnitFailure('Withdrawal has no final result yet. The original decision remains retained.');
        } else if (result.status === 'unknown' && action === 'retry') {
          if (originalCommandPending(before.meta))
            bookingUnitFailure('Finish the pending cancellation before another original save.');
          await fence(true);
          if (before.rows.some((r) => r.id !== row.id && creationAffects(r, trip, row.tripId)))
            bookingUnitFailure('Resolve the other original Trip work before retrying this booking.');
          const receipt = await familyBookingUnitRepo.execute(p);
          await fence(true);
          result = checkedBookingUnitOutcome(p, await familyBookingUnitRepo.outcome(p));
          await fence();
          verifyBookingUnitRetry(result, receipt);
        }
        if (result.status !== 'unknown') {
          await saveBookingUnitDecision(owner, before, row, result);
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
