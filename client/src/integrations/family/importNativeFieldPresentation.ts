import { ZodError } from 'zod';
import { nativeImportConfirmationTargets } from './importNativeConfirmation';
import type { ImportNativeContext, ImportNativePayload } from './importNativeDraftContract';
import { nativeDraftDays } from './importNativeDraftReferences';
const names: Record<string, string> = {
  type: 'Type',
  title: 'Title',
  status: 'Status',
  confirmation_number: 'Confirmation code',
  confirmation_code: 'Confirmation code',
  notes: 'Notes',
  url: 'Link',
  address: 'Address',
  visit_id: 'Itinerary stop',
  location_id: 'Saved place',
  start_date: 'Reservation start date',
  end_date: 'Reservation end date',
  venue_location_id: 'Booking saved lodging',
  venue_address: 'Reservation address',
  location_label: 'New lodging name',
  location_address: 'New saved-place address',
  latitude: 'Latitude',
  longitude: 'Longitude',
  stay_id: 'Existing stay',
  stay_location_id: 'Stay lodging',
  arrival_day_id: 'Arrival Trip day',
  departure_day_id: 'Departure Trip day',
  arrival_date: 'Stay arrival date',
  departure_date: 'Stay departure date',
  check_in_time: 'Check-in time',
  check_out_time: 'Check-out time',
  check_in_window_end: 'Check-in window end',
  window_next_day: 'Check-in window continues next day',
  time_zone: 'Time zone',
  stay_notes: 'Stay notes',
  date: 'Date',
  local_time: 'Local time',
  utc_offset: 'UTC offset',
  carrier_name: 'Carrier name',
  service_number: 'Service number',
  platform: 'Platform',
  seat: 'Seat',
  code: 'Code',
  name: 'Name',
};
const controls = new Set([
  'enabled',
  'legacy_replacement_reason',
  'publication',
  'date_kind',
  'venue_action',
  'stay_action',
  'location_action',
  'arrival_policy',
  'affected_ack',
]);
const title = (s: string) => names[s] ?? s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export function importNativeTargetLabel(path: string) {
  const p = JSON.parse(path) as (string | number)[],
    last = String(p[p.length - 1]);
  if (p[0] === 'travelers') return `Traveler ${Number(p[1]) + 1}`;
  if (p[0] === 'timing') return `Booking ${p[1] === 'start' ? 'start' : p[1] === 'end' ? 'end' : ''} · ${title(last)}`;
  if (p[0] === 'document' && p[1] === 'route')
    return `${p[2] === 'endpoints' ? 'Stop' : 'Leg'} ${Number(p[3]) + 1} · ${title(last)}`;
  if (p[0] === 'document' && p[1] === 'schedule') return `Leg ${Number(p[3]) + 1} ${p[4]} · ${title(last)}`;
  if (p[0] === 'hotel' && p[1] === 'location_changes') return `Shared lodging · ${title(last)}`;
  return title(last);
}
export function importNativeTargetOptions(payload: ImportNativePayload) {
  return nativeImportConfirmationTargets(payload).filter(
    (t) => !controls.has(String((JSON.parse(t.path) as unknown[]).slice(-1)[0]))
  );
}
export function importNativeValue(
  value: unknown,
  c: ImportNativeContext,
  people: readonly { person_id: string; display_name: string }[]
) {
  if (value == null || value === '') return 'Not chosen';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') {
    const v = value as { kind?: string; value?: string; day_id?: string };
    if (v.kind === 'unspecified') return 'Date not chosen';
    if (v.kind === 'civil') return v.value ?? 'Date not chosen';
    if (v.kind === 'day') value = v.day_id;
  }
  if (typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value)) {
    const days = nativeDraftDays(c),
      day = days.find((d) => d.id === value);
    if (day) return `Day ${day.day_index}${day.civil_day ? ' · ' + day.civil_day : ' · dates not chosen'}`;
    if ('references' in c.context) {
      const place = c.context.references.locations.find((l) => l.id === value);
      if (place) return place.name;
    }
    return people.find((p) => p.person_id === value)?.display_name ?? 'Selected Trip reference';
  }
  return typeof value === 'object' ? 'Chosen date or booking detail' : String(value);
}

export function importNativeEditorError(error: unknown) {
  if (error instanceof ZodError)
    return 'Some booking details are incomplete. Check required fields, route stops, dates and clocks before saving.';
  return error instanceof Error ? error.message : 'Booking details could not be kept. Your original work is available.';
}
