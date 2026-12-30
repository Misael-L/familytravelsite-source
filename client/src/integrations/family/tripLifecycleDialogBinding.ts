import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { refreshCanonical } from '../../sync/canonicalCache';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import type { Trip } from '../../types';
import { createAuthenticatedTripLifecycleWorkspace } from './authenticatedTripLifecycleWorkspace';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import {
  checkedTripLifecycleEntry,
  readTripLifecycleJournal,
  withdrawPreparedTripLifecycle,
} from './tripLifecycleJournal';
import { tripLifecycleFailure } from './tripLifecycleOriginal';
import { tripLifecycleCommandsQualified } from './tripLifecycleQualification';
export type TripLifecycleListResult = {
  trips: Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>['trips'];
  archivedTrips: Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>['trips'];
};
export function tripLifecycleDialogBinding(repo: FamilyFrontendRepository, selector: number, live: () => boolean) {
  const owner = captureWriteSession(),
    ids = repo.knownViews()?.ids,
    origin = getSupabaseUrl();
  if (!ids) throw tripLifecycleFailure();
  const trip = ids.uuid('trip', selector),
    context = repo.captureContext(trip, { revision: false });
  const check = () => {
    owner.assertCurrent();
    context.assertCurrent();
    if (
      !live() ||
      isNativeApp() ||
      origin !== getSupabaseUrl() ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published'
    )
      throw tripLifecycleFailure();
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
    const journal = await readTripLifecycleJournal(owner);
    check();
    return journal.entries
      .filter((e) => {
        if (checkedTripLifecycleEntry(e).original.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== selector) throw tripLifecycleFailure();
        return true;
      })
      .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
  };
  const open = () =>
    createAuthenticatedTripLifecycleWorkspace(
      repo,
      { source: () => origin, disposed: () => !current(), canDispatch: tripLifecycleCommandsQualified },
      trip
    );
  const confirm = async (w: Awaited<ReturnType<typeof open>>, entry: OriginalCommandEntry) => {
    const observed = await refreshCanonical<TripLifecycleListResult | null>(owner, selector, {
      tables: ['trips'],
      fetch: async () => readConfirmed(w, entry),
      cached: async () => null,
      cache: async (value) => {
        check();
        if (!value) throw tripLifecycleFailure();
        const row = [...value.trips, ...value.archivedTrips].find((t) => t.id === selector);
        // The Family projection keeps its own ownership fields; the legacy cache
        // type must not cause us to invent a Nest user_id or creator.
        if (row) await owner.db.trips.put(row as unknown as Trip);
        else await owner.db.trips.delete(selector);
        check();
      },
    });
    check();
    if (observed.disposition !== 'updated' || !observed.value) throw tripLifecycleFailure();
    return observed.value;
  };
  const readConfirmed = async (w: Awaited<ReturnType<typeof open>>, entry: OriginalCommandEntry) => {
    check();
    if (checkedTripLifecycleEntry(entry).phase !== 'committed') throw tripLifecycleFailure();
    const before = await w.readCurrent(entry);
    check();
    repo.invalidate(trip);
    check();
    const [active, archive] = await Promise.all([repo.listTrips(), repo.listTrips(true)]);
    check();
    const after = await w.readCurrent(entry);
    check();
    if (JSON.stringify(before.trip) !== JSON.stringify(after.trip)) throw tripLifecycleFailure();
    const activeCount = active.trips.filter((t) => t.id === selector).length,
      archiveCount = archive.trips.filter((t) => t.id === selector).length;
    if (
      after.trip.deleted_at
        ? activeCount !== 0 || archiveCount !== 0
        : after.trip.archived_at
          ? activeCount !== 0 || archiveCount !== 1
          : activeCount !== 1 || archiveCount !== 0
    )
      throw tripLifecycleFailure();
    return { trips: active.trips, archivedTrips: archive.trips };
  };
  const withdraw = async (entry: OriginalCommandEntry) => {
    const release = await acquireLocalOriginalLock(owner);
    try {
      check();
      if (!release) throw tripLifecycleFailure();
      return await withdrawPreparedTripLifecycle(owner, entry);
    } finally {
      release?.();
    }
  };
  check();
  return { check, current, read, open, confirm, withdraw };
}
