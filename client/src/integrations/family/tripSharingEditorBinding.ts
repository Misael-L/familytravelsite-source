import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { useTripStore } from '../../store/tripStore';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripSharingWorkspace } from './authenticatedTripSharingWorkspace';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import type { TripLinkPurpose } from './tripLinkLifecycleContract';
import { checkedTripSharingEntry, readTripSharingJournal, withdrawPreparedTripSharing } from './tripSharingJournal';
import { tripSharingFailure } from './tripSharingOriginal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
/** One private editor owns all awaits and local originals; closing it cannot publish a late reply. */
export async function tripSharingEditorBinding(
  repo: FamilyFrontendRepository,
  selector: number,
  live: () => boolean,
  purpose: TripLinkPurpose = 'public_read'
) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = getSupabaseUrl(),
    selected = useTripStore.getState().trip?.id;
  const base = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (!live() || isNativeApp() || getSupabaseUrl() !== origin || useTripStore.getState().trip?.id !== selected)
      throw tripSharingFailure();
  };
  base();
  const trip = await repo.tripUuid(selector);
  base();
  const ids = (await repo.views()).ids;
  base();
  const context = repo.captureContext(trip, { revision: false });
  const check = () => {
    base();
    context.assertCurrent();
    if (repo.knownViews()?.ids !== ids || ids.uuid('trip', selector) !== trip || repo.getLayer(trip) !== 'published')
      throw tripSharingFailure();
  };
  const current = () => {
    try {
      check();
      return true;
    } catch {
      return false;
    }
  };
  const read = async () => {
    check();
    const journal = await readTripSharingJournal(owner);
    check();
    return journal.entries
      .filter((e) => {
        if (checkedTripSharingEntry(e).original.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== selector) throw tripSharingFailure();
        return true;
      })
      .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
  };
  const load = async () => {
    check();
    const value = await (await open()).observeLink(purpose);
    check();
    return value;
  };
  const open = () =>
    createAuthenticatedTripSharingWorkspace(
      repo,
      { source: () => origin, disposed: () => !current(), canDispatch: tripSharingCommandsQualified },
      trip
    );
  const confirm = async (e: OriginalCommandEntry) => {
    check();
    if (checkedTripSharingEntry(e).phase !== 'committed') throw tripSharingFailure();
    check();
    return load();
  };
  const withdraw = async (e: OriginalCommandEntry) => {
    const release = await acquireLocalOriginalLock(owner);
    try {
      check();
      if (!release) throw tripSharingFailure();
      return await withdrawPreparedTripSharing(owner, e);
    } finally {
      release?.();
    }
  };
  check();
  return { check, current, read, load, open, confirm, withdraw };
}
