import type { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { openFamilyImportStore } from './bookingImportRetention';
import {
  assertBookingImportSave,
  checkedImportBookingBinding,
  importReviewedBooking,
  type BookingImportSaveReference,
} from './bookingImportSaveBinding';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { openObservedBookingUnit } from './observedBookingUnit';
import { openObservedHotelBookingUnit } from './observedHotelBookingUnit';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

type Lifetime = {
  source: () => string;
  disposed: () => boolean;
  hydrate: (trip: string) => Promise<void>;
  auth?: typeof stayAuthIdentity;
};
const changed = () =>
  new FamilyApiError(
    409,
    'import_save_changed',
    'The retained import form ended. Its original work remains available for recovery.'
  );
/** Private integration path. Does not change import feature flags or install an application port. */
export async function openRetainedImportBookingSave(
  repo: FamilyFrontendRepository,
  trip: string,
  reference: BookingImportSaveReference,
  lifetime: Lifetime
) {
  const ref = structuredClone(reference),
    store = await openFamilyImportStore(repo, trip);
  const snapshot = await store.read(ref.jobId),
    item = importReviewedBooking(snapshot, ref, true);
  assertBookingImportSave(item);
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    native = ids.register('trip', trip);
  const origin = lifetime.source(),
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
    const binding = checkedImportBookingBinding(snapshot, item, native);
    const recovery = await createBookingUnitRecovery(repo, binding.original, {
      owner: {
        ...owner,
        assertCurrent: () => {
          if (!current()) throw changed();
        },
      },
      source: lifetime.source,
      disposed: () => !current(),
      signal: abort.signal,
      auth: lifetime.auth,
    });
    await fence();
    const run = async (action: 'check' | 'retry' | 'cancel') => {
      await fence();
      const result = await recovery[action]();
      await fence();
      if (result.status !== 'unknown') await refreshConfirmedImport(lifetime.hydrate, trip, fence);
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
  const hotel = item.reviewed.type === 'hotel';
  const openForm = hotel ? openObservedHotelBookingUnit : openObservedBookingUnit;
  const form = await openForm(
    repo,
    {
      tripId: trip,
      original: null,
      kind: hotel ? 'hotel' : 'ordinary',
      accommodations: [],
      places: [],
      withCheckInEnd: true,
    },
    lifetime.hydrate,
    {
      qualified: true,
      requireNativeControls: true,
      ordinary: true,
      timed: true,
      disposed: () => !current(),
      source: lifetime.source,
      auth: lifetime.auth,
      importReview: ref,
    }
  );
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
    form,
  };
}

async function refreshConfirmedImport(hydrate: Lifetime['hydrate'], trip: string, fence: () => Promise<void>) {
  try {
    await hydrate(trip);
  } catch {
    await fence();
    throw new FamilyApiError(
      409,
      'import_refresh_pending',
      'The original booking decision is confirmed. Check its retained original again to refresh the Trip.'
    );
  }
  await fence();
}
