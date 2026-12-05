import type { QueuedMutation } from '../../db/offlineDb';
import type { PlannerBookingRequest, PlannerBookingSession } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { assertImportedHotelChoice, retainImportedBookingUnit } from './bookingImportSaveBinding';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { prepareHotelBooking } from './hotelBookingDraft';
import { hotelLocationIntent, type HotelLocationContext, type HotelLocationIntent } from './hotelLocationUnitContract';
import type { NativeImportRetention } from './importNativeWriter';
import { nativeBookingUnitPeople } from './nativeBookingUnit';
import { captureBookingUnitForm } from './observedBookingUnit';
import type { FamilyFrontendRepository } from './repository';

function newHotelOriginal(
  c: HotelLocationContext,
  origin: string,
  reservation: string,
  desired: ReturnType<typeof prepareHotelBooking> & { travelers: string[] }
) {
  return hotelLocationIntent.parse({
    format: 'family.booking-unit-intent.v5',
    source_url: origin,
    command: {
      format: 'family.booking-unit.v5',
      operation_id: crypto.randomUUID(),
      reservation_id: reservation,
      scope: c.scope,
      observation: c.observation,
      action: c.action,
      ...desired,
    },
  });
}
/** All hotel children share one retained original and one Direct/Propose result. */
export async function openObservedHotelBookingUnit(
  repo: FamilyFrontendRepository,
  request: PlannerBookingRequest,
  hydrate: (trip: string) => Promise<void>,
  lifetime: Parameters<typeof captureBookingUnitForm>[2]
): Promise<PlannerBookingSession> {
  const capturedSession = await captureBookingUnitForm(repo, request, {
    ...lifetime,
    hotel: true,
    ordinary: false,
    timed: false,
  });
  const { captured, origin, trip, ids, reservation, c, fence, owner, abort } = capturedSession;
  if (c.format !== 'family.booking-unit-context.v5')
    bookingUnitFailure('The hotel form requires its complete original context.');
  const importReview = lifetime.importReview && structuredClone(lifetime.importReview);
  const prepareNative = lifetime.nativeImport?.prepare;
  let retainNative: NativeImportRetention | undefined;
  let original: HotelLocationIntent | undefined, row: QueuedMutation | undefined;
  let flight: ReturnType<NonNullable<PlannerBookingSession['unit']>['save']> | undefined;
  const unit: NonNullable<PlannerBookingSession['unit']> = {
    initialTravelers: (c.state?.travelers ?? []).map((id) => ids.register('person', id)),
    hotel: structuredClone(c),
    publication: c.admission.direct ? 'direct' : 'propose',
    save: async (data, effects, selected) => {
      await fence();
      if (!Array.isArray(selected)) bookingUnitFailure('Use the complete explicit traveler selection.');
      const prepared = prepareHotelBooking(c, captured, data, effects),
        travelers = nativeBookingUnitPeople(ids, selected, c.roster);
      const desired = { ...prepared, travelers };
      if (importReview) {
        await assertImportedHotelChoice(repo, trip, importReview, desired.hotel.kind);
        await fence();
      }
      if (
        original &&
        bookingUnitOriginalIdentity(desired) !==
          bookingUnitOriginalIdentity({
            publication: original.command.publication,
            booking: original.command.booking,
            hotel: original.command.hotel,
            location: original.command.location,
            travelers: original.command.travelers,
          })
      )
        bookingUnitFailure(
          'Retry the original hotel booking and all companions unchanged, or resolve that original first.'
        );
      const admission = !original && prepareNative ? await prepareNative(c, desired) : undefined;
      await fence();
      if (!original) retainNative = admission;
      original ??= newHotelOriginal(c, origin, reservation, desired);
      if (
        bookingUnitOriginalIdentity(desired) !==
        bookingUnitOriginalIdentity({
          publication: original.command.publication,
          booking: original.command.booking,
          hotel: original.command.hotel,
          location: original.command.location,
          travelers: original.command.travelers,
        })
      )
        throw new Error('The concurrent save differs from the frozen original. Recover that original.');
      if (flight !== undefined) return flight;
      const p = original;
      const execute = async () => {
        await fence();
        row ??= retainNative
          ? await retainNative(owner, p, ids.register('trip', trip))
          : importReview
            ? await retainImportedBookingUnit(repo, owner, p, ids.register('trip', trip), importReview)
            : await retainBookingUnit(owner, p, ids.register('trip', trip));
        await fence();
        const recovery = await createBookingUnitRecovery(repo, row, {
          owner,
          source: lifetime.source,
          disposed: lifetime.disposed,
          signal: abort.signal,
          auth: lifetime.auth,
        });
        const result = await recovery.retry();
        await fence();
        if (!['committed', 'proposed'].includes(result.status))
          bookingUnitFailure('This hotel original was cancelled or rejected. Open a new form.');
        try {
          await hydrate(trip);
        } catch {
          await fence();
          bookingUnitFailure('The hotel decision is confirmed. Retry its unchanged original to refresh the Trip.');
        }
        await fence();
        if (result.status === 'proposed') return { status: 'proposed' as const, operationId: p.command.operation_id };
        const saved = useTripStore
          .getState()
          .reservations.find((r) => r.id === ids.register('reservation', reservation));
        if (!saved || !('family_hotel_booking' in saved) || !('family_booking_allocation' in saved))
          bookingUnitFailure('The confirmed hotel has no complete refreshed details. Retry its unchanged original.');
        return { status: 'committed' as const, reservation: structuredClone(saved) };
      };
      flight = execute();
      try {
        return await flight;
      } finally {
        flight = undefined;
      }
    },
  };
  return {
    close: () => abort.abort(),
    unit,
    save: async () => bookingUnitFailure('Use the complete shared hotel form and traveler selection.'),
  };
}
