import { FAMILY_IMPORT_STORES, type FamilyImportItemRow } from '../../db/familyImportRows';
import type { QueuedMutation } from '../../db/offlineDb';
import type { captureWriteSession } from '../../sync/writeSession';
import { openFamilyImportStore, type RetainedFamilyImport } from './bookingImportRetention';
import { bookingUnitOriginalIdentity, type BookingUnitIntent } from './bookingUnitProtocol';
import { parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { assertCurrentImportItem } from './importReviewLineage';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

export type BookingImportSaveReference = { jobId: string; itemId: string; revision: number };
export type BookingImportSaveBinding = {
  format: 'family.import-booking-save.v1' | 'family.import-booking-save.v2';
  review_revision: number;
  original: QueuedMutation;
};
const same = (a: unknown, b: unknown) => bookingUnitOriginalIdentity(a) === bookingUnitOriginalIdentity(b);
const fail = (message: string): never => {
  throw new FamilyApiError(409, 'import_save_changed', message);
};
export function importReviewedBooking(
  snapshot: RetainedFamilyImport,
  ref: BookingImportSaveReference,
  historicalRecovery = false
) {
  const row = snapshot.items.find((item) => item.id === ref.itemId);
  if (
    snapshot.job.id !== ref.jobId ||
    snapshot.job.status !== 'ready' ||
    !row ||
    row.revision !== ref.revision ||
    row.decision !== 'reviewed' ||
    !row.reviewed ||
    !row.followups
  )
    fail('Reopen the retained item and finish its current review before saving. Nothing was saved.');
  if (!(historicalRecovery && row.save !== undefined)) assertCurrentImportItem(snapshot.job, row.id);
  return row;
}
/** Explicit follow-up choices cannot become an implicit partial save. Other domains stay gated. */
export function assertBookingImportSave(row: FamilyImportItemRow): asserts row is FamilyImportItemRow & {
  reviewed: NonNullable<FamilyImportItemRow['reviewed']>;
  followups: NonNullable<FamilyImportItemRow['followups']>;
} {
  if (row.nativeDraft !== undefined)
    fail(
      'This retained native draft needs the complete draft-confirmation writer. Its edits are kept; nothing was saved.'
    );
  const f = row.followups;
  if (!row.reviewed || !f || !['hotel', 'restaurant', 'event', 'tour', 'parking', 'other'].includes(row.reviewed.type))
    fail('This imported booking type needs its complete native integration. The reviewed item remains retained.');
  if (f.attachDocumentIds.length || f.createExpense || (row.reviewed.type !== 'hotel' && f.createStay))
    fail(
      'This reviewed item requests a file, cost or stay follow-up that is not qualified here yet. Nothing was saved.'
    );
}
function assertImportedBookingCommand(item: FamilyImportItemRow, original: BookingUnitIntent) {
  if (original.format === 'family.booking-unit-intent.v7')
    fail('Complete transport imports require their qualified native binding. Nothing was saved.');
  const hotel = item.reviewed?.type === 'hotel';
  if (
    original.format !== (hotel ? 'family.booking-unit-intent.v5' : 'family.booking-unit-intent.v3') ||
    original.command.action !== 'create' ||
    !('type' in original.command.booking) ||
    original.command.booking.type !== item.reviewed?.type
  )
    fail('The reviewed booking type or complete native protocol changed before saving. Nothing was saved.');
  if (original.format === 'family.booking-unit-intent.v5') assertNewStayChoice(item, original.command.hotel.kind);
}
function assertNewStayChoice(item: FamilyImportItemRow, kind: string) {
  if ((kind === 'create') !== item.followups?.createStay)
    fail('The reviewed new-stay choice differs from the complete hotel save. Nothing was saved.');
}
/** Validate editable hotel choices before freezing an operation; retention repeats this under its transaction. */
export async function assertImportedHotelChoice(
  repo: FamilyFrontendRepository,
  trip: string,
  ref: BookingImportSaveReference,
  stayKind: string
) {
  const store = await openFamilyImportStore(repo, trip),
    item = importReviewedBooking(await store.read(ref.jobId), ref);
  assertBookingImportSave(item);
  if (item.reviewed.type !== 'hotel') fail('Reopen this import in its complete original booking form.');
  assertNewStayChoice(item, stayKind);
  store.assertCurrent();
}
function bindScope(snapshot: RetainedFamilyImport, intent: BookingUnitIntent, native: number, row: QueuedMutation) {
  const { scope } = intent.command,
    owner = snapshot.job.owner;
  if (
    !['family.booking-unit-intent.v3', 'family.booking-unit-intent.v5'].includes(intent.format) ||
    intent.command.action !== 'create' ||
    scope.trip_id !== snapshot.job.tripId ||
    scope.user_id !== owner.user_id ||
    scope.family_id !== owner.family_id ||
    scope.person_id !== owner.person_id ||
    intent.source_url.replace(/\/+$/, '') !== owner.source.replace(/\/+$/, '') ||
    row.tripId !== native
  )
    fail('The imported booking original belongs to a different source, actor, Trip or command. Nothing was changed.');
}
export function checkedImportBookingBinding(
  snapshot: RetainedFamilyImport,
  item: FamilyImportItemRow,
  native: number
): BookingImportSaveBinding {
  const raw = item.save as BookingImportSaveBinding | undefined;
  if (
    !['family.import-review.v2', 'family.import-review.v3', 'family.import-review.v4'].includes(snapshot.job.format) ||
    !raw ||
    Object.keys(raw).sort().join(',') !== 'format,original,review_revision' ||
    !['family.import-booking-save.v1', 'family.import-booking-save.v2'].includes(raw.format) ||
    raw.review_revision !== item.revision
  )
    fail('The retained import save is unsupported or changed. Keep its original work.');
  const original = parseBookingUnitRow(raw.original);
  bindScope(snapshot, original, native, raw.original);
  assertBookingImportSave(item);
  assertImportedBookingCommand(item, original);
  if (
    raw.format !==
    (original.format === 'family.booking-unit-intent.v5'
      ? 'family.import-booking-save.v2'
      : 'family.import-booking-save.v1')
  )
    fail('The retained import binding does not match its original booking protocol. Nothing was changed.');
  return structuredClone(raw);
}
/** Queue original and import association commit together in one local IndexedDB transaction. */
export async function retainImportedBookingUnit(
  repo: FamilyFrontendRepository,
  owner: ReturnType<typeof captureWriteSession>,
  original: BookingUnitIntent,
  native: number,
  reference: BookingImportSaveReference
): Promise<QueuedMutation> {
  const ref = structuredClone(reference),
    store = await openFamilyImportStore(repo, original.command.scope.trip_id);
  owner.assertCurrent();
  store.assertCurrent();
  const db = owner.db;
  const result = await db.transaction(
    'rw',
    [db.mutationQueue, db.syncMeta, ...FAMILY_IMPORT_STORES.map((name) => db.table(name))],
    async () => {
      owner.assertCurrent();
      store.assertCurrent();
      const snapshot = await store.read(ref.jobId),
        item = importReviewedBooking(snapshot, ref);
      assertBookingImportSave(item);
      if (item.save !== undefined) {
        const previous = checkedImportBookingBinding(snapshot, item, native);
        if (!same(parseBookingUnitRow(previous.original), original))
          fail('This import already has an original save. Check or recover that exact operation before another save.');
        return previous.original;
      }
      assertImportedBookingCommand(item, original);
      const row = await retainBookingUnit(owner, original, native);
      bindScope(snapshot, original, native, row);
      const binding: BookingImportSaveBinding = {
        format:
          original.format === 'family.booking-unit-intent.v5'
            ? 'family.import-booking-save.v2'
            : 'family.import-booking-save.v1',
        review_revision: item.revision,
        original: row,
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
      return row;
    }
  );
  owner.assertCurrent();
  store.assertCurrent();
  return structuredClone(result);
}
