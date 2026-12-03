import type { checkedCompletePlannerView } from './completePlannerContract';
import type { FamilyIdentityRegistry } from './identity';
import type { PlannerBookingRow } from './plannerBookingContract';
type View = Awaited<ReturnType<typeof checkedCompletePlannerView>>['view'];
/** Preserve the locked venue and retained stop; native numeric keys are presentation only. */
export function projectOrdinaryBooking(view: View, row: PlannerBookingRow, ids: FamilyIdentityRegistry) {
  if (!('booking_references' in view)) return {};
  const venue = view.booking_venues.find((v) => v.reservation_id === row.record.id)?.venue;
  if (!venue) return {};
  const location = venue.location_id ? view.booking_references.locations.find((l) => l.id === venue.location_id) : null;
  const visit = view.booking_references.visits.find((v) => v.id === row.record.schedule_item_id);
  return {
    ...(['restaurant', 'event', 'tour', 'parking', 'other'].includes(row.record.type)
      ? {
          place_id: venue.location_id
            ? ids.register('place', venue.location_id)
            : row.record.place_id
              ? ids.register('place', row.record.place_id)
              : null,
          location: venue.address_text,
        }
      : {}),
    ...(visit ? { assignment_id: ids.register('assignment', visit.id) } : {}),
    family_booking_venue: {
      venue: structuredClone(venue),
      location: structuredClone(location ?? null),
      visit: structuredClone(visit ?? null),
      trip_revision: view.revision,
    },
  };
}
