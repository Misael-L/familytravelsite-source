import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandPending } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import {
  checkedLifecycleOutcome,
  lifecycleFailure,
  sameLifecycle,
  type BookingLifecycleOutcome,
} from './bookingLifecycleContract';
import {
  assertLifecycleDecisionTransition,
  bookingLifecycleArchiveSnapshot,
  parseBookingLifecycleRow,
  saveBookingLifecycleDecision,
} from './bookingLifecycleQueue';
import { familyBookingLifecycleRepo } from './bookingLifecycleTransport';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
type Options = {
  source?: () => string;
  disposed?: () => boolean;
  signal?: AbortSignal;
  owner?: ReturnType<typeof captureWriteSession>;
  auth?: typeof stayAuthIdentity;
};
/** No rebasing, generic replay or optimistic removal. Terminal proofs persist before any caller refresh. */
async function captureLifecycleRecovery(repo: FamilyFrontendRepository, original: QueuedMutation, options: Options) {
  const row = structuredClone(original),
    p = parseBookingLifecycleRow(row),
    trip = p.command.scope.trip_id,
    base = options.owner ?? captureWriteSession(),
    source = options.source ?? getSupabaseUrl,
    origin = source(),
    openingTrip = useTripStore.getState().trip?.id,
    context = repo.captureContext(trip, { revision: false });
  const checkBase = () => {
    base.assertCurrent();
    context.assertCurrent();
    if (
      options.disposed?.() ||
      options.signal?.aborted ||
      source() !== origin ||
      isEffectivelyOffline() ||
      useTripStore.getState().trip?.id !== openingTrip ||
      origin.replace(/\/$/, '') !== p.source_url.replace(/\/$/, '')
    )
      lifecycleFailure('The original booking recovery view, account or server ended. Nothing was removed.');
  };
  checkBase();
  const actor = await repo.session();
  checkBase();
  const ids = (await repo.views()).ids;
  checkBase();
  const check = () => {
    checkBase();
    if (
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published' ||
      ids.register('trip', trip) !== row.tripId ||
      (openingTrip !== undefined && String(openingTrip) !== String(row.tripId)) ||
      actor.userId !== p.command.scope.user_id ||
      actor.familyId !== p.command.scope.family_id ||
      actor.personId !== p.command.scope.person_id
    )
      lifecycleFailure('The original lifecycle actor or published Trip changed. Nothing was removed.');
  };
  const owner = {
    ...base,
    assertCurrent: check,
    current: () => {
      try {
        check();
        return true;
      } catch {
        return false;
      }
    },
  };
  const fence = createStayCommandFence(
    p.command.scope,
    repo,
    options.auth ?? stayAuthIdentity,
    check,
    () =>
      new FamilyApiError(
        409,
        'booking_lifecycle_session',
        'This original belongs to an earlier sign-in. Inspect or cancel it.'
      )
  );
  await fence();
  const snapshot = async () => {
    await fence();
    const state = await bookingLifecycleArchiveSnapshot(owner),
      live = state.rows.find((r) => r.id === row.id),
      archived = state.entries.find((e) => e.id === row.id);
    if ((!live && !archived) || (live && !sameLifecycle(live, row)) || (archived && !sameLifecycle(archived.row, row)))
      lifecycleFailure('The retained original changed. Nothing was removed.');
    await fence();
    return state;
  };
  const assertSnapshot = async (before: Awaited<ReturnType<typeof snapshot>>) => {
    const now = await snapshot();
    if (!sameLifecycle(now.rows, before.rows) || !sameLifecycle(now.meta, before.meta))
      lifecycleFailure('The retained queue or journal changed before dispatch. Nothing was sent or removed.');
  };
  return { row, p, trip, owner, fence, snapshot, assertSnapshot };
}
type RecoveryAction = 'check' | 'retry' | 'cancel';
const cancellationRequested = (action: RecoveryAction, armed: boolean) =>
  action === 'cancel' || (action === 'retry' && armed);
const retainResult = (action: RecoveryAction, armed: boolean, result: BookingLifecycleOutcome) =>
  result.status !== 'unknown' && !(armed && action === 'check' && result.status === 'proposed');
function verifyDispatch(
  result: BookingLifecycleOutcome,
  receipt: Awaited<ReturnType<typeof familyBookingLifecycleRepo.execute>>
) {
  const proposed = receipt.format === 'family.booking-lifecycle-receipt.v1' && receipt.status === 'proposed';
  if (
    result.status === 'unknown' ||
    (proposed
      ? !result.acknowledgement || result.acknowledgement.proposal_id !== receipt.proposal_id
      : result.status !== 'committed' || !sameLifecycle(receipt, result.acknowledgement))
  )
    lifecycleFailure('The original dispatch has no matching durable reply. Keep the exact original.');
}
/** Explicit original recovery; capture and actions have separate lifetime/ownership checks. */
export async function createBookingLifecycleRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: Options = {}
) {
  const { row, p, trip, owner, fence, snapshot, assertSnapshot } = await captureLifecycleRecovery(
    repo,
    original,
    options
  );
  let flight: { action: string; promise: Promise<BookingLifecycleOutcome> } | undefined;
  const run = (action: 'check' | 'retry' | 'cancel') => {
    if (flight)
      return flight.action === action
        ? flight.promise
        : Promise.reject(
            new FamilyApiError(409, 'booking_lifecycle_busy', 'Wait for the original lifecycle decision.')
          );
    const execute = async () => {
      await fence();
      const release = await acquireQueueLock(owner, 'exclusive', true, options.signal);
      if (!release) lifecycleFailure('The original recovery ended while waiting for the queue lock.');
      try {
        let before = await snapshot(),
          result = checkedLifecycleOutcome(p, await familyBookingLifecycleRepo.outcome(p, false, options.signal));
        await fence();
        await assertSnapshot(before);
        const archived = before.entries.find((e) => e.id === row.id),
          armed = archived?.state === 'pending';
        assertLifecycleDecisionTransition(p, archived, result);
        const unresolved = result.status === 'unknown' || result.status === 'proposed';
        if (cancellationRequested(action, armed) && unresolved) {
          if (!armed) await saveBookingLifecycleDecision(owner, before, row, null);
          before = await snapshot();
          result = checkedLifecycleOutcome(p, await familyBookingLifecycleRepo.outcome(p, true, options.signal));
          await fence();
          if (result.status === 'unknown' || result.status === 'proposed')
            lifecycleFailure('Cancellation has no final reply yet. Its original remains retained.');
        } else if (action === 'retry' && result.status === 'unknown') {
          if (
            originalCommandPending(before.meta) ||
            before.rows.some((r) => r.id !== row.id && creationAffects(r, trip, row.tripId))
          )
            lifecycleFailure('Resolve the other retained Trip work or cancellation before retrying.');
          await fence(true);
          await assertSnapshot(before);
          const receipt = await familyBookingLifecycleRepo.execute(p, options.signal);
          await fence(true);
          result = checkedLifecycleOutcome(p, await familyBookingLifecycleRepo.outcome(p, false, options.signal));
          await fence();
          verifyDispatch(result, receipt);
        }
        // A read-only check must not disarm an already requested proposal withdrawal.
        if (retainResult(action, armed, result)) {
          await saveBookingLifecycleDecision(owner, before, row, result);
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
