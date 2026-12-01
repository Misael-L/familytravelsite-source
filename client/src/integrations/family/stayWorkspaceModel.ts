import { stayChangeIntent } from './stayChangeContract';
import { stayCreationIntent } from './stayCreationContract';
import type { StayWorkspaceChoices, StayWorkspaceRow } from './stayWorkspacePort';

export type StayDraft = {
  id: string;
  bookingId: string;
  visitId: string;
  location: string;
  basis: 'trip_days' | 'civil';
  arrivalDay: string;
  departureDay: string;
  arrivalDate: string;
  departureDate: string;
  checkIn: string;
  windowEnd: string;
  checkOut: string;
  overnight: boolean;
  zone: string;
  notes: string;
  publication: 'direct' | 'propose';
  newBooking: boolean;
  bookingTitle: string;
  bookingStatus: 'pending' | 'confirmed';
  bookingStart: string;
  bookingEnd: string;
  bookingNotes: string;
  confirmation: string;
  bookingUrl: string;
  hotel: string;
  addArrival: boolean;
  arrivalPolicy: 'preserve' | 'ensure' | 'release';
};
const text = (value: string | null | undefined) => value ?? '';
function initialDates(c: StayWorkspaceChoices, row?: StayWorkspaceRow, dayId?: string) {
  const selected = dayId ? c.days.findIndex((d) => d.id === dayId) : 0;
  if (selected < 0) throw new Error('The selected lodging day changed. Reopen the Trip.');
  const dates = row?.calendar.dates,
    a = c.days[selected] ?? { id: '', civil_day: null },
    d = c.days[selected + 1] ?? a;
  const dated = dates?.kind === 'civil' ? dates : null,
    numbered = dates?.kind === 'trip_days' ? dates : null;
  return {
    basis: dates?.kind ?? ('trip_days' as const),
    arrivalDay: numbered ? numbered.arrival.id : text(a.id),
    departureDay: numbered ? numbered.departure.id : text(d.id),
    arrivalDate: dated ? dated.arrival_date : text(numbered?.arrival.civil_day ?? a.civil_day),
    departureDate: dated ? dated.departure_date : text(numbered?.departure.civil_day ?? d.civil_day),
  };
}
function initialGuidance(row?: StayWorkspaceRow) {
  const fields = row?.fields;
  return {
    checkIn: text(fields?.check_in_time),
    windowEnd: text(fields?.check_in_window_end),
    checkOut: text(fields?.check_out_time),
    overnight: fields?.check_in_window_end_day_offset === 1,
    zone: text(fields?.time_zone),
    notes: text(fields?.notes),
  };
}
export function stayDraft(choices: StayWorkspaceChoices, row?: StayWorkspaceRow, dayId?: string): StayDraft {
  return {
    id: row?.calendar.stay_id ?? crypto.randomUUID(),
    bookingId: crypto.randomUUID(),
    visitId: crypto.randomUUID(),
    location: row?.location.id ?? choices.locations[0]?.id ?? '',
    ...initialDates(choices, row, dayId),
    ...initialGuidance(row),
    publication: 'direct',
    newBooking: false,
    bookingTitle: '',
    bookingStatus: 'pending',
    bookingStart: '',
    bookingEnd: '',
    bookingNotes: '',
    confirmation: '',
    bookingUrl: '',
    hotel: 'retain',
    addArrival: true,
    arrivalPolicy: 'preserve',
  };
}
const optional = (v: string) => (v === '' ? null : v);
function target(d: StayDraft, c: StayWorkspaceChoices) {
  if (d.zone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: d.zone });
    } catch {
      throw new Error('Enter a valid time zone, such as America/New_York.');
    }
  }
  if ((d.windowEnd && !d.checkIn) || (d.overnight && !d.windowEnd))
    throw new Error('Set both check-in window times before choosing an overnight window.');
  const arrival = c.days.find((day) => day.id === d.arrivalDay),
    departure = c.days.find((day) => day.id === d.departureDay);
  if (d.basis === 'trip_days' && (!arrival || !departure || arrival.day_index > departure.day_index))
    throw new Error('Choose an arrival day followed by the same or a later departure day.');
  const day = (v: NonNullable<typeof arrival>) => ({ id: v.id, day_index: v.day_index, civil_day: v.civil_day });
  const dates =
    d.basis === 'civil'
      ? { kind: 'civil', arrival_date: d.arrivalDate, departure_date: d.departureDate }
      : { kind: 'trip_days', arrival: arrival && day(arrival), departure: departure && day(departure) };
  return {
    id: d.id,
    location_id: d.location,
    dates,
    check_in_time: optional(d.checkIn),
    check_in_window_end: optional(d.windowEnd),
    check_out_time: optional(d.checkOut),
    check_in_window_end_day_offset: d.overnight ? 1 : 0,
    time_zone: optional(d.zone),
    notes: optional(d.notes),
  };
}
export const stayHotelSelection = (d: StayDraft) =>
  d.hotel === 'retain' ? { kind: 'retain' as const } : { kind: 'set' as const, reservation_id: optional(d.hotel) };
export function stayDraftIntent(d: StayDraft, c: StayWorkspaceChoices, action: 'create' | 'save' | 'restore') {
  const stay = target(d, c);
  if (action !== 'create')
    return stayChangeIntent.parse({
      publication: d.publication,
      stay_id: d.id,
      action,
      payload: {
        target: stay,
        booking: stayHotelSelection(d),
        arrival: { policy: d.arrivalPolicy, visit_id: d.visitId },
      },
    });
  const arrivalDay = d.basis === 'trip_days' ? d.arrivalDay : c.days.find((day) => day.civil_day === d.arrivalDate)?.id;
  if (d.addArrival && !arrivalDay)
    throw new Error('Choose an arrival within the Trip calendar or turn off Add arrival to itinerary.');
  return stayCreationIntent.parse({
    publication: d.publication,
    stay,
    booking: d.newBooking
      ? {
          id: d.bookingId,
          title: d.bookingTitle,
          status: d.bookingStatus,
          dates: { start_date: optional(d.bookingStart), end_date: optional(d.bookingEnd) },
          notes: optional(d.bookingNotes),
          confirmation_code: optional(d.confirmation),
          url: optional(d.bookingUrl),
        }
      : null,
    arrival: d.addArrival ? { id: d.visitId, day_id: arrivalDay } : null,
  });
}
export function stayDateLabel(row: StayWorkspaceRow) {
  const dates = row.calendar.dates;
  return dates.kind === 'civil'
    ? `${dates.arrival_date} – ${dates.departure_date}`
    : `Day ${dates.arrival.day_index} – Day ${dates.departure.day_index}${dates.arrival.civil_day ? ` · ${dates.arrival.civil_day}` : ' · Dates not chosen'}`;
}
export function stayHotelChoices(d: StayDraft, c: StayWorkspaceChoices) {
  const l = c.locations.find((row) => row.id === d.location);
  return c.hotels.filter(
    (h) =>
      (!h.linked_stay_id || h.linked_stay_id === d.id) &&
      (l?.source.kind === 'hotel' ? h.hotel_id === l.source.id : h.hotel_id === null)
  );
}
