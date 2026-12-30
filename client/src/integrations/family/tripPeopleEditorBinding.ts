import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { useTripStore } from '../../store/tripStore';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripPeopleWorkspace } from './authenticatedTripPeopleWorkspace';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { checkedTripPeopleEntry, readTripPeopleJournal, withdrawPreparedTripPeople } from './tripPeopleJournal';
import { tripPeopleFailure } from './tripPeopleOriginal';
import { createTripPeopleViewReader } from './tripPeopleRead';
/** One private editor owns all awaits and local originals; closing it cannot publish a late reply. */
export async function tripPeopleEditorBinding(repo: FamilyFrontendRepository, selector: number, live: () => boolean) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = getSupabaseUrl(),
    selected = useTripStore.getState().trip?.id;
  const base = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (!live() || isNativeApp() || getSupabaseUrl() !== origin || useTripStore.getState().trip?.id !== selected)
      throw tripPeopleFailure();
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
      throw tripPeopleFailure();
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
    const journal = await readTripPeopleJournal(owner);
    check();
    return journal.entries
      .filter((e) => {
        if (checkedTripPeopleEntry(e).original.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== selector) throw tripPeopleFailure();
        return true;
      })
      .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
  };
  const load = async () => {
    check();
    const value = await createTripPeopleViewReader(repo)(selector);
    check();
    return value;
  };
  const open = () =>
    createAuthenticatedTripPeopleWorkspace(
      repo,
      { source: () => origin, disposed: () => !current(), canDispatch: tripPeopleCommandsQualified },
      trip
    );
  const confirm = async (e: OriginalCommandEntry) => {
    check();
    if (checkedTripPeopleEntry(e).phase !== 'committed') throw tripPeopleFailure();
    repo.invalidate(trip);
    check();
    return load();
  };
  const withdraw = async (e: OriginalCommandEntry) => {
    const release = await acquireLocalOriginalLock(owner);
    try {
      check();
      if (!release) throw tripPeopleFailure();
      return await withdrawPreparedTripPeople(owner, e);
    } finally {
      release?.();
    }
  };
  check();
  return { check, current, read, load, open, confirm, withdraw };
}
