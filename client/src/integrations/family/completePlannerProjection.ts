import type { TripMember } from '@trek/shared';
import { accommodationSchema } from '@trek/shared';
import type { Accommodation, Reservation } from '../../types';
import type { checkedCompletePlannerView } from './completePlannerContract';
import { projectHotelBooking } from './hotelBookingProjection';
import type { FamilyIdentityRegistry } from './identity';
import { projectOrdinaryBooking } from './ordinaryBookingProjection';
import { projectBooking } from './plannerBookings';
import { FamilyApiError } from './repository';
import type { StayWorkspaceRow } from './stayWorkspacePort';
import type { FamilyViews } from './views';

/** Assignment identity comes from the locked packet; optional signed avatars come
 * from the already-authorized member read, matched by the canonical Person key. */
export function bookingTravelerPresentation(reservations: Reservation[], members: TripMember[]) {
  const people = new Map(members.map((m) => [m.id, m]));
  return reservations.map((r) =>
    !('family_booking_allocation' in r)
      ? r
      : {
          ...r,
          travelers: r.travelers?.map((p) => {
            const member = people.get(p.user_id);
            return member ? { ...p, avatar: member.avatar, avatar_url: member.avatar_url } : p;
          }),
        }
  );
}
export type CompleteAccommodation = Accommodation & { family_lodging: StayWorkspaceRow };
function stayAnchors(
  row: StayWorkspaceRow,
  days: Awaited<ReturnType<typeof checkedCompletePlannerView>>['planner']['state']['days']
) {
  const dates = row.calendar.dates;
  const start =
    dates.kind === 'trip_days' ? dates.arrival.id : days.find((d) => d.civil_day === dates.arrival_date)?.id;
  const end =
    dates.kind === 'trip_days' ? dates.departure.id : days.find((d) => d.civil_day === dates.departure_date)?.id;
  return start && end ? { start, end } : null;
}
/** Keep every stay in the complete view; off-calendar civil spans have no fabricated native day identities. */
export function projectCompleteLodgings(
  checked: Awaited<ReturnType<typeof checkedCompletePlannerView>>,
  ids: FamilyIdentityRegistry
) {
  const view = checked.view,
    days = checked.planner.state.days;
  const accommodations: CompleteAccommodation[] = [],
    unplacedStayIds: string[] = [];
  for (const row of view.lodgings.stays) {
    const anchors = stayAnchors(row, days);
    if (!anchors) {
      unplacedStayIds.push(row.calendar.stay_id);
      continue;
    }
    const stay = accommodationSchema.parse({
      id: ids.register('stay', row.calendar.stay_id),
      trip_id: ids.register('trip', view.scope.trip_id),
      place_id: ids.register('place', row.location.id),
      start_day_id: ids.register('day', anchors.start),
      end_day_id: ids.register('day', anchors.end),
      check_in: row.fields.check_in_time,
      check_in_end: row.fields.check_in_window_end,
      check_out: row.fields.check_out_time,
      confirmation: row.booking?.record.confirmation_code ?? null,
      notes: row.fields.notes,
      place_name: row.location.name,
      place_address: row.location.address,
      place_image: null,
      place_lat: row.location.latitude,
      place_lng: row.location.longitude,
      reservation_title: row.booking?.record.title ?? null,
    });
    accommodations.push({ ...stay, family_lodging: structuredClone(row) });
  }
  return {
    accommodations,
    familyLodgings: structuredClone(view.lodgings),
    unplacedStayIds,
    generation: crypto.randomUUID(),
  };
}
export function projectCompleteReservations(
  checked: Awaited<ReturnType<typeof checkedCompletePlannerView>>,
  views: FamilyViews
) {
  const { packet, documents, conversions, origins } = checked.transport;
  const roster =
    checked.view.format !== 'family.complete-planner-view.v1'
      ? new Map(checked.view.booking_roster.map((r) => [r.person_id, r]))
      : null;
  const allocations =
    checked.view.format !== 'family.complete-planner-view.v1'
      ? new Map(checked.view.booking_allocations.map((r) => [r.reservation_id, r.person_ids]))
      : null;
  const links = new Map(checked.view.stay_links.map((link) => [link.reservation_id, link]));
  const placed = new Set(
    checked.view.lodgings.stays
      .filter((row) => stayAnchors(row, checked.planner.state.days))
      .map((row) => row.calendar.stay_id)
  );
  return packet.bookings.map((row) => {
    const link = links.get(row.record.id);
    const personIds = allocations?.get(row.record.id);
    const timing =
      'booking_timings' in checked.view
        ? checked.view.booking_timings.find((t) => t.reservation_id === row.record.id)
        : undefined;
    if ('booking_timings' in checked.view && !timing)
      throw new FamilyApiError(502, 'booking_timing_incomplete', 'The complete booking timing is missing.');
    if (allocations && !personIds)
      throw new FamilyApiError(502, 'booking_allocations_incomplete', 'The complete booking allocation is missing.');
    const travelers = personIds?.map((id) => {
      const person = roster?.get(id);
      if (!person) throw new FamilyApiError(502, 'booking_person_missing', 'The allocated Person is missing.');
      return {
        user_id: views.ids.register('person', id),
        username: person.display_name,
        is_guest: person.is_guest ? 1 : 0,
      };
    });
    return {
      ...projectBooking(row, packet, views, documents.get(row.record.id)),
      ...(personIds
        ? {
            travelers,
            family_booking_allocation: {
              person_ids: structuredClone(personIds),
              trip_revision: checked.view.revision,
            },
          }
        : {}),
      ...projectOrdinaryBooking(checked.view, row, views.ids),
      ...projectHotelBooking(checked.view, row, views.ids),
      ...(timing
        ? {
            family_booking_timing: {
              ...structuredClone(timing),
              trip_revision: checked.view.revision,
            },
          }
        : {}),
      // A native hotel card can attach only to a placed active lodging. Retained
      // or off-calendar associations stay explicit in the complete canonical link.
      accommodation_id:
        link?.state === 'active' && placed.has(link.stay_id) ? views.ids.register('stay', link.stay_id) : null,
      ...(link ? { family_stay_link: structuredClone(link) } : {}),
      ...(conversions.has(row.record.id)
        ? { family_transport_conversion: structuredClone(conversions.get(row.record.id)) }
        : {}),
      ...(origins.has(row.record.id)
        ? { family_transport_copy_origin: structuredClone(origins.get(row.record.id)) }
        : {}),
    };
  });
}
