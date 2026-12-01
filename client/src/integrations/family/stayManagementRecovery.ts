import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandPending } from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import { FamilyApiError } from './repository';
import { createStayCommandFence } from './stayCommandFence';
import { checkedStayOutcome, isStayReview, stayOriginalIdentity, stayProtocolFailure } from './stayManagementProtocol';
import {
  parseStayManagementRow,
  saveStayManagementDecision,
  stayManagementArchiveSnapshot,
} from './stayManagementQueue';
import { familyStayManagementRepo } from './stayManagementTransport';
type RecoveryOptions = {
  source?: () => string;
  disposed?: () => boolean;
  signal?: AbortSignal;
  owner?: ReturnType<typeof captureWriteSession>;
  auth?: typeof stayAuthIdentity;
};
async function captureStayRecovery(repo: FamilyFrontendRepository, original: QueuedMutation, options: RecoveryOptions) {
  const row = structuredClone(original),
    p = parseStayManagementRow(row),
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
      stayProtocolFailure('The original lodging account, server or itinerary ended. Nothing was removed.');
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
        'stay_management_session',
        'This lodging belongs to an earlier sign-in or account. Check or cancel its original.'
      )
  );
  await fence();
  const snapshot = async () => {
    await fence();
    const state = await stayManagementArchiveSnapshot(owner);
    const live = state.rows.find((r) => r.id === row.id),
      archived = state.entries.find((e) => e.id === row.id);
    if (
      (!live && !archived) ||
      (live && stayOriginalIdentity(live) !== stayOriginalIdentity(row)) ||
      (archived && stayOriginalIdentity(archived.row) !== stayOriginalIdentity(row))
    )
      stayProtocolFailure('The original lodging record changed. Nothing was removed.');
    await fence();
    return state;
  };
  return { row, p, trip, owner, fence, snapshot };
}
function verifyStayRetry(
  p: ReturnType<typeof parseStayManagementRow>,
  result: ReturnType<typeof checkedStayOutcome>,
  receipt: Awaited<ReturnType<typeof familyStayManagementRepo.execute>>
) {
  // A proposal may have been reviewed meanwhile. Its submission receipt remains historical.
  if (
    result.status === 'unknown' ||
    (isStayReview(p) && result.status !== 'committed') ||
    (result.status === receipt.status && stayOriginalIdentity(receipt) !== stayOriginalIdentity(result.acknowledgement))
  )
    stayProtocolFailure('The lodging has no matching durable decision yet. Keep its original.');
}
/** Explicit original recovery, including proposal withdrawal. Never rebases or reconstructs an original. */
export async function createStayManagementRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions = {}
) {
  const { row, p, trip, owner, fence, snapshot } = await captureStayRecovery(repo, original, options);
  let flight: { action: string; promise: Promise<ReturnType<typeof checkedStayOutcome>> } | undefined;
  const run = (action: 'check' | 'retry' | 'cancel') => {
    if (flight) {
      if (flight.action !== action)
        return Promise.reject(
          new FamilyApiError(409, 'stay_management_busy', 'Wait for the original lodging decision.')
        );
      return flight.promise;
    }
    const execute = async () => {
      await fence();
      const release = await acquireQueueLock(owner, 'exclusive', true, options.signal);
      if (!release) stayProtocolFailure('The lodging session ended while waiting.');
      try {
        let before = await snapshot(),
          result = checkedStayOutcome(p, await familyStayManagementRepo.outcome(p));
        await fence();
        const archived = before.entries.find((e) => e.id === row.id),
          pendingCancel = archived?.state === 'pending';
        const cancellation = action === 'cancel' || (action === 'retry' && pendingCancel);
        if (cancellation && (result.status === 'unknown' || result.status === 'proposed')) {
          if (!pendingCancel) await saveStayManagementDecision(owner, before, row, null);
          before = await snapshot();
          result = checkedStayOutcome(p, await familyStayManagementRepo.outcome(p, true));
          await fence();
          if (result.status === 'unknown' || result.status === 'proposed')
            stayProtocolFailure('Withdrawal has no final result yet. The original decision remains retained.');
        } else if (result.status === 'unknown' && action === 'retry') {
          if (originalCommandPending(before.meta))
            stayProtocolFailure('Finish the pending cancellation before another original save.');
          await fence(true);
          if (before.rows.some((r) => r.id !== row.id && creationAffects(r, trip, row.tripId)))
            stayProtocolFailure('Resolve the other original Trip work before retrying this lodging.');
          const receipt = await familyStayManagementRepo.execute(p);
          await fence(true);
          result = checkedStayOutcome(p, await familyStayManagementRepo.outcome(p));
          await fence();
          verifyStayRetry(p, result, receipt);
        }
        if (result.status !== 'unknown') {
          await saveStayManagementDecision(owner, before, row, result);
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
