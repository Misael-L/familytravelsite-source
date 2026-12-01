import { accommodationSchema } from '@trek/shared';
import type { Accommodation } from '../../types';
import type { checkedCompletePlannerView } from './completePlannerContract';
import type { FamilyIdentityRegistry } from './identity';
import { projectBooking } from './plannerBookings';
import type { StayWorkspaceRow } from './stayWorkspacePort';
import type { FamilyViews } from './views';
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
  const links = new Map(checked.view.stay_links.map((link) => [link.reservation_id, link]));
  const placed = new Set(
    checked.view.lodgings.stays
      .filter((row) => stayAnchors(row, checked.planner.state.days))
      .map((row) => row.calendar.stay_id)
  );
  return packet.bookings.map((row) => {
    const link = links.get(row.record.id);
    return {
      ...projectBooking(row, packet, views, documents.get(row.record.id)),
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
