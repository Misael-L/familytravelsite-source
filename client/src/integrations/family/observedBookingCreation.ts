import type { QueuedMutation } from '../../db/offlineDb';
import type { PlannerBookingRequest, PlannerBookingSession } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { bookingCreationCommand, bookingCreationIntent, type BookingCreationIntent } from './bookingCreationContract';
import { bookingOriginalIdentity, retainBookingCreation } from './bookingCreationQueue';
import { createBookingCreationRecovery } from './bookingCreationRecovery';
import { familyBookingCreationRepo } from './bookingCreationTransport';
import { nativeBookingCreation } from './nativeBookingCreation';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

/** Shared form protocol. Normal App admission also requires the backend capability declaration. */
export async function openObservedBookingCreation(
  repo: FamilyFrontendRepository, request: PlannerBookingRequest, hydrate: (trip: string) => Promise<void>,
  lifetime: { disposed: () => boolean; source: () => string; requireNativeControls?: boolean }
): Promise<PlannerBookingSession> {
  const { disposed, source, requireNativeControls = false } = lifetime;
  const captured = structuredClone(request), base = captureWriteSession(), capturedSource = source(), abort = new AbortController();
  const session = await repo.session(), ids = (await repo.views()).ids, trip = await repo.tripUuid(captured.tripId);
  const contextOwner = repo.captureContext(trip, { revision: false });
  const assertCurrent = () => {
    base.assertCurrent(); contextOwner.assertCurrent();
    if (abort.signal.aborted || disposed() || source() !== capturedSource ||
      String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip)))
      throw new FamilyApiError(409, 'booking_creation_changed', 'The original booking form changed. Open it again.');
    if (isEffectivelyOffline())
      throw new FamilyApiError(503, 'booking_creation_offline', 'Reconnect before saving this booking. Your form is still here.');
  };
  const owner = { ...base, assertCurrent };
  const fence = async () => {
    owner.assertCurrent();
    const now = await repo.session();
    if (abort.signal.aborted || disposed() || source() !== capturedSource || ids !== (await repo.views()).ids ||
      now.userId !== session.userId || now.familyId !== session.familyId || now.personId !== session.personId ||
      repo.getLayer(trip) !== 'published' || String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip)))
      throw new FamilyApiError(409, 'booking_creation_changed', 'The original booking form changed. Open it again.');
    owner.assertCurrent();
  };
  await fence();
  const context = await familyBookingCreationRepo.context(trip);
  await fence();
  if (context.scope.trip_id !== trip || context.scope.user_id !== session.userId || context.scope.family_id !== session.familyId ||
    context.scope.person_id !== session.personId || !context.admission.create ||
    (requireNativeControls && !context.native_controls))
    throw new FamilyApiError(403, 'booking_creation_admission', 'Booking creation is not available for this Trip.');
  let intent: BookingCreationIntent | undefined, row: QueuedMutation | undefined;
  let inFlight: ReturnType<PlannerBookingSession['save']> | undefined;
  return {
    close: () => abort.abort(),
    save: async (data, effects) => {
      await fence();
      const booking = nativeBookingCreation(data, effects);
      if (intent && bookingOriginalIdentity(booking) !== bookingOriginalIdentity(intent.command.booking))
        throw new FamilyApiError(409, 'booking_creation_retry_changed', 'Retry the original booking unchanged or resolve it before starting another.');
      intent ??= bookingCreationIntent.parse({ format: 'family.booking-create-intent.v1', source_url: capturedSource,
        command: bookingCreationCommand.parse({ format: 'family.booking-create.v1', operation_id: crypto.randomUUID(),
          reservation_id: crypto.randomUUID(), scope: context.scope, observation: context.observation, booking }) });
      if (inFlight !== undefined) return inFlight;
      const p = intent;
      const execute = async () => {
        await fence();
        row ??= await retainBookingCreation(owner, p, ids.register('trip', trip));
        await fence();
        const recovery = await createBookingCreationRecovery(repo, row, { owner, source, disposed, signal: abort.signal });
        const outcome = await recovery.retry();
        await fence();
        if (outcome.status !== 'committed')
          throw new FamilyApiError(409, 'booking_creation_cancelled', 'This original booking was cancelled. Open a new form to start another.');
        try { await hydrate(trip); } catch {
          await fence();
          throw new FamilyApiError(409, 'booking_creation_refresh', 'The booking was saved. Retry the original save to refresh its details.');
        }
        await fence();
        const saved = useTripStore.getState().reservations.find((r) => r.id === ids.register('reservation', p.command.reservation_id));
        if (!saved) throw new FamilyApiError(409, 'booking_creation_refresh', 'The saved booking could not be refreshed. Retry the original save.');
        return structuredClone(saved);
      };
      inFlight = execute();
      try { return await inFlight; } finally { inFlight = undefined; }
    },
  };
}
