import { z } from 'zod';
import type { BookingConversionContext } from './bookingConversionContextContract';
import { bookingConversionCommand } from './bookingConversionUnitContract';
import {
  bookingTimingDraftChoice,
  bookingTimingDraftSchema,
  openingBookingTiming,
  type BookingTimingDraft,
} from './bookingTimingDraft';
import { bookingTypeConversionChoice } from './bookingTypeConversionContract';
import { bookingUnitFailure, bookingUnitPeople } from './bookingUnitContract';
import { bookingUnitOriginalIdentity as sameText } from './bookingUnitProtocol';
import {
  checkHotelLinks,
  draftLocation,
  draftStay,
  hotelBookingDraftSchema,
  openingHotelBooking,
  type HotelBookingInputContext,
} from './hotelBookingDraft';

export const bookingConversionDraft = z
  .object({
    to_type: bookingTypeConversionChoice.shape.to_type,
    reason: z.string(),
    publication: z.enum(['direct', 'propose']),
    title: z.string(),
    status: z.enum(['pending', 'confirmed']),
    notes: z.string(),
    url: z.string(),
    confirmation_code: z.string(),
    travelers: bookingUnitPeople,
    timing: bookingTimingDraftSchema,
    hotel: hotelBookingDraftSchema,
    visit_action: z.enum(['retain', 'set']),
    visit_id: z.string(),
  })
  .strict();
export type BookingConversionDraft = Omit<z.infer<typeof bookingConversionDraft>, 'timing'> & {
  timing: BookingTimingDraft;
};
/** Presentation-only inputs for shared controls, never a substitute RPC context. */
export function conversionHotelInput(c: BookingConversionContext): HotelBookingInputContext {
  return {
    action: c.action,
    state: c.state,
    hotel_venue: c.venue,
    stays: c.stays,
    linked_stay: c.linked_stay,
    references: c.references,
    days: c.days,
    reservation_id: c.reservation_id,
    admission: c.admission,
    stay_admission: c.admission,
    location_impacts: c.location_impacts,
    location_admission: c.location_admission,
  };
}
export function openingBookingConversion(c: BookingConversionContext): BookingConversionDraft {
  const b = c.state.booking.record;
  return bookingConversionDraft.parse({
    to_type: b.type === 'hotel' ? 'other' : 'hotel',
    reason: '',
    publication: c.admission.direct ? 'direct' : 'propose',
    title: b.title,
    status: b.status,
    notes: b.notes ?? '',
    url: b.url ?? '',
    confirmation_code: b.confirmation_code ?? '',
    travelers: [...c.state.travelers],
    timing: openingBookingTiming(c),
    hotel: openingHotelBooking(conversionHotelInput(c)),
    visit_action: 'retain',
    visit_id: b.schedule_item_id ?? '',
  }) as BookingConversionDraft;
}
export function conversionPublicationAllowed(
  c: BookingConversionContext,
  d: BookingConversionDraft,
  mode: 'direct' | 'propose'
) {
  return c.admission[mode] && (d.hotel.location_action === 'retain' || c.location_admission[mode]);
}
export function conversionNeedsExplicitVenue(c: BookingConversionContext) {
  const record = c.state.booking.record;
  return c.venue === null || record.hotel_id !== null || record.place_id !== null;
}
function conversionVenue(c: BookingConversionContext, d: BookingConversionDraft) {
  if (d.hotel.venue_action === 'retain') {
    if (conversionNeedsExplicitVenue(c))
      bookingUnitFailure(
        'Choose or clear the legacy booking venue explicitly before conversion. Original metadata stays preserved.'
      );
    return { kind: 'retain' as const };
  }
  const id = d.hotel.venue_location_id || null;
  if (
    id &&
    !(d.to_type === 'hotel' && d.hotel.location_action === 'create_manual' && id === d.hotel.new_location_id) &&
    !c.references.locations.some((l) => l.id === id && !l.deleted_at && !l.source_archived)
  )
    bookingUnitFailure('Choose an available saved place in this Trip.');
  return { kind: 'set' as const, value: { location_id: id, address_text: d.hotel.venue_address.trim() || null } };
}
function conversionStay(c: BookingConversionContext, d: BookingConversionDraft) {
  if (d.to_type !== 'hotel') {
    if (!['retain', 'unlink'].includes(d.hotel.stay_action) || d.hotel.location_action !== 'retain')
      bookingUnitFailure('Choose whether to detach the stay. Saved lodging details must remain unchanged.');
    if (c.linked_stay && d.hotel.stay_action !== 'unlink')
      bookingUnitFailure(
        'Explicitly detach the linked stay before converting this hotel. Its details and arrival are preserved.'
      );
    return { format: 'family.hotel-booking-companion.v1' as const, kind: d.hotel.stay_action as 'retain' | 'unlink' };
  }
  if (!['retain', 'link', 'create'].includes(d.hotel.stay_action))
    bookingUnitFailure('Choose an existing stay, create one, or keep this booking without a stay.');
  return draftStay(
    conversionHotelInput(c),
    d.hotel,
    d.hotel.location_action === 'create_manual' ? d.hotel.new_location_id : undefined
  );
}
export function prepareBookingConversion(c: BookingConversionContext, raw: unknown) {
  const parsed = bookingConversionDraft.safeParse(raw);
  if (!parsed.success)
    bookingUnitFailure(
      'Use the complete conversion form. Independent dates, costs, files or imports are not accepted.'
    );
  const d = parsed.data as BookingConversionDraft;
  if (!conversionPublicationAllowed(c, d, d.publication))
    bookingUnitFailure('Choose Direct or Propose permissions that cover all selected changes.');
  if (d.travelers.some((id) => !c.roster.includes(id))) bookingUnitFailure('Choose current Trip travelers.');
  if (sameText(d.hotel.dates) !== sameText(openingHotelBooking(conversionHotelInput(c)).dates))
    bookingUnitFailure('Choose reservation dates through the explicit timing controls.');
  const venue = conversionVenue(c, d),
    hotel = conversionStay(c, d);
  const visit =
    d.visit_action === 'retain' ? { kind: 'retain' as const } : { kind: 'set' as const, visit_id: d.visit_id || null };
  if (
    visit.kind === 'set' &&
    visit.visit_id &&
    !c.references.visits.some((v) => v.id === visit.visit_id && !v.deleted_at)
  )
    bookingUnitFailure('Choose an available visit in this Trip.');
  if (d.to_type === 'hotel' && (visit.kind === 'set' ? visit.visit_id : c.state.booking.record.schedule_item_id))
    bookingUnitFailure(
      'Explicitly clear the ordinary visit before converting to a hotel. Stay arrival is chosen separately.'
    );
  const location =
    d.to_type === 'hotel'
      ? draftLocation(conversionHotelInput(c), d.hotel)
      : { format: 'family.hotel-location-companion.v1' as const, kind: 'retain' as const };
  if (d.to_type === 'hotel')
    checkHotelLinks(conversionHotelInput(c), hotel, venue.kind === 'set' ? venue.value : c.venue);
  const choice = bookingTimingDraftChoice(c, d.timing);
  const conversion = bookingTypeConversionChoice.parse({
    format: 'family.booking-type-conversion-choice.v1',
    from_type: c.state.booking.record.type,
    to_type: d.to_type,
    reason: d.reason.trim(),
    timing: choice ? { kind: 'replace', choice } : { kind: 'retain' },
    venue,
    visit,
    hotel,
    location,
  });
  return {
    publication: d.publication,
    booking: conversionHeaderChanges(c, d),
    travelers: [...d.travelers],
    conversion,
  };
}

function conversionHeaderChanges(c: BookingConversionContext, d: BookingConversionDraft) {
  const before = c.state.booking.record,
    changes: Record<string, unknown> = {};
  for (const k of ['title', 'status', 'notes', 'url', 'confirmation_code'] as const) {
    const original = before[k] ?? '',
      value = d[k];
    if (value !== original) changes[k] = k === 'title' ? value.trim() : k === 'status' ? value : value || null;
  }
  return bookingConversionCommand.shape.booking.parse(changes);
}
