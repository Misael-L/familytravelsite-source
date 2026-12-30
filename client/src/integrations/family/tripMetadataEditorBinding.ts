import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { currentPlannerReadPort } from '../../repo/plannerReadPort';
import { useTripStore } from '../../store/tripStore';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripCoverWorkspaceV2 } from './authenticatedTripCoverWorkspace';
import { createAuthenticatedTripMetadataWorkspace } from './authenticatedTripMetadataWorkspace';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import type { FamilyFrontendRepository } from './repository';
import { tripCoverEditorV2Selected } from './tripCoverCommandQualification';
import { createTripCoverPhotoSelectionPort } from './tripCoverSelectionRpc';
import { sameMetadataScope } from './tripMetadataCommandContract';
import { tripMetadataEditorQualified } from './tripMetadataCommandQualification';
import {
  legacyTripMetadataEditorDesired,
  type TripMetadataEditorContext,
  type TripMetadataEditorReview,
} from './tripMetadataEditorContract';
import {
  checkedRetainedTripMetadataEntry,
  readTripMetadataImage,
  readTripMetadataJournal,
  withdrawPreparedTripMetadata,
} from './tripMetadataJournal';
import { tripMetadataFailure } from './tripMetadataOriginal';

/** Local discovery works without Auth or HTTP. Each online action opens one
 * current-session workspace; no recovery action rebases an old original. */
export async function tripMetadataEditorBinding(repo: FamilyFrontendRepository, selector: number, live: () => boolean) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = getSupabaseUrl(),
    selected = useTripStore.getState().trip?.id,
    coverV2 = tripCoverEditorV2Selected(),
    coverProfile = import.meta.env.VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION;
  const base = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (
      !live() ||
      isNativeApp() ||
      getSupabaseUrl() !== origin ||
      useTripStore.getState().trip?.id !== selected ||
      coverProfile !== import.meta.env.VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION
    )
      throw tripMetadataFailure();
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
      throw tripMetadataFailure();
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
    const journal = await readTripMetadataJournal(owner);
    check();
    const rows = [];
    for (const entry of journal.entries) {
      if (!coverV2 && (entry.row.body as { format?: unknown } | null)?.format === 'family.trip-metadata-original.v2')
        continue;
      const value = await checkedRetainedTripMetadataEntry(entry);
      check();
      if (value.original.command.scope.trip_id !== trip) continue;
      if (entry.row.tripId !== selector) throw tripMetadataFailure();
      rows.push({ entry, ...value });
    }
    return rows.sort((a, b) => b.entry.row.createdAt - a.entry.row.createdAt || a.entry.id.localeCompare(b.entry.id));
  };
  const admitted = () => {
    check();
    if (!tripMetadataEditorQualified()) throw tripMetadataFailure();
  };
  const createWorkspace = async () => {
    admitted();
    const env = { source: () => origin, disposed: () => !current(), canDispatch: tripMetadataEditorQualified };
    const legacy = await createAuthenticatedTripMetadataWorkspace(repo, env, trip);
    admitted();
    const modern = coverV2 ? await createAuthenticatedTripCoverWorkspaceV2(repo, env, trip) : undefined;
    admitted();
    if (modern && !sameMetadataScope(legacy.scope, modern.scope)) throw tripMetadataFailure();
    const forEntry = (entry: OriginalCommandEntry) => {
      admitted();
      if ((entry.row.body as { format?: unknown } | null)?.format === 'family.trip-metadata-original.v2') {
        if (!modern) throw tripMetadataFailure();
        return modern;
      }
      return legacy;
    };
    return {
      scope: legacy.scope,
      async observe(kind: 'header' | 'cover') {
        admitted();
        const value = kind === 'cover' && modern ? await modern.observe() : await legacy.observe(kind);
        admitted();
        return value;
      },
      async prepare(review: TripMetadataEditorReview) {
        admitted();
        if (review.context.format === 'family.trip-cover-context.v2') {
          if (!modern || review.desired.kind !== 'cover') throw tripMetadataFailure();
          return modern.prepare({
            operation_id: review.operation_id,
            context: review.context,
            desired: review.desired.desired,
            ...(review.image ? { image: review.image } : {}),
          });
        }
        if (coverV2 && review.context.format === 'family.trip-cover-context.v1') throw tripMetadataFailure();
        return legacy.prepare({
          ...review,
          context: review.context,
          desired: legacyTripMetadataEditorDesired(review.desired),
        });
      },
      submit: (entry: OriginalCommandEntry) => forEntry(entry).submit(entry),
      retry: (entry: OriginalCommandEntry) => forEntry(entry).retry(entry),
      inspect: (entry: OriginalCommandEntry) => forEntry(entry).inspect(entry),
      cancel: (entry: OriginalCommandEntry) => forEntry(entry).cancel(entry),
      readCurrent: (entry: OriginalCommandEntry) => forEntry(entry).readCurrent(entry),
      async verifyPhoto(photoId: string) {
        admitted();
        if (!modern) throw tripMetadataFailure();
        const value = await withFamilyOperationContext({ assertCurrent: admitted }, () =>
          createTripCoverPhotoSelectionPort(modern.scope).select(photoId)
        );
        admitted();
        return value;
      },
    };
  };
  let workspace: ReturnType<typeof createWorkspace> | undefined;
  const open = () => {
    admitted();
    if (workspace === undefined) {
      const pending = createWorkspace();
      workspace = pending;
      void pending.catch(() => {
        if (workspace === pending) workspace = undefined;
      });
    }
    return workspace;
  };
  const pair = (header: TripMetadataEditorContext, cover: TripMetadataEditorContext) => {
    if (
      header.format !== 'family.trip-header-context.v1' ||
      (cover.format !== 'family.trip-cover-context.v1' && cover.format !== 'family.trip-cover-context.v2')
    )
      throw tripMetadataFailure();
    return { header, cover };
  };
  const load = async () => {
    const w = await open();
    check();
    const header = await w.observe('header');
    check();
    const cover = await w.observe('cover');
    check();
    return pair(header, cover);
  };
  const confirm = async (entry: OriginalCommandEntry) => {
    const w = await open();
    check();
    const confirmed = await w.readCurrent(entry);
    check();
    const other = await w.observe(confirmed.format === 'family.trip-header-context.v1' ? 'cover' : 'header');
    check();
    const header = confirmed.format === 'family.trip-header-context.v1' ? confirmed : other;
    let cover = confirmed.format === 'family.trip-header-context.v1' ? other : confirmed;
    if (coverV2 && cover.format === 'family.trip-cover-context.v1') cover = await w.observe('cover');
    check();
    const value = pair(header, cover);
    repo.invalidate(trip);
    check();
    return value;
  };
  const withdraw = async (entry: OriginalCommandEntry) => {
    const release = await acquireLocalOriginalLock(owner);
    try {
      check();
      if (!release) throw tripMetadataFailure();
      return await withdrawPreparedTripMetadata(owner, entry);
    } finally {
      release?.();
    }
  };
  check();
  const image = async (entry: OriginalCommandEntry) => {
    check();
    const bytes = await readTripMetadataImage(owner, entry);
    check();
    return bytes;
  };
  const refreshPlanner = async () => {
    check();
    const boundary = currentPlannerBoundaryOwner(),
      port = currentPlannerReadPort();
    if (boundary?.repository !== repo || useTripStore.getState().trip?.id !== selector) return;
    if (!port?.refreshPlanner) throw tripMetadataFailure();
    await port.refreshPlanner(selector);
    check();
    if (currentPlannerBoundaryOwner() !== boundary || currentPlannerReadPort() !== port) throw tripMetadataFailure();
  };
  return { trip, coverV2, current, check, read, open, load, confirm, withdraw, image, refreshPlanner };
}
