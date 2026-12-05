import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { openFamilyImportStore } from './bookingImportRetention';
import { importReviewedBooking, type BookingImportSaveReference } from './bookingImportSaveBinding';
import { assertTransportImportSave, checkedImportTransportBinding } from './bookingImportTransportBinding';
import { openObservedTransportDocument } from './observedTransportDocument';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { transportDocument } from './transportDocumentContract';
import { createTransportDocumentRecovery } from './transportDocumentRecovery';
import { newTransportFormDraft } from './transportFormDraft';

type Lifetime = { source: () => string; disposed: () => boolean; hydrate: (trip: string) => Promise<void> };
const changed = () =>
  new FamilyApiError(
    409,
    'import_transport_changed',
    'The retained transport form ended. Its original work remains available.'
  );
/** Private normalized-document integration. Source-field confirmation and application admission remain separate. */
export async function openRetainedImportTransportSave(
  repo: FamilyFrontendRepository,
  trip: string,
  reference: BookingImportSaveReference,
  lifetime: Lifetime
) {
  const ref = structuredClone(reference),
    store = await openFamilyImportStore(repo, trip),
    snapshot = await store.read(ref.jobId),
    item = importReviewedBooking(snapshot, ref, true);
  assertTransportImportSave(item);
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    native = ids.register('trip', trip),
    origin = lifetime.source(),
    owner = captureWriteSession(),
    abort = new AbortController();
  const current = () => {
    try {
      store.assertCurrent();
      owner.assertCurrent();
      return (
        !abort.signal.aborted &&
        !lifetime.disposed() &&
        lifetime.source() === origin &&
        origin.replace(/\/+$/, '') === snapshot.job.owner.source.replace(/\/+$/, '') &&
        repo.knownViews()?.ids === ids &&
        repo.getLayer(trip) === 'published' &&
        useTripStore.getState().trip?.id === native
      );
    } catch {
      return false;
    }
  };
  const fence = async () => {
    if (!current()) throw changed();
    const now = await repo.session();
    if (!current() || now.userId !== actor.userId || now.familyId !== actor.familyId || now.personId !== actor.personId)
      throw changed();
  };
  await fence();
  if (item.save !== undefined) {
    const binding = checkedImportTransportBinding(snapshot, item, native),
      recovery = await createTransportDocumentRecovery(repo, binding.original, {
        owner: {
          ...owner,
          assertCurrent: () => {
            if (!current()) throw changed();
          },
        },
        source: lifetime.source,
        disposed: () => !current(),
        signal: abort.signal,
      });
    await fence();
    const run = async (action: 'check' | 'retry' | 'cancel') => {
      await fence();
      const result = await recovery[action]();
      await fence();
      if (result.status !== 'unknown') {
        try {
          await lifetime.hydrate(trip);
        } catch {
          await fence();
          throw new FamilyApiError(
            409,
            'import_refresh_pending',
            'The original transport decision is confirmed. Check its retained original again to refresh the Trip.'
          );
        }
        await fence();
      }
      return result;
    };
    return {
      kind: 'recovery' as const,
      current,
      close: () => abort.abort(),
      original: structuredClone(binding.original),
      recovery: { check: () => run('check'), retry: () => run('retry'), cancel: () => run('cancel') },
    };
  }
  const initial = newTransportFormDraft();
  initial.header.type = item.reviewed.type;
  const reservationId = initial.reservation_id,
    form = await openObservedTransportDocument(repo, { tripId: trip }, lifetime.hydrate, {
      qualified: true,
      source: lifetime.source,
      disposed: () => !current(),
      importReview: ref,
    });
  try {
    await fence();
  } catch (error) {
    form.close();
    throw error;
  }
  return {
    kind: 'form' as const,
    current,
    close: () => {
      abort.abort();
      form.close();
    },
    reviewed: structuredClone(item.reviewed),
    initial: structuredClone(initial),
    context: structuredClone(form.context),
    save: async (raw: unknown) => {
      await fence();
      const document = transportDocument.parse(raw);
      if (document.reservation_id !== reservationId)
        throw new FamilyApiError(
          409,
          'import_transport_identity',
          'The imported transport identity changed. Nothing was saved.'
        );
      return form.save(document);
    },
  };
}
