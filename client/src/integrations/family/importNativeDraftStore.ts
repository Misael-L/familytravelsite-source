import type { FamilyImportItemRow } from '../../db/familyImportRows';
import { useTripStore } from '../../store/tripStore';
import type { ImportStoreContext } from './bookingImportRetention';
import type { BookingImportSaveReference } from './bookingImportSaveBinding';
import { checkedImportSourceReview } from './bookingImportSourceReview';
import {
  checkedNativeContext,
  checkedNativeDraft,
  importNativePayload,
  nativeDraftContextIdentity,
  nativeDraftIdentity,
  type ImportNativeContext,
  type ImportNativeDraft,
} from './importNativeDraftContract';
import {
  assertNativeDraftIds,
  assertNativeDraftReferences,
  changedHotelDraftDays,
  nativeDraftDays,
} from './importNativeDraftReferences';
import { projectImportNativeDraft } from './importNativeProjection';
import { assertCurrentImportItem } from './importReviewLineage';

function sourceItem(items: FamilyImportItemRow[], ref: BookingImportSaveReference) {
  const item = items.find((i) => i.id === ref.itemId);
  if (
    !item ||
    item.revision !== ref.revision ||
    item.decision !== 'reviewed' ||
    !item.reviewed ||
    !item.followups ||
    item.save !== undefined
  )
    throw new Error('Open the current unbound source review. Bound originals must use their recovery path.');
  checkedImportSourceReview(item.original, item.revision, item.sourceReview);
  return item;
}
export function nativeDraftMethods(store: ImportStoreContext) {
  const { db, tables, repo, tripId, read, write } = store;
  const guard = () => {
    write();
    const ids = repo.knownViews()?.ids,
      selected = useTripStore.getState().trip;
    if (!ids || !selected || repo.getLayer(tripId) !== 'published' || selected.id !== ids.register('trip', tripId))
      throw new Error('Reopen the current published Trip before editing native import drafts.');
  };
  const context = (raw: unknown) => nativeDraftContext(raw, store);
  const transaction = async (
    ref: BookingImportSaveReference,
    work: (item: FamilyImportItemRow) => Promise<ImportNativeDraft>
  ) => {
    guard();
    const captured = structuredClone(ref);
    const result = await db.transaction('rw', tables, async () => {
      guard();
      const snapshot = await read(captured.jobId);
      assertCurrentImportItem(snapshot.job, captured.itemId);
      if (snapshot.job.status !== 'ready')
        throw new Error('Finish the retained source review before preparing native details.');
      const result = await work(sourceItem(snapshot.items, captured));
      guard();
      return result;
    });
    guard();
    return structuredClone(result);
  };
  const persist = async (item: FamilyImportItemRow, draft: ImportNativeDraft) => {
    const checked = checkedNativeDraft(item, draft, tripId);
    await db.familyImportItems.update(item.id, { nativeDraft: checked });
    return checked;
  };
  return {
    open: async (ref: BookingImportSaveReference, rawContext: unknown) => {
      const c = context(rawContext),
        identity = nativeDraftContextIdentity(c);
      const draft = await transaction(ref, async (item) => {
        if (item.nativeDraft !== undefined) return checkedNativeDraft(item, item.nativeDraft, tripId);
        const projected = projectImportNativeDraft(item, c);
        assertNativeDraftReferences(projected.payload, c);
        const d: ImportNativeDraft = {
          format: c.kind === 'transport_proposal' ? 'family.import-native-draft.v2' : 'family.import-native-draft.v1',
          job_id: item.jobId,
          item_id: item.id,
          trip_id: tripId,
          review_revision: item.revision,
          revision: 1,
          source_review_identity: nativeDraftIdentity(item.sourceReview),
          context_identity: identity,
          calendar: nativeDraftDays(c),
          ...projected,
        };
        const job = await store.job(item.jobId);
        await db.familyImportJobs.update(job.id, {
          format: job.format === 'family.import-review.v4' ? job.format : 'family.import-review.v3',
          boundItemIds: job.boundItemIds ?? [],
          draftItemIds: [...(job.draftItemIds ?? []), item.id],
        });
        return persist(item, d);
      });
      if (draft.payload.kind !== c.kind) throw new Error('Reopen this retained draft in its original native domain.');
      return { draft, contextMatches: draft.context_identity === identity, context: structuredClone(c) };
    },
    keep: async (ref: BookingImportSaveReference, expectedRevision: number, rawPayload: unknown, rawContext: unknown) =>
      update(ref, expectedRevision, rawPayload, context(rawContext)),
    revalidate: async (
      ref: BookingImportSaveReference,
      expectedRevision: number,
      rawPayload: unknown,
      rawContext: unknown,
      confirmation: { confirmContext: true; acknowledgedDayChanges: readonly string[] }
    ) => update(ref, expectedRevision, rawPayload, context(rawContext), structuredClone(confirmation)),
  };
  async function update(
    ref: BookingImportSaveReference,
    expectedRevision: number,
    rawPayload: unknown,
    c: ImportNativeContext,
    confirmation?: { confirmContext: true; acknowledgedDayChanges: readonly string[] }
  ) {
    const payload = importNativePayload.parse(rawPayload),
      identity = nativeDraftContextIdentity(c);
    return transaction(ref, async (item) => {
      const previous = checkedNativeDraft(item, item.nativeDraft, tripId);
      if (previous.revision !== expectedRevision)
        throw new Error('The retained native draft changed. Reopen it before overwriting newer edits.');
      if (previous.context_identity !== identity && !confirmation)
        throw new Error(
          'Native choices or session changed. Keep the draft and explicitly revalidate against the new context.'
        );
      if (confirmation) {
        const changed = changedHotelDraftDays(previous, c);
        if (
          confirmation.confirmContext !== true ||
          nativeDraftIdentity([...confirmation.acknowledgedDayChanges].sort()) !== nativeDraftIdentity(changed)
        )
          throw new Error('Explicitly acknowledge every changed selected hotel day. No date choice was rewritten.');
      }
      assertNativeDraftIds(previous.payload, payload);
      assertNativeDraftReferences(payload, c);
      return persist(item, {
        ...previous,
        payload,
        revision: previous.revision + 1,
        context_identity: identity,
        calendar: nativeDraftDays(c),
      });
    });
  }
}

function nativeDraftContext(raw: unknown, store: ImportStoreContext) {
  const { assertCurrent, tripId, owner } = store;
  assertCurrent();
  const c = checkedNativeContext(raw),
    s = c.context.scope;
  if (
    s.trip_id !== tripId ||
    s.user_id !== owner.user_id ||
    s.family_id !== owner.family_id ||
    s.person_id !== owner.person_id
  )
    throw new Error('The native context belongs to another source owner or Trip.');
  const admitted =
    c.kind === 'transport' ? c.context.admission.save : c.context.admission.direct || c.context.admission.propose;
  if (!admitted) throw new Error('The current native context has no creation admission.');
  return c;
}
