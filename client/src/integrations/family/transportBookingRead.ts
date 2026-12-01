import { z } from 'zod';
import { FamilyApiError } from './errors';
import { plannerBookingView, type PlannerBookingRow, type PlannerBookingView } from './plannerBookingContract';
import { transportDocumentState } from './transportDocumentContract';
const state = transportDocumentState;
export type TransportDocumentReadState = z.infer<typeof state>;
export const transportBookingView = z
  .object({
    format: z.literal('family.transport-booking-view.v1'),
    booking_view: plannerBookingView,
    documents: z.array(state).max(2000),
  })
  .strict();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function refused(): never {
  throw new FamilyApiError(
    502,
    'transport_booking_read',
    'Complete transport and booking facts disagree. Reload the Trip.'
  );
}
/** Validate all canonical facts before projecting any record. An incomplete packet cannot clear a clock. */
export function checkedTransportBookingView(raw: unknown) {
  const packet = transportBookingView.parse(raw),
    bookings = packet.booking_view;
  const documents = new Map(packet.documents.map((d) => [d.document.reservation_id, d]));
  if (documents.size !== packet.documents.length) refused();
  const normalized = bookings.bookings.filter((row) => row.record.timing_kind === 'leg_schedule');
  if (normalized.length !== documents.size) refused();
  for (const row of normalized) {
    const s = documents.get(row.record.id);
    if (!s || s.trip_id !== bookings.trip_id || s.trip_revision !== bookings.trip_revision) refused();
    checkRow(row, s, bookings);
  }
  return { packet: bookings, documents };
}
const agrees = (actual: Record<string, unknown>, expected: Record<string, unknown>, keys: readonly string[]) =>
  keys.every((key) => actual[key] === expected[key]);
function checkHeader(row: PlannerBookingRow, s: TransportDocumentReadState) {
  const r = row.record,
    d = s.document;
  if (
    r.trip_id !== s.trip_id ||
    !agrees(r, d.header, ['type', 'title', 'status', 'notes', 'confirmation_code', 'url']) ||
    [
      r.starts_at,
      r.ends_at,
      r.time_zone,
      r.start_trip_day_id,
      r.end_trip_day_id,
      r.place_id,
      r.hotel_id,
      r.schedule_item_id,
    ].some((v) => v != null) ||
    Object.keys(r.metadata).length ||
    row.endpoints.length !== d.route.endpoints.length ||
    row.legs.length !== d.route.legs.length
  )
    refused();
}
function checkEndpoint(
  row: PlannerBookingRow,
  e: TransportDocumentReadState['document']['route']['endpoints'][number]
) {
  const old = row.endpoints.find((v) => v.id === e.id);
  if (
    !old ||
    [old.local_date, old.local_time, old.time_zone].some((v) => v != null) ||
    !agrees(old, e, ['sequence', 'role', 'name', 'code', 'latitude', 'longitude']) ||
    old.airport_id !== (e.source.kind === 'airport' ? e.source.id : null) ||
    old.place_id !== (e.source.kind === 'place' ? e.source.id : null)
  )
    refused();
}
function checkLeg(row: PlannerBookingRow, l: TransportDocumentReadState['document']['route']['legs'][number]) {
  const old = row.legs.find((v) => v.id === l.id);
  if (
    !old ||
    !agrees(old, l, [
      'sequence',
      'from_endpoint_id',
      'to_endpoint_id',
      'carrier_name',
      'service_number',
      'platform',
      'seat',
      'confirmation_code',
    ]) ||
    (old.airline_id ?? null) !== (l.carrier.kind === 'airline' ? l.carrier.id : null)
  )
    refused();
}
function checkRow(row: PlannerBookingRow, s: TransportDocumentReadState, packet: PlannerBookingView) {
  checkHeader(row, s);
  for (const endpoint of s.document.route.endpoints) checkEndpoint(row, endpoint);
  for (const leg of s.document.route.legs) checkLeg(row, leg);
  for (const pair of s.document.schedule.legs)
    for (const event of [pair.departure, pair.arrival])
      if (event.date.kind === 'day') {
        const basis = event.date,
          day = packet.days.find((v) => v.id === basis.day_id);
        if (!day || !same(day.civil_day, basis.observed_civil_day)) refused();
      }
}
