import { z } from 'zod';
import type { PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { bookingDates } from './bookingCalendarContract';
import { bookingUnitFailure } from './bookingUnitContract';
import { hotelBookingCompanion, hotelStayTarget } from './hotelBookingCompanionContract';
import {
  hotelLocationChanges,
  hotelLocationCommand,
  hotelLocationCompanion,
  type HotelLocationContext,
} from './hotelLocationUnitContract';
import { bookingJson } from './nativeBookingDetails';
/** Pure form inputs; no protocol format, server scope or observation is fabricated. */
export type HotelBookingInputContext = Pick<
  HotelLocationContext,
  | 'action'
  | 'state'
  | 'hotel_venue'
  | 'stays'
  | 'linked_stay'
  | 'references'
  | 'days'
  | 'reservation_id'
  | 'admission'
  | 'stay_admission'
  | 'location_impacts'
  | 'location_admission'
>;
const id = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const text = z.string();
export const hotelBookingDraftSchema = z
  .object({
    publication: z.enum(['direct', 'propose']),
    dates: bookingDates,
    venue_action: z.enum(['retain', 'set']),
    venue_location_id: text,
    venue_address: text,
    stay_action: z.enum(['retain', 'unlink', 'link', 'create', 'update']),
    stay_id: text,
    stay_location_id: text,
    date_kind: z.enum(['trip_days', 'civil']),
    arrival_day_id: text,
    departure_day_id: text,
    arrival_date: text,
    departure_date: text,
    check_in_time: text,
    check_in_window_end: text,
    check_out_time: text,
    window_next_day: z.boolean(),
    time_zone: text,
    stay_notes: text,
    arrival_policy: z.enum(['preserve', 'ensure', 'release']),
    new_stay_id: id,
    new_arrival_id: id,
    location_action: z.enum(['retain', 'create_manual', 'update']),
    new_location_id: id,
    location_label: text,
    location_address: text,
    latitude: text,
    longitude: text,
    location_changes: hotelLocationChanges,
    affected_ack: z.boolean(),
  })
  .strict();
export type HotelBookingDraft = z.infer<typeof hotelBookingDraftSchema>;
const nullable = (value: string) => value.trim() || null;
const clock = (value: string) => (value === '' ? null : value.length === 5 ? `${value}:00` : value);
const retained = { format: 'family.hotel-booking-companion.v1' as const, kind: 'retain' as const };
export function currentHotelStay(c: HotelBookingInputContext) {
  return c.linked_stay?.active ? c.stays.find((s) => s.calendar.stay_id === c.linked_stay?.stay_id) : undefined;
}
function targetOf(c: HotelBookingInputContext) {
  const stay = currentHotelStay(c);
  return stay
    ? hotelStayTarget.parse({
        id: stay.calendar.stay_id,
        location_id: stay.location.id,
        dates: stay.calendar.dates,
        ...stay.fields,
      })
    : undefined;
}
const emptyText = (value: string | null | undefined) => value ?? '';
function openingStayGuidance(t: ReturnType<typeof targetOf>) {
  const d = t?.dates;
  return {
    date_kind: d?.kind ?? 'trip_days',
    arrival_day_id: d?.kind === 'trip_days' ? d.arrival.id : '',
    departure_day_id: d?.kind === 'trip_days' ? d.departure.id : '',
    arrival_date: d?.kind === 'civil' ? d.arrival_date : '',
    departure_date: d?.kind === 'civil' ? d.departure_date : '',
    check_in_time: emptyText(t?.check_in_time),
    check_in_window_end: emptyText(t?.check_in_window_end),
    check_out_time: emptyText(t?.check_out_time),
    window_next_day: t?.check_in_window_end_day_offset === 1,
    time_zone: emptyText(t?.time_zone),
    stay_notes: emptyText(t?.notes),
  };
}
export function openingHotelBooking(c: HotelBookingInputContext): HotelBookingDraft {
  const t = targetOf(c);
  return hotelBookingDraftSchema.parse({
    publication: c.admission.direct ? 'direct' : 'propose',
    dates: { start_date: c.state?.booking.dates.start_date ?? null, end_date: c.state?.booking.dates.end_date ?? null },
    venue_action: c.action === 'create' ? 'set' : 'retain',
    venue_location_id: c.hotel_venue?.location_id ?? '',
    venue_address: c.hotel_venue?.address_text ?? '',
    stay_action: 'retain',
    stay_id: c.linked_stay?.stay_id ?? '',
    stay_location_id: t?.location_id ?? c.hotel_venue?.location_id ?? '',
    ...openingStayGuidance(t),
    arrival_policy: 'preserve',
    new_stay_id: crypto.randomUUID(),
    new_arrival_id: crypto.randomUUID(),
    location_action: 'retain',
    new_location_id: crypto.randomUUID(),
    location_label: '',
    location_address: '',
    latitude: '',
    longitude: '',
    location_changes: {},
    affected_ack: false,
  });
}
export function hotelPublicationAllowed(c: HotelBookingInputContext, d: HotelBookingDraft, mode: 'direct' | 'propose') {
  return (
    c.admission[mode] &&
    (d.stay_action === 'retain' || c.stay_admission[mode]) &&
    (d.location_action === 'retain' || c.location_admission[mode])
  );
}
const headerSchema = z
  .object({
    type: z.literal('hotel'),
    title: z.string(),
    status: z.enum(['pending', 'confirmed']),
    confirmation_number: z.string().nullable(),
    notes: z.string().nullable(),
    url: z.string().nullable(),
  })
  .strict();
/** Qualified forms send only their shared header and explicit hotel draft. The
 * old metadata/create_accommodation builder is never a child of this protocol. */
export function hotelBookingHeaderData(form: {
  type: unknown;
  title: unknown;
  status: unknown;
  confirmation_number?: unknown;
  notes?: unknown;
  url?: unknown;
}): Record<string, unknown> {
  return {
    type: form.type,
    title: form.title,
    status: form.status,
    confirmation_number: form.confirmation_number ?? '',
    notes: form.notes ?? '',
    url: form.url ?? '',
  };
}
function requireLocation(c: HotelBookingInputContext, value: string, retainedAllowed = false, newId?: string) {
  if (newId && value === newId) return value;
  const l = c.references.locations.find((l) => l.id === value);
  if (
    !l ||
    !['manual', 'hotel'].includes(l.source.kind) ||
    ((l.deleted_at || l.source_archived) && !(retainedAllowed && value === c.hotel_venue?.location_id))
  )
    bookingUnitFailure(
      'Choose an available lodging in this Trip. Retained links can be kept without changing their lodging.'
    );
  return l.id;
}
export function draftLocation(c: HotelBookingInputContext, d: HotelBookingDraft) {
  const format = 'family.hotel-location-companion.v1' as const;
  if (d.location_action === 'retain') return { format, kind: 'retain' as const };
  if (d.venue_action !== 'set')
    bookingUnitFailure('Explicitly set the booking venue before creating or changing its saved place.');
  if (d.location_action === 'create_manual') {
    if (d.venue_location_id !== d.new_location_id)
      bookingUnitFailure('Select the new saved lodging as this booking venue.');
    if ((d.latitude === '') !== (d.longitude === ''))
      bookingUnitFailure('Provide both coordinates, or leave both unknown.');
    return hotelLocationCompanion.parse({
      format,
      kind: 'create_manual',
      location_id: d.new_location_id,
      label: d.location_label.trim(),
      address: nullable(d.location_address),
      coordinates: d.latitude === '' ? null : { latitude: d.latitude, longitude: d.longitude },
    });
  }
  const location = requireLocation(c, d.venue_location_id),
    impact = c.location_impacts.find((i) => i.location_id === location);
  if (!d.affected_ack || !impact)
    bookingUnitFailure('Acknowledge the affected stays, visits and bookings before changing their shared place.');
  const changes = { ...d.location_changes };
  for (const k of ['label', 'address'] as const) if (typeof changes[k] === 'string') changes[k] = nullable(changes[k]);
  const l = c.references.locations.find((l) => l.id === location);
  if (l?.source.kind === 'manual' && changes.label === null) bookingUnitFailure('A manual lodging must keep its name.');
  return hotelLocationCompanion.parse({
    format,
    kind: 'update',
    location_id: location,
    changes,
    affected: structuredClone(impact.affected),
  });
}
export function draftStay(c: HotelBookingInputContext, d: HotelBookingDraft, newLocation?: string) {
  if (d.stay_action === 'retain') return retained;
  const format = retained.format;
  if (c.linked_stay && !c.linked_stay.active)
    bookingUnitFailure('Restore the retained stay before changing its relationship.');
  if (d.stay_action === 'unlink') return { format, kind: 'unlink' as const };
  if (d.stay_action === 'link') {
    const s = c.stays.find((s) => s.calendar.stay_id === d.stay_id);
    if (!s || (s.booking && s.booking.record.id !== c.reservation_id))
      bookingUnitFailure('Choose an available existing stay in this Trip.');
    return { format, kind: 'link' as const, stay_id: d.stay_id };
  }
  const before = targetOf(c);
  if (d.stay_action === 'update' && (!before || d.stay_id !== before.id))
    bookingUnitFailure('Only the original active linked stay can be edited here.');
  const observedDay = (value: string) => {
    const day = c.days.find((day) => day.id === value);
    if (!day) bookingUnitFailure('Choose the observed Trip arrival and departure days.');
    return { id: day.id, day_index: day.day_index, civil_day: day.civil_day };
  };
  const dates =
    d.date_kind === 'civil'
      ? { kind: 'civil', arrival_date: d.arrival_date, departure_date: d.departure_date }
      : { kind: 'trip_days', arrival: observedDay(d.arrival_day_id), departure: observedDay(d.departure_day_id) };
  const target = hotelStayTarget.parse({
    id: d.stay_action === 'create' ? d.new_stay_id : d.stay_id,
    location_id: requireLocation(c, d.stay_location_id, false, newLocation),
    dates,
    check_in_time: clock(d.check_in_time),
    check_in_window_end: clock(d.check_in_window_end),
    check_out_time: clock(d.check_out_time),
    check_in_window_end_day_offset: d.window_next_day ? 1 : 0,
    time_zone: nullable(d.time_zone),
    notes: before && d.stay_notes === (before.notes ?? '') ? before.notes : nullable(d.stay_notes),
  });
  const arrival =
    d.arrival_policy === 'ensure' ? { policy: 'ensure', visit_id: d.new_arrival_id } : { policy: d.arrival_policy };
  if (d.stay_action === 'create') return hotelBookingCompanion.parse({ format, kind: 'create', target, arrival });
  const changes = Object.fromEntries(
    Object.entries(target).filter(([k, v]) => k !== 'id' && bookingJson(v) !== bookingJson(before[k]))
  );
  return hotelBookingCompanion.parse({ format, kind: 'update', stay_id: d.stay_id, changes, arrival });
}
function bookingHeaderChanges(
  c: HotelBookingInputContext,
  request: PlannerBookingRequest,
  d: HotelBookingDraft,
  header: z.infer<typeof headerSchema>,
  selectedVenue: HotelLocationContext['hotel_venue']
) {
  const fields = {
    title: header.title.trim(),
    status: header.status,
    confirmation_code: header.confirmation_number || null,
    notes: header.notes || null,
    url: header.url || null,
  };
  let booking: Record<string, unknown>;
  if (c.action === 'create') {
    if (request.original || d.venue_action !== 'set')
      bookingUnitFailure('A new hotel requires its complete explicit venue.');
    booking = { type: 'hotel', ...fields, dates: d.dates, venue: selectedVenue };
  } else {
    if (!c.state || !request.original) bookingUnitFailure('Open the original hotel booking again.');
    const before = hotelBookingHeaderData(request.original),
      mapping = {
        title: 'title',
        status: 'status',
        confirmation_number: 'confirmation_code',
        notes: 'notes',
        url: 'url',
      };
    booking = {};
    for (const [native, column] of Object.entries(mapping))
      if (bookingJson(header[native]) !== bookingJson(before[native])) booking[column] = fields[column];
    if (
      bookingJson(d.dates) !==
      bookingJson({ start_date: c.state.booking.dates.start_date, end_date: c.state.booking.dates.end_date })
    )
      booking.dates = d.dates;
    if (d.venue_action === 'set') booking.venue = selectedVenue;
  }
  return booking;
}
export function checkHotelLinks(
  c: HotelBookingInputContext,
  hotel: z.infer<typeof hotelBookingCompanion>,
  selectedVenue: HotelLocationContext['hotel_venue']
) {
  const finalStayLocation =
    hotel.kind === 'create'
      ? hotel.target.location_id
      : hotel.kind === 'update'
        ? (hotel.changes.location_id ?? currentHotelStay(c)?.location.id)
        : hotel.kind === 'link'
          ? c.stays.find((s) => s.calendar.stay_id === hotel.stay_id)?.location.id
          : hotel.kind === 'retain'
            ? currentHotelStay(c)?.location.id
            : undefined;
  if (selectedVenue?.location_id && finalStayLocation && selectedVenue.location_id !== finalStayLocation)
    bookingUnitFailure('The booking venue and linked stay must use the same lodging.');
  if (
    c.linked_stay &&
    !c.linked_stay.active &&
    (selectedVenue?.location_id ?? null) !== (c.hotel_venue?.location_id ?? null)
  )
    bookingUnitFailure('Restore the retained stay before choosing a different lodging.');
}
export function prepareHotelBooking(
  c: HotelLocationContext,
  request: PlannerBookingRequest,
  data: Record<string, unknown>,
  effects: readonly string[]
) {
  if (effects.some((e) => e !== 'travelers'))
    bookingUnitFailure(
      'Files, costs and imported effects require their own qualified workflow. No partial hotel save.'
    );
  const parsed = headerSchema.extend({ family_hotel: hotelBookingDraftSchema }).strict().safeParse(data);
  if (!parsed.success)
    bookingUnitFailure(
      'Use the complete shared hotel form. Raw metadata and independent child saves are not accepted.'
    );
  const { family_hotel: d, ...header } = parsed.data;
  if (!hotelPublicationAllowed(c, d, d.publication))
    bookingUnitFailure(
      'The selected changes need the matching Direct or Propose permissions. Choose an available publication mode.'
    );
  const location = draftLocation(c, d),
    newLocation = location.kind === 'create_manual' ? location.location_id : undefined,
    hotel = draftStay(c, d, newLocation);
  const selectedVenue =
    d.venue_action === 'set'
      ? {
          location_id: d.venue_location_id ? requireLocation(c, d.venue_location_id, true, newLocation) : null,
          address_text: nullable(d.venue_address),
        }
      : c.hotel_venue;
  checkHotelLinks(c, hotel, selectedVenue);
  const booking = bookingHeaderChanges(c, request, d, header, selectedVenue);
  return {
    publication: d.publication,
    booking:
      c.action === 'create'
        ? hotelLocationCommand.options[0].shape.booking.parse(booking)
        : hotelLocationCommand.options[1].shape.booking.parse(booking),
    hotel,
    location,
  };
}
