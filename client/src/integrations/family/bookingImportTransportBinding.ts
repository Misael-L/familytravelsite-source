import { FAMILY_IMPORT_STORES, type FamilyImportItemRow } from '../../db/familyImportRows';
import type { QueuedMutation } from '../../db/offlineDb';
import type { captureWriteSession } from '../../sync/writeSession';
import { openFamilyImportStore, type RetainedFamilyImport } from './bookingImportRetention';
import { importReviewedBooking, type BookingImportSaveReference } from './bookingImportSaveBinding';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { manualTransportTypes, type TransportDocument } from './transportDocumentContract';
import type { TransportDocumentIntent } from './transportDocumentOperations';
import {
  parseTransportDocumentOriginal,
  retainTransportDocument,
  transportDocumentOriginalIdentity,
} from './transportDocumentQueue';

export type ImportTransportBinding = {
  format: 'family.import-transport-save.v1';
  review_revision: number;
  original: QueuedMutation;
};
const fail = (message: string): never => {
  throw new FamilyApiError(409, 'import_transport_changed', message);
};
export function assertTransportImportSave(row: FamilyImportItemRow): asserts row is FamilyImportItemRow & {
  reviewed: NonNullable<FamilyImportItemRow['reviewed']> & { type: TransportDocument['header']['type'] };
} {
  if (row.nativeDraft !== undefined)
    fail(
      'This retained native draft needs the complete draft-confirmation writer. Its edits are kept; nothing was saved.'
    );
  const f = row.followups;
  if (!row.reviewed || !f || !(manualTransportTypes as readonly string[]).includes(row.reviewed.type))
    fail('This imported type needs its complete native integration. The reviewed item remains retained.');
  if (f.attachDocumentIds.length || f.createExpense || f.createStay)
    fail('This transport requests a file, cost or stay follow-up that is not qualified here yet. Nothing was saved.');
}
function assertDocument(item: FamilyImportItemRow, document: TransportDocument) {
  assertTransportImportSave(item);
  if (document.header.type !== item.reviewed.type)
    fail('The native transport type differs from the reviewed import. Nothing was saved.');
}
/** Preflight editable choices before freezing an operation; retention checks again atomically. */
export async function assertImportedTransportChoice(
  repo: FamilyFrontendRepository,
  trip: string,
  ref: BookingImportSaveReference,
  document: TransportDocument
) {
  const store = await openFamilyImportStore(repo, trip),
    snapshot = await store.read(ref.jobId),
    item = importReviewedBooking(snapshot, ref);
  assertDocument(item, document);
  if (item.save !== undefined) {
    const native = (await repo.views()).ids.register('trip', trip),
      binding = checkedImportTransportBinding(snapshot, item, native),
      original = parseTransportDocumentOriginal(binding.original);
    if (transportDocumentOriginalIdentity(original.command.document) !== transportDocumentOriginalIdentity(document))
      fail('Resolve the original transport save before changing it.');
  }
  store.assertCurrent();
}
function assertScope(snapshot: RetainedFamilyImport, p: TransportDocumentIntent, row: QueuedMutation, native: number) {
  const { scope } = p.command,
    owner = snapshot.job.owner;
  if (
    p.command.mode !== 'create' ||
    scope.trip_id !== snapshot.job.tripId ||
    scope.user_id !== owner.user_id ||
    scope.family_id !== owner.family_id ||
    scope.person_id !== owner.person_id ||
    p.source_url.replace(/\/+$/, '') !== owner.source.replace(/\/+$/, '') ||
    row.tripId !== native
  )
    fail('The transport original belongs to another source, actor, Trip or command. Nothing was changed.');
}
export function checkedImportTransportBinding(
  snapshot: RetainedFamilyImport,
  item: FamilyImportItemRow,
  native: number
): ImportTransportBinding {
  const raw = item.save as ImportTransportBinding | undefined;
  if (
    !['family.import-review.v2', 'family.import-review.v3', 'family.import-review.v4'].includes(snapshot.job.format) ||
    !raw ||
    Object.keys(raw).sort().join(',') !== 'format,original,review_revision' ||
    raw.format !== 'family.import-transport-save.v1' ||
    raw.review_revision !== item.revision
  )
    fail('The retained transport save is unsupported or changed. Keep its original work.');
  const p = parseTransportDocumentOriginal(raw.original);
  assertScope(snapshot, p, raw.original, native);
  assertDocument(item, p.command.document);
  return structuredClone(raw);
}
/** Retain the whole normalized route/schedule and its import association before any dispatch. */
export async function retainImportedTransportDocument(
  repo: FamilyFrontendRepository,
  owner: ReturnType<typeof captureWriteSession>,
  original: TransportDocumentIntent,
  native: number,
  reference: BookingImportSaveReference
): Promise<QueuedMutation> {
  const ref = structuredClone(reference),
    store = await openFamilyImportStore(repo, original.command.scope.trip_id),
    db = owner.db;
  owner.assertCurrent();
  store.assertCurrent();
  const row = await db.transaction(
    'rw',
    [db.mutationQueue, db.syncMeta, ...FAMILY_IMPORT_STORES.map((name) => db.table(name))],
    async () => {
      owner.assertCurrent();
      store.assertCurrent();
      const snapshot = await store.read(ref.jobId),
        item = importReviewedBooking(snapshot, ref);
      assertDocument(item, original.command.document);
      if (item.save !== undefined) {
        const previous = checkedImportTransportBinding(snapshot, item, native);
        if (
          transportDocumentOriginalIdentity(parseTransportDocumentOriginal(previous.original)) !==
          transportDocumentOriginalIdentity(original)
        )
          fail('This import already has an original save. Recover that exact operation before another save.');
        return previous.original;
      }
      const retained = await retainTransportDocument(owner, original, native);
      assertScope(snapshot, original, retained, native);
      const binding: ImportTransportBinding = {
        format: 'family.import-transport-save.v1',
        review_revision: item.revision,
        original: retained,
      };
      await db.familyImportJobs.update(snapshot.job.id, {
        format: ['family.import-review.v3', 'family.import-review.v4'].includes(snapshot.job.format)
          ? snapshot.job.format
          : 'family.import-review.v2',
        boundItemIds: [...(snapshot.job.boundItemIds ?? []), item.id],
      });
      await db.familyImportItems.update(item.id, { save: binding });
      owner.assertCurrent();
      store.assertCurrent();
      return retained;
    }
  );
  owner.assertCurrent();
  store.assertCurrent();
  return structuredClone(row);
}
