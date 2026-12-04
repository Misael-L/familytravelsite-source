import type { checkedCompletePlannerView } from './completePlannerContract';
import type { FamilyIdentityRegistry } from './identity';
export type RetainedOrdinaryLinks = ReadonlyMap<number, { place: number | null; visit: number | null }>;
/** Only an already checked complete packet can authorize a retained booking link.
 * Hotel venue allowances require the explicit v5 classification; old generations keep their scope.
 * These references never enter the active pool or authorize another resource row. */
export function retainedOrdinaryBookingLinks(
  view: Awaited<ReturnType<typeof checkedCompletePlannerView>>['view'] | undefined,
  ids: FamilyIdentityRegistry
): RetainedOrdinaryLinks {
  const result = new Map<number, { place: number | null; visit: number | null }>();
  if (!view || !('booking_references' in view)) return result;
  for (const booking of view.transport.booking_view.bookings) {
    const hotel =
      (view.format === 'family.complete-planner-view.v5' || view.format === 'family.complete-planner-view.v6') &&
      booking.record.type === 'hotel';
    if (!hotel && !['restaurant', 'event', 'tour', 'parking', 'other'].includes(booking.record.type)) continue;
    const venue = view.booking_venues.find((v) => v.reservation_id === booking.record.id)?.venue;
    const location = view.booking_references.locations.find((l) => l.id === venue?.location_id);
    const visit = view.booking_references.visits.find((v) => v.id === booking.record.schedule_item_id);
    result.set(ids.register('reservation', booking.record.id), {
      place: location?.deleted_at ? ids.register('place', location.id) : null,
      visit: visit?.deleted_at ? ids.register('assignment', visit.id) : null,
    });
  }
  return result;
}
