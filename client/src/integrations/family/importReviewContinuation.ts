import type { FamilyImportContinuation, FamilyImportItemRow } from '../../db/familyImportRows';
import type { QueuedMutation } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import type { ImportStoreContext, RetainedFamilyImport } from './bookingImportRetention';
import {
  checkedImportBookingBinding,
  importReviewedBooking,
  type BookingImportSaveReference,
} from './bookingImportSaveBinding';
import { checkedImportSourceReview } from './bookingImportSourceReview';
import { checkedImportTransportBinding } from './bookingImportTransportBinding';
import { bookingUnitArchiveSnapshot } from './bookingUnitQueue';
import { nativeDraftIdentity } from './importNativeDraftContract';
import { checkedNativeImportBinding } from './importNativeSaveBinding';
import { transportDocumentArchiveSnapshot } from './transportDocumentQueue';

const changed = () =>
  new Error(
    'The earlier import or its confirmed decision changed. Keep its original work and reopen the current review.'
  );
type Terminal = Awaited<ReturnType<typeof terminalOriginal>>;
/** Append a review entry; never clear/rebind an earlier draft, receipt, original or journal. */
export function importContinuationMethods(store: ImportStoreContext) {
  const guard = () => {
    store.write();
    const ids = store.repo.knownViews()?.ids;
    if (
      !ids ||
      store.repo.getLayer(store.tripId) !== 'published' ||
      useTripStore.getState().trip?.id !== ids.register('trip', store.tripId)
    )
      throw changed();
  };
  const begin = async (
    reference: BookingImportSaveReference,
    kind: FamilyImportContinuation['kind'],
    expectedStatus?: 'cancelled' | 'rejected'
  ) => {
    const ref = structuredClone(reference);
    guard();
    const snapshot = await store.read(ref.jobId),
      item = importReviewedBooking(snapshot, ref);
    checkedImportSourceReview(item.original, item.revision, item.sourceReview);
    let terminal: Terminal | undefined;
    if (kind === 'source_review') {
      if (item.save !== undefined) throw new Error('Check the original save before starting another attempt.');
    } else {
      terminal = await terminalOriginal(store, snapshot, item);
      if (expectedStatus !== terminal.status) throw changed();
    }
    guard();
    const before = nativeDraftIdentity(item),
      db = store.db;
    const next = await db.transaction('rw', [...store.tables, db.mutationQueue, db.syncMeta], async () => {
      guard();
      const now = await store.read(ref.jobId),
        parent = importReviewedBooking(now, ref);
      if (nativeDraftIdentity(parent) !== before || (now.job.continuations?.length ?? 0) >= 64) throw changed();
      if (
        terminal &&
        (nativeDraftIdentity(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)) !==
          nativeDraftIdentity(terminal.meta) ||
          (await db.mutationQueue.get(terminal.original.id)))
      )
        throw changed();
      const child: FamilyImportItemRow = {
        id: crypto.randomUUID(),
        jobId: now.job.id,
        ordinal: now.items.length,
        documentId: parent.documentId,
        previousItemId: parent.id,
        original: structuredClone(parent.original),
        revision: 0,
        decision: 'unreviewed',
        reviewed: structuredClone(parent.reviewed),
        followups: structuredClone(parent.followups),
      };
      const link: FamilyImportContinuation = {
        parent_item_id: parent.id,
        child_item_id: child.id,
        kind,
        parent_revision: parent.revision,
        parent_draft_revision: (parent.nativeDraft as { revision?: number } | undefined)?.revision ?? null,
        terminal: terminal ? { operation_id: terminal.original.id, status: terminal.status } : null,
      };
      await db.familyImportItems.add(child);
      await db.familyImportJobs.update(now.job.id, {
        format: 'family.import-review.v4',
        itemCount: now.items.length + 1,
        boundItemIds: now.job.boundItemIds ?? [],
        draftItemIds: now.job.draftItemIds ?? [],
        continuations: [...(now.job.continuations ?? []), link],
      });
      guard();
      return { jobId: now.job.id, itemId: child.id, revision: 0 };
    });
    guard();
    return { snapshot: await store.read(ref.jobId), reference: next };
  };
  return {
    rereview: (ref: BookingImportSaveReference) => begin(ref, 'source_review'),
    afterOriginal: (ref: BookingImportSaveReference, status: 'cancelled' | 'rejected') =>
      begin(ref, 'new_attempt', status),
  };
}
async function terminalOriginal(store: ImportStoreContext, snapshot: RetainedFamilyImport, item: FamilyImportItemRow) {
  const native = (await store.repo.views()).ids.register('trip', store.tripId),
    transport =
      (item.save as { domain?: string; format?: string } | undefined)?.domain === 'transport' ||
      (item.save as { format?: string } | undefined)?.format === 'family.import-transport-save.v1';
  let original: QueuedMutation;
  if (
    ['family.import-native-save.v1', 'family.import-native-save.v2'].includes(
      (item.save as { format?: string } | undefined)?.format
    )
  )
    original = (await checkedNativeImportBinding(store.repo, snapshot, item, native)).original;
  else
    original = transport
      ? checkedImportTransportBinding(snapshot, item, native).original
      : checkedImportBookingBinding(snapshot, item, native).original;
  const owner = captureWriteSession(),
    archive = await (transport ? transportDocumentArchiveSnapshot : bookingUnitArchiveSnapshot)(owner),
    entry = archive.entries.find((e) => e.id === original.id),
    status = (entry?.proof as { status?: string } | undefined)?.status;
  store.write();
  owner.assertCurrent();
  if (
    !entry ||
    entry.state === 'pending' ||
    archive.rows.some((r) => r.id === original.id) ||
    nativeDraftIdentity(entry.row) !== nativeDraftIdentity(original) ||
    (status !== 'cancelled' && status !== 'rejected')
  )
    throw new Error(
      'A confirmed cancelled or rejected original is required. Unknown, pending and saved bookings cannot start another attempt.'
    );
  const confirmedStatus: 'cancelled' | 'rejected' = status;
  return { original, status: confirmedStatus, meta: archive.meta };
}
