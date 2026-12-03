import type { QueuedMutation } from '../../db/offlineDb';
import type { PlannerBookingConversionSession, PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { prepareBookingConversion } from './bookingConversionDraft';
import { bookingConversionIntent, type BookingConversionIntent } from './bookingConversionUnitContract';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { captureBookingUnitForm } from './observedBookingUnit';
import type { FamilyFrontendRepository } from './repository';

/** A separate explicit opening; an ordinary type field never becomes a conversion writer. */
export async function openObservedBookingConversion(
  repo: FamilyFrontendRepository,
  request: PlannerBookingRequest,
  hydrate: (trip: string) => Promise<void>,
  lifetime: Parameters<typeof captureBookingUnitForm>[2]
): Promise<PlannerBookingConversionSession> {
  const { origin, trip, ids, reservation, c, fence, owner, abort } = await captureBookingUnitForm(repo, request, {
    ...lifetime,
    conversion: true,
  });
  if (c.format !== 'family.booking-unit-context.v6')
    bookingUnitFailure('The complete saved booking conversion context is required.');
  let original: BookingConversionIntent | undefined, row: QueuedMutation | undefined;
  let flight: ReturnType<PlannerBookingConversionSession['save']> | undefined;
  return {
    context: structuredClone(c),
    people: c.roster.map((id, index) => ({
      person_id: id,
      label: request.people?.find((p) => p.id === ids.register('person', id))?.username || `Trip traveler ${index + 1}`,
    })),
    close: () => abort.abort(),
    save: async (draft) => {
      await fence(true);
      const desired = prepareBookingConversion(c, draft);
      if (original) {
        const { publication, booking, travelers, conversion } = original.command;
        if (
          bookingUnitOriginalIdentity(desired) !==
          bookingUnitOriginalIdentity({ publication, booking, travelers, conversion })
        )
          bookingUnitFailure(
            'Retry the original conversion unchanged, or resolve it before choosing different changes.'
          );
      }
      original ??= bookingConversionIntent.parse({
        format: 'family.booking-unit-intent.v6',
        source_url: origin,
        command: {
          format: 'family.booking-unit.v6',
          action: 'update',
          operation_id: crypto.randomUUID(),
          reservation_id: reservation,
          scope: c.scope,
          observation: c.observation,
          ...desired,
        },
      });
      if (flight !== undefined) return flight;
      const p = original;
      const execute = async () => {
        await fence(true);
        row ??= await retainBookingUnit(owner, p, ids.register('trip', trip));
        await fence(true);
        const recovery = await createBookingUnitRecovery(repo, row, {
          owner,
          source: lifetime.source,
          disposed: lifetime.disposed,
          signal: abort.signal,
          auth: lifetime.auth,
        });
        const result = await recovery.retry();
        await fence(true);
        if (result.status !== 'committed' && result.status !== 'proposed')
          bookingUnitFailure('This conversion was cancelled or rejected. Open a new form.');
        try {
          await hydrate(trip);
        } catch {
          await fence(true);
          bookingUnitFailure('The conversion decision is confirmed. Retry the unchanged original to refresh the Trip.');
        }
        await fence(true);
        if (result.status === 'proposed') return { status: 'proposed' as const, operationId: p.command.operation_id };
        const saved = useTripStore
          .getState()
          .reservations.find((r) => r.id === ids.register('reservation', reservation));
        if (
          !saved ||
          saved.type !== p.command.conversion.to_type ||
          !('family_booking_allocation' in saved) ||
          !('family_booking_timing' in saved) ||
          (saved.type === 'hotel' && !('family_hotel_booking' in saved))
        )
          bookingUnitFailure(
            'The confirmed conversion needs its complete refreshed booking. Retry the unchanged original.'
          );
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
}
