import type { z } from 'zod';
import type { checkedCompletePlannerView } from './completePlannerContract';
import type { FamilyIdentityRegistry } from './identity';
import type { bookingVenue } from './ordinaryBookingContract';
import type { PlanLocation } from './planLocationContract';
import type { PlannerBookingRow } from './plannerBookingContract';
import { FamilyApiError } from './repository';

type View = Awaited<ReturnType<typeof checkedCompletePlannerView>>['view'];
/** Native IDs are presentation keys. Retain independent address classification,
 * same-Trip location and active/retained stay identity for a fresh observed form. */
export type HotelBookingSnapshot = {
  venue: z.infer<typeof bookingVenue> | null;
  location: PlanLocation | null;
  linked_stay: { stay_id: string; active: boolean } | null;
  trip_revision: number;
};
type HotelBookingProjection = {
  family_hotel_booking?: HotelBookingSnapshot;
  location?: string | null;
  place_id?: number | null;
};
export function projectHotelBooking(
  view: View,
  row: PlannerBookingRow,
  ids: FamilyIdentityRegistry
): HotelBookingProjection {
  if (!('booking_conversion_provenance' in view) && view.format !== 'family.complete-planner-view.v5') return {};
  if (row.record.type !== 'hotel') return {};
  const entry = view.booking_venues.find((v) => v.reservation_id === row.record.id);
  if (!entry) throw new FamilyApiError(502, 'hotel_venue_incomplete', 'The complete hotel venue is missing.');
  const venue = entry.venue,
    location = venue?.location_id ? view.booking_references.locations.find((l) => l.id === venue.location_id) : null,
    bound = view.stay_links.find((l) => l.reservation_id === row.record.id);
  return {
    // Classification owns its address, even when explicitly empty. Never copy
    // the saved place's address or rewrite unknown legacy metadata as this fact.
    ...(venue !== null
      ? { location: venue.address_text, place_id: venue.location_id ? ids.register('place', venue.location_id) : null }
      : {}),
    family_hotel_booking: {
      venue: structuredClone(venue),
      location: structuredClone(location ?? null),
      linked_stay: bound ? { stay_id: bound.stay_id, active: bound.state === 'active' } : null,
      trip_revision: view.revision,
    },
  };
}
