import { z } from 'zod';
import { bookingReferences, bookingVenue } from './ordinaryBookingContract';
import { locationId } from './planLocationContract';
import type { PlannerBookingRow } from './plannerBookingContract';
import { FamilyApiError } from './repository';
import type { stayManagementView } from './stayChangeContract';

/** Every booking is represented. Hotel null means unclassified legacy venue;
 * the explicit empty pair means a classified clear. Never collapse those states. */
export const completeHotelBookingVenues = z
  .array(z.object({ reservation_id: locationId, venue: bookingVenue.nullable() }).strict())
  .max(2000);
type References = z.infer<typeof bookingReferences>;
type Stays = z.infer<typeof stayManagementView>['stays'];
const refuse = (): never => {
  throw new FamilyApiError(
    502,
    'complete_hotel_booking_inconsistent',
    'The hotel booking facts disagree. Reload the Trip.'
  );
};
export function checkHotelBookingVenue(
  row: PlannerBookingRow,
  venue: z.infer<typeof bookingVenue> | null | undefined,
  refs: References,
  stays: Stays,
  link: { stay_id: string; state: 'active' | 'retained' } | undefined
) {
  if (row.record.type !== 'hotel' || venue === undefined) refuse();
  if (row.record.schedule_item_id && !refs.visits.some((v) => v.id === row.record.schedule_item_id)) refuse();
  if (!venue?.location_id) return; // Address-only, classified clear or unclassified legacy.
  const location = refs.locations.find((l) => l.id === venue.location_id);
  if (
    !location ||
    !['manual', 'hotel'].includes(location.source.kind) ||
    (row.record.hotel_id !== null && (location.source.kind !== 'hotel' || location.source.id !== row.record.hotel_id))
  )
    refuse();
  if (link?.state === 'active') {
    const stay = stays.find((s) => s.calendar.stay_id === link.stay_id);
    if (!stay || stay.location.id !== venue.location_id) refuse();
  }
  // A retained stay's contents are not active choices. Its identity is checked
  // by the complete link registry; final venue/stay consistency is also a DB constraint.
}
