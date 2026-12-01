import { originalCommandPending } from '../../db/originalCommandArchive';
import type { QueuedMutation } from '../../db/offlineDb';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingCreationOutcome } from './bookingCreationContract';
import { bookingArchiveSnapshot, bookingOriginalIdentity, parseBookingOriginal, saveBookingDecision } from './bookingCreationQueue';
import { familyBookingCreationRepo } from './bookingCreationTransport';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

type Options = {
  source?: () => string;
  disposed?: () => boolean;
  signal?: AbortSignal;
  owner?: ReturnType<typeof captureWriteSession>;
};
function refused(message: string): never { throw new FamilyApiError(409, 'booking_recovery_changed', message); }
/** Explicit original-operation recovery. A new login can inspect/cancel, never execute an old login's command. */
export async function createBookingCreationRecovery(repo: FamilyFrontendRepository, original: QueuedMutation, options: Options = {}) {
  const row = structuredClone(original), p = parseBookingOriginal(row), base = options.owner ?? captureWriteSession();
  const source = options.source ?? getSupabaseUrl, capturedSource = source(),
    session = await repo.session(), ids = (await repo.views()).ids, trip = p.command.scope.trip_id;
  const contextOwner = repo.captureContext(trip, { revision: false });
  const assertCurrent = () => {
    base.assertCurrent(); contextOwner.assertCurrent();
    if (options.disposed?.() || options.signal?.aborted || isEffectivelyOffline() || source() !== capturedSource)
      refused('The original booking context ended. Nothing was removed.');
  };
  const owner = { ...base, assertCurrent, current: () => {
    try { assertCurrent(); return true; } catch { return false; }
  } };
  const fence = async () => {
    owner.assertCurrent();
    const now = await repo.session();
    if (options.disposed?.() || options.signal?.aborted || isEffectivelyOffline() || source() !== capturedSource ||
      capturedSource.replace(/\/$/, '') !== p.source_url.replace(/\/$/, '') || ids !== (await repo.views()).ids ||
      session.userId !== now.userId || session.familyId !== now.familyId || session.personId !== now.personId ||
      now.userId !== p.command.scope.user_id || now.familyId !== p.command.scope.family_id || now.personId !== p.command.scope.person_id ||
      repo.getLayer(trip) !== 'published' || ids.register('trip', trip) !== row.tripId)
      refused('The original booking account, server or Trip changed. Nothing was removed.');
    owner.assertCurrent();
  };
  await fence();
  const snapshot = async () => {
    await fence();
    const state = await bookingArchiveSnapshot(owner);
    const live = state.rows.find((r) => r.id === row.id), archived = state.entries.find((e) => e.id === row.id);
    if ((!live && !archived) || (live && bookingOriginalIdentity(live) !== bookingOriginalIdentity(row)) ||
      (archived && bookingOriginalIdentity(archived.row) !== bookingOriginalIdentity(row)))
      refused('The original booking work changed. Nothing was removed.');
    await fence();
    return state;
  };
  const checked = (value: unknown) => {
    const result = bookingCreationOutcome.parse(value), scope = result.current_scope;
    if (result.operation_id !== row.id || result.trip_id !== trip || result.reservation_id !== p.command.reservation_id ||
      scope.user_id !== p.command.scope.user_id || scope.family_id !== p.command.scope.family_id || scope.person_id !== p.command.scope.person_id)
      refused('The booking result belongs to another original operation.');
    return result;
  };
  const run = async (action: 'check' | 'retry' | 'cancel') => {
    await fence();
    const release = await acquireQueueLock(owner, 'exclusive', true, options.signal);
    if (!release) refused('The original booking session ended while waiting.');
    try {
      let before = await snapshot();
      let result = checked(await familyBookingCreationRepo.outcome(p));
      await fence();
      const archived = before.entries.find((e) => e.id === row.id);
      if (archived && archived.state !== 'pending' && archived.state !== result.status)
        refused('The server result differs from the retained decision. Nothing was removed.');
      if (result.status === 'unknown' && action === 'cancel') {
        if (!archived) await saveBookingDecision(owner, before, row, null);
        before = await snapshot();
        result = checked(await familyBookingCreationRepo.cancel(p));
        await fence();
        if (result.status === 'unknown') refused('Cancellation has no terminal result yet. Keep the original work.');
      } else if (result.status === 'unknown' && action === 'retry') {
        if (originalCommandPending(before.meta))
          refused('A cancellation is pending. Check or finish that decision before retrying.');
        if (result.current_scope.session_id !== p.command.scope.session_id)
          refused('This booking belongs to an earlier sign-in. It can be checked or cancelled, not sent by this sign-in.');
        if (before.rows.some((r) => r.id !== row.id && creationAffects(r, trip, row.tripId)))
          refused('Resolve the other original Trip work before retrying this booking.');
        await fence();
        const receipt = await familyBookingCreationRepo.create(p);
        await fence();
        result = checked(await familyBookingCreationRepo.outcome(p));
        await fence();
        if (result.status !== 'committed' || bookingOriginalIdentity(receipt) !== bookingOriginalIdentity(result.acknowledgement))
          refused('The booking has no matching committed result yet. Keep the original work.');
      }
      if (result.status !== 'unknown') {
        await saveBookingDecision(owner, before, row, result);
        await fence();
      }
      return result;
    } finally { release(); }
  };
  return { check: () => run('check'), retry: () => run('retry'), cancel: () => run('cancel') };
}
