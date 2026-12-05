import type { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { openFamilyImportStore } from './bookingImportRetention';
import { importReviewedBooking, type BookingImportSaveReference } from './bookingImportSaveBinding';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { nativeDraftIdentity } from './importNativeDraftContract';
import { checkedNativeImportBinding } from './importNativeSaveBinding';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createTransportDocumentRecovery } from './transportDocumentRecovery';

type Lifetime = {
  source: () => string;
  disposed: () => boolean;
  hydrate: (trip: string) => Promise<void>;
  auth?: typeof stayAuthIdentity;
};
const changed = () =>
  new FamilyApiError(
    409,
    'import_native_recovery_changed',
    'The retained native import context changed. Keep its original work.'
  );
/** Cold reopen never opens a fresh create context or allocates another operation. */
export async function openNativeImportRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  reference: BookingImportSaveReference,
  lifetime: Lifetime
) {
  const ref = structuredClone(reference),
    store = await openFamilyImportStore(repo, trip),
    snapshot = await store.read(ref.jobId),
    item = importReviewedBooking(snapshot, ref, true),
    ids = (await repo.views()).ids,
    native = ids.register('trip', trip),
    origin = lifetime.source(),
    actor = await repo.session(),
    base = captureWriteSession(),
    abort = new AbortController();
  const current = () => {
    try {
      base.assertCurrent();
      store.assertCurrent();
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
  const binding = await checkedNativeImportBinding(repo, snapshot, item, native);
  await fence();
  const options = {
    owner: {
      ...base,
      assertCurrent: () => {
        if (!current()) throw changed();
      },
    },
    source: lifetime.source,
    disposed: () => !current(),
    signal: abort.signal,
    auth: lifetime.auth,
  };
  const recovery =
    binding.domain === 'transport'
      ? await createTransportDocumentRecovery(repo, binding.original, options)
      : await createBookingUnitRecovery(repo, binding.original, options);
  await fence();
  const run = async (action: 'check' | 'retry' | 'cancel') => {
    await fence();
    const now = await store.read(ref.jobId),
      latest = await checkedNativeImportBinding(repo, now, importReviewedBooking(now, ref, true), native);
    if (nativeDraftIdentity(latest) !== nativeDraftIdentity(binding)) throw changed();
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
          'The native import decision is confirmed. Check its unchanged retained original again to refresh the Trip.'
        );
      }
      await fence();
    }
    return result;
  };
  return {
    current,
    close: () => abort.abort(),
    original: structuredClone(binding.original),
    recovery: { check: () => run('check'), retry: () => run('retry'), cancel: () => run('cancel') },
  };
}
