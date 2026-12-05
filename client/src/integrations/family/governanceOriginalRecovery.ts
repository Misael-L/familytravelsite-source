import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandPending } from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import {
  checkedGovernanceOriginalOutcome,
  governanceFailure,
  governanceOriginalIdentity,
} from './governanceOriginalDispatch';
import {
  governanceOriginalArchiveSnapshot,
  parseGovernanceOriginalRow,
  saveGovernanceOriginalDecision,
} from './governanceOriginalQueue';
import { familyGovernanceOriginalRepo } from './governanceOriginalTransport';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import { FamilyApiError } from './repository';
type RecoveryOptions = {
  source?: () => string;
  disposed?: () => boolean;
  signal?: AbortSignal;
  owner?: ReturnType<typeof captureWriteSession>;
  auth?: typeof stayAuthIdentity;
};
async function captureGovernanceOriginalRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions
) {
  const row = structuredClone(original),
    p = parseGovernanceOriginalRow(row),
    base = options.owner ?? captureWriteSession(),
    source = options.source ?? getSupabaseUrl,
    origin = source(),
    trip = p.command.scope.trip_id,
    contextOwner = repo.captureContext(trip, { revision: false }),
    layer = repo.getLayer(trip);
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
      repo.getLayer(trip) !== layer ||
      ids.register('trip', trip) !== row.tripId ||
      actor.userId !== p.command.scope.user_id ||
      actor.familyId !== p.command.scope.family_id ||
      actor.personId !== p.command.scope.person_id
    )
      governanceFailure('The original governance account, server or itinerary ended. Nothing was removed.');
  };
  const owner = { ...base, assertCurrent: check };
  let signIn: string | undefined;
  const fence = async (write = false) => {
    check();
    const identity = await (options.auth ?? stayAuthIdentity)();
    check();
    const actor = await repo.session();
    check();
    if (
      identity.user_id !== p.command.scope.user_id ||
      actor.userId !== p.command.scope.user_id ||
      actor.familyId !== p.command.scope.family_id ||
      actor.personId !== p.command.scope.person_id ||
      (signIn !== undefined && signIn !== identity.session_id) ||
      (write && identity.session_id !== p.command.scope.session_id)
    )
      governanceFailure('This original belongs to an earlier sign-in or account. Check or cancel its original.');
    signIn = identity.session_id;
  };
  await fence();
  const snapshot = async () => {
    await fence();
    const state = await governanceOriginalArchiveSnapshot(owner);
    const live = state.rows.find((r) => r.id === row.id),
      archived = state.entries.find((e) => e.id === row.id);
    if (
      (!live && !archived) ||
      (live && governanceOriginalIdentity(live) !== governanceOriginalIdentity(row)) ||
      (archived && governanceOriginalIdentity(archived.row) !== governanceOriginalIdentity(row))
    )
      governanceFailure('The original governance record changed. Nothing was removed.');
    await fence();
    return state;
  };
  return { row, p, trip, owner, fence, snapshot };
}
function verifyGovernanceOriginalRetry(
  result: ReturnType<typeof checkedGovernanceOriginalOutcome>,
  receipt: Awaited<ReturnType<typeof familyGovernanceOriginalRepo.execute>>
) {
  if (
    result.status !== 'committed' ||
    governanceOriginalIdentity(receipt) !== governanceOriginalIdentity(result.acknowledgement)
  )
    governanceFailure('The governance review has no matching durable decision yet. Keep its original.');
}
/** Explicit original recovery, without deciding or withdrawing the proposal. Never rebases or reconstructs an original. */
export async function createGovernanceOriginalRecovery(
  repo: FamilyFrontendRepository,
  original: QueuedMutation,
  options: RecoveryOptions = {}
) {
  const { row, p, trip, owner, fence, snapshot } = await captureGovernanceOriginalRecovery(repo, original, options);
  let flight: { action: string; promise: Promise<ReturnType<typeof checkedGovernanceOriginalOutcome>> } | undefined;
  const run = (action: 'check' | 'retry' | 'cancel') => {
    if (flight) {
      if (flight.action !== action)
        return Promise.reject(
          new FamilyApiError(409, 'governance_unit_busy', 'Wait for the original governance decision.')
        );
      return flight.promise;
    }
    const execute = async () => {
      await fence();
      const release = await acquireQueueLock(owner, 'exclusive', true, options.signal);
      if (!release) governanceFailure('The governance session ended while waiting.');
      try {
        let before = await snapshot(),
          result = checkedGovernanceOriginalOutcome(p, await familyGovernanceOriginalRepo.outcome(p));
        await fence();
        const archived = before.entries.find((e) => e.id === row.id),
          pendingCancel = archived?.state === 'pending';
        const cancellation = action === 'cancel' || (action === 'retry' && pendingCancel);
        if (cancellation && result.status === 'unknown') {
          if (!pendingCancel) await saveGovernanceOriginalDecision(owner, before, row, null);
          before = await snapshot();
          result = checkedGovernanceOriginalOutcome(p, await familyGovernanceOriginalRepo.outcome(p, true));
          await fence();
          if (result.status === 'unknown')
            governanceFailure(
              'Governance cancellation has no final result yet. The original decision remains retained.'
            );
        } else if (result.status === 'unknown' && action === 'retry') {
          if (originalCommandPending(before.meta))
            governanceFailure('Finish the pending cancellation before another original governance attempt.');
          await fence(true);
          if (before.rows.some((r) => r.id !== row.id && creationAffects(r, trip, row.tripId)))
            governanceFailure('Resolve the other original Trip work before retrying this governance.');
          const receipt = await familyGovernanceOriginalRepo.execute(p);
          await fence(true);
          result = checkedGovernanceOriginalOutcome(p, await familyGovernanceOriginalRepo.outcome(p));
          await fence();
          verifyGovernanceOriginalRetry(result, receipt);
        }
        if (result.status !== 'unknown') {
          await saveGovernanceOriginalDecision(owner, before, row, result);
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
