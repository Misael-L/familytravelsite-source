import { z } from 'zod';
import { FAMILY_IMPORT_STORES, type FamilyImportItemRow } from '../../db/familyImportRows';
import type { QueuedMutation } from '../../db/offlineDb';
import { openFamilyImportStore, type RetainedFamilyImport } from './bookingImportRetention';
import { importReviewedBooking, type BookingImportSaveReference } from './bookingImportSaveBinding';
import { bookingUnitOriginal } from './bookingUnitDispatch';
import { parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { nativeImportCommandParts } from './importNativeCommand';
import {
  checkedNativeImportConfirmation,
  nativeImportConfirmation,
  type NativeImportConfirmation,
} from './importNativeConfirmation';
import {
  checkedNativeContext,
  checkedNativeDraft,
  importNativeContext,
  nativeDraftContextIdentity,
  nativeDraftIdentity,
  type ImportNativeContext,
} from './importNativeDraftContract';
import type { NativeImportWriter } from './importNativeWriter';
import { packingDependencyHash } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { transportDocumentIntent } from './transportDocumentOperations';
import { parseTransportDocumentOriginal, retainTransportDocument } from './transportDocumentQueue';
import { transportProposalIntent } from './transportProposalContract';

const bindingSchema = z
  .object({
    format: z.enum(['family.import-native-save.v1', 'family.import-native-save.v2']),
    domain: z.enum(['ordinary', 'hotel', 'transport', 'transport_proposal']),
    review_revision: z.number().int().positive(),
    draft_revision: z.number().int().positive(),
    draft_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    context: importNativeContext,
    confirmation: nativeImportConfirmation,
    original: z.unknown(),
  })
  .strict();
function checkedBinding(raw: unknown) {
  if (new TextEncoder().encode(JSON.stringify(raw)).length > 8388608)
    throw new Error('The complete native import binding exceeds its bound.');
  const b = bindingSchema.parse(raw);
  if ((b.format === 'family.import-native-save.v2') !== (b.domain === 'transport_proposal'))
    throw new Error('The native binding version differs from its original domain.');
  return b;
}
export type NativeImportSaveBinding = Omit<z.infer<typeof bindingSchema>, 'original'> & { original: QueuedMutation };
function parseOriginal(raw: unknown, kind: ImportNativeContext['kind']) {
  if (kind === 'transport_proposal') return transportProposalIntent.parse(raw);
  if (kind === 'transport') return transportDocumentIntent.parse(raw);
  const p = bookingUnitOriginal.parse(raw);
  if (p.format !== (kind === 'hotel' ? 'family.booking-unit-intent.v5' : 'family.booking-unit-intent.v3'))
    throw new Error('The native import save uses a different complete booking protocol.');
  return p;
}
function assertOriginal(p: ReturnType<typeof parseOriginal>, c: ImportNativeContext, parts: unknown, source: string) {
  const common = { operation_id: p.command.operation_id, scope: c.context.scope, observation: c.context.observation };
  const expected =
    c.kind === 'transport'
      ? {
          format: 'family.transport-document-intent.v1',
          source_url: p.source_url,
          command: { format: 'family.transport-document-command.v1', mode: 'create', ...common, document: parts },
        }
      : {
          format:
            c.kind === 'transport_proposal'
              ? 'family.booking-unit-intent.v7'
              : c.kind === 'hotel'
                ? 'family.booking-unit-intent.v5'
                : 'family.booking-unit-intent.v3',
          source_url: p.source_url,
          command: {
            format:
              c.kind === 'transport_proposal'
                ? 'family.booking-unit.v7'
                : c.kind === 'hotel'
                  ? 'family.booking-unit.v5'
                  : 'family.booking-unit.v3',
            action: 'create',
            reservation_id: c.context.reservation_id,
            ...common,
            ...(parts as object),
          },
        };
  if (
    p.source_url.replace(/\/+$/, '') !== source.replace(/\/+$/, '') ||
    nativeDraftIdentity(p) !== nativeDraftIdentity(expected)
  )
    throw new Error(
      'The original command differs from the confirmed native draft or its actual context. Nothing was saved.'
    );
}
function assertFollowups(item: FamilyImportItemRow, kind: ImportNativeContext['kind'], parts: unknown) {
  const f = item.followups;
  if (!f || f.attachDocumentIds.length || f.createExpense || (kind !== 'hotel' && f.createStay))
    throw new Error('The requested file, cost or stay follow-up is not qualified. The whole native save is refused.');
  if (kind === 'hotel' && ((parts as { hotel: { kind: string } }).hotel.kind === 'create') !== f.createStay)
    throw new Error('The confirmed native hotel save differs from the reviewed new-stay choice.');
}
function assertContextScope(snapshot: RetainedFamilyImport, c: ImportNativeContext) {
  const s = c.context.scope,
    o = snapshot.job.owner;
  if (
    s.trip_id !== snapshot.job.tripId ||
    s.user_id !== o.user_id ||
    s.family_id !== o.family_id ||
    s.person_id !== o.person_id
  )
    throw new Error('The native confirmation belongs to another source owner or Trip.');
}
/** New bindings keep the native draft and full final confirmation beside the immutable original. */
export async function checkedNativeImportBinding(
  repo: FamilyFrontendRepository,
  snapshot: RetainedFamilyImport,
  item: FamilyImportItemRow,
  native: number
): Promise<NativeImportSaveBinding> {
  const parsed = checkedBinding(item.save),
    c = checkedNativeContext(parsed.context),
    draft = checkedNativeDraft(item, item.nativeDraft, snapshot.job.tripId);
  if (
    !['family.import-review.v3', 'family.import-review.v4'].includes(snapshot.job.format) ||
    parsed.domain !== c.kind ||
    draft.payload.kind !== c.kind ||
    parsed.review_revision !== item.revision ||
    parsed.draft_revision !== draft.revision ||
    parsed.draft_sha256 !== (await packingDependencyHash(draft, true)) ||
    parsed.draft_sha256 !== parsed.confirmation.draft_sha256 ||
    draft.context_identity !== nativeDraftContextIdentity(c)
  )
    throw new Error('The retained native save, draft or confirmation changed. Keep its original work.');
  assertContextScope(snapshot, c);
  await checkedNativeImportConfirmation(item, snapshot.job.tripId, parsed.confirmation, c);
  const row = parsed.original as QueuedMutation,
    p = c.kind === 'transport' ? parseTransportDocumentOriginal(row) : parseBookingUnitRow(row),
    ids = (await repo.views()).ids,
    parts = nativeImportCommandParts(c, draft.payload, ids);
  if (row.tripId !== native || native !== ids.register('trip', snapshot.job.tripId))
    throw new Error('The native original belongs to another Trip view.');
  assertFollowups(item, c.kind, parts);
  assertOriginal(parseOriginal(p, c.kind), c, parts, snapshot.job.owner.source);
  const result = { ...parsed, original: row };
  if (nativeDraftIdentity(result) !== nativeDraftIdentity(item.save))
    throw new Error('The native save binding has an unsupported representation.');
  return structuredClone(result);
}
type Options = {
  confirmation: () => NativeImportConfirmation;
  calendar?: (rawContext: unknown) => Promise<ImportNativeContext>;
};
/** Each preparation returns a closure for that exact revision; later UI changes cannot replace its admission. */
export function createNativeImportWriter(
  repo: FamilyFrontendRepository,
  trip: string,
  reference: BookingImportSaveReference,
  options: Options
): NativeImportWriter {
  const ref = structuredClone(reference);
  return {
    prepare: async (rawContext, desired) => {
      const store = await openFamilyImportStore(repo, trip),
        snapshot = await store.read(ref.jobId),
        item = importReviewedBooking(snapshot, ref),
        draft = checkedNativeDraft(item, item.nativeDraft, trip);
      if (draft.payload.kind === 'transport' && !options.calendar)
        throw new Error('A current observed Trip calendar is required for native transport confirmation.');
      const c = checkedNativeContext(
        draft.payload.kind === 'transport' && options.calendar
          ? await options.calendar(structuredClone(rawContext))
          : {
              kind: draft.payload.kind,
              context: rawContext,
              ...(draft.payload.kind === 'transport' ? { days: draft.calendar } : {}),
            }
      );
      if (nativeDraftIdentity(c.context) !== nativeDraftIdentity(rawContext))
        throw new Error('The supplied native context changed while its calendar loaded.');
      assertContextScope(snapshot, c);
      if (draft.context_identity !== nativeDraftContextIdentity(c) || draft.payload.kind !== c.kind)
        throw new Error('Revalidate the retained draft against this actual native context before final confirmation.');
      const { ticket } = await checkedNativeImportConfirmation(item, trip, structuredClone(options.confirmation()), c),
        ids = (await repo.views()).ids,
        parts = nativeImportCommandParts(c, draft.payload, ids);
      assertFollowups(item, c.kind, parts);
      if (nativeDraftIdentity(parts) !== nativeDraftIdentity(desired))
        throw new Error('The submitted native fields differ from the confirmed kept draft.');
      if (item.save !== undefined) {
        await checkedNativeImportBinding(repo, snapshot, item, ids.register('trip', trip));
        throw new Error('This native import already has an original save. Recover that exact operation.');
      }
      store.assertCurrent();
      const identity = nativeDraftIdentity({ draft, reviewed: item.reviewed, followups: item.followups });
      return async (owner, rawOriginal, native) => {
        owner.assertCurrent();
        store.assertCurrent();
        const p = parseOriginal(rawOriginal, c.kind);
        assertOriginal(p, c, parts, snapshot.job.owner.source);
        const db = owner.db;
        const row = await db.transaction(
          'rw',
          [db.mutationQueue, db.syncMeta, ...FAMILY_IMPORT_STORES.map((n) => db.table(n))],
          async () => {
            owner.assertCurrent();
            store.assertCurrent();
            const now = await store.read(ref.jobId),
              current = importReviewedBooking(now, ref),
              d = checkedNativeDraft(current, current.nativeDraft, trip);
            if (
              nativeDraftIdentity({ draft: d, reviewed: current.reviewed, followups: current.followups }) !== identity
            )
              throw new Error(
                'The kept native draft or reviewed choices changed after confirmation. Nothing was queued or sent.'
              );
            if (native !== ids.register('trip', trip) || repo.knownViews()?.ids !== ids)
              throw new Error('The native import Trip view changed.');
            if (current.save !== undefined) {
              const b = checkedBinding(current.save),
                original = b.original as QueuedMutation,
                before =
                  c.kind === 'transport' ? parseTransportDocumentOriginal(original) : parseBookingUnitRow(original);
              if (
                nativeDraftIdentity(current.save) !== nativeDraftIdentity(b) ||
                b.domain !== c.kind ||
                b.review_revision !== current.revision ||
                b.draft_revision !== d.revision ||
                original.tripId !== native ||
                nativeDraftIdentity(before) !== nativeDraftIdentity(p) ||
                b.draft_sha256 !== ticket.draft_sha256 ||
                nativeDraftIdentity(b.confirmation) !== nativeDraftIdentity(ticket) ||
                nativeDraftIdentity(b.context) !== nativeDraftIdentity(c)
              )
                throw new Error(
                  'This native import already has another original save or confirmation. Recover that exact operation.'
                );
              return original;
            }
            const retained =
              c.kind === 'transport'
                ? await retainTransportDocument(owner, transportDocumentIntent.parse(p), native)
                : await retainBookingUnit(owner, bookingUnitOriginal.parse(p), native);
            const binding: NativeImportSaveBinding = {
              format: c.kind === 'transport_proposal' ? 'family.import-native-save.v2' : 'family.import-native-save.v1',
              domain: c.kind,
              review_revision: current.revision,
              draft_revision: d.revision,
              draft_sha256: ticket.draft_sha256,
              context: c,
              confirmation: ticket,
              original: retained,
            };
            if (new TextEncoder().encode(JSON.stringify(binding)).length > 8388608)
              throw new Error('The complete native import binding exceeds its bound.');
            await db.familyImportJobs.update(now.job.id, {
              boundItemIds: [...(now.job.boundItemIds ?? []), current.id],
            });
            await db.familyImportItems.update(current.id, { save: binding });
            owner.assertCurrent();
            store.assertCurrent();
            return retained;
          }
        );
        owner.assertCurrent();
        store.assertCurrent();
        return structuredClone(row);
      };
    },
  };
}
