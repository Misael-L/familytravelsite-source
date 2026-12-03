import { z } from 'zod';
import { civilDate } from './bookingCalendarContract';
import type { OrdinaryBookingTimingState } from './ordinaryBookingTimingStateContract';
import { ordinaryBookingTimingState } from './ordinaryBookingTimingStateContract';
import { locationId } from './planLocationContract';
import type { PlannerBookingView } from './plannerBookingContract';
import { FamilyApiError } from './repository';
import { transportClockUtcMicros } from './transportScheduleContract';

export const bookingTimingRead = z
  .object({
    reservation_id: locationId,
    timing: ordinaryBookingTimingState.nullable(),
    legacy_original_retained: z.boolean(),
  })
  .strict();
export const completeBookingTimings = z.array(bookingTimingRead).max(2000);
export type BookingTimingRead = z.infer<typeof bookingTimingRead>;
const refuse = (): never => {
  throw new FamilyApiError(
    502,
    'complete_booking_timing_inconsistent',
    'The booking timing facts disagree. Reload the Trip.'
  );
};

/** Compare PostgreSQL instants at microsecond precision, including non-UTC
 * renderings. Never round through Date's millisecond timestamp parser. */
export function bookingInstantMicros(raw: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)(Z|[+-]\d{2}(?::\d{2}(?::\d{2})?)?)$/.exec(raw);
  if (!m || !civilDate.safeParse(m[1]).success) return null;
  const offset =
    m[3] === 'Z'
      ? 0
      : (m[3][0] === '-' ? -1 : 1) *
        m[3]
          .slice(1)
          .split(':')
          .reduce((total, part, i) => total + Number(part) * [3600, 60, 1][i], 0);
  if (
    m[3] !== 'Z' &&
    m[3]
      .slice(1)
      .split(':')
      .some((part, i) => Number(part) > (i === 0 ? 23 : 59))
  )
    return null;
  try {
    return (
      transportClockUtcMicros({
        date: { kind: 'civil', value: m[1] },
        local_time: m[2],
        time_zone: 'UTC',
        utc_offset_seconds: offset,
      })?.toString() ?? null
    );
  } catch {
    return null;
  }
}

type Days = readonly { id: string; civil_day?: string | null }[];
type Booking = Pick<PlannerBookingView['bookings'][number], 'record' | 'dates'>;
export function checkBookingTimingEntry(row: Booking, entry: BookingTimingRead, days: Days, allowHotel = false) {
  const timing = entry.timing;
  if (entry.legacy_original_retained && !timing) refuse();
  if (!timing) return; // Raw legacy instants remain opaque, including infinity.
  const r = row.record,
    d = timing.derived;
  if (
    !['restaurant', 'event', 'tour', 'parking', 'other', ...(allowHotel ? ['hotel'] : [])].includes(r.type) ||
    r.place_id !== null ||
    (r.type !== 'hotel' && r.hotel_id !== null) ||
    (r.type === 'hotel' && r.schedule_item_id !== null) ||
    timing.trip_id !== r.trip_id ||
    timing.reservation_id !== r.id ||
    r.timing_kind !== d.timing_kind ||
    r.time_zone !== d.time_zone
  )
    refuse();
  for (const event of ['start', 'end'] as const) checkEvent(row, timing, event, days);
}
function checkEvent(row: Booking, timing: OrdinaryBookingTimingState, event: 'start' | 'end', days: Days) {
  const r = row.record,
    d = timing.derived;
  const clock = timing.intent[event],
    basis = clock.date,
    actual = r[event === 'start' ? 'starts_at' : 'ends_at'],
    expected = d[`${event}_utc_microseconds`];
  if (expected === null ? actual !== null : typeof actual !== 'string' || bookingInstantMicros(actual) !== expected)
    refuse();
  if (
    basis.kind === 'day' &&
    !days.some((day) => day.id === basis.day_id && day.civil_day === basis.observed_civil_day)
  )
    refuse();
  // Unconfirmed numbered days do not own the independent calendar fact.
  if (
    (basis.kind === 'civil' || clock.utc_offset_seconds !== null) &&
    row.dates[`${event}_date`] !== d[`${event}_date`]
  )
    refuse();
}

/** A complete pair for every booking, not just those with classified clocks. */
export function checkCompleteBookingTimings(
  entries: BookingTimingRead[],
  bookings: PlannerBookingView,
  days: Days,
  allowHotel = false
) {
  const map = new Map(entries.map((e) => [e.reservation_id, e]));
  if (map.size !== entries.length || map.size !== bookings.bookings.length) refuse();
  for (const row of bookings.bookings) {
    const entry = map.get(row.record.id);
    if (!entry) refuse();
    checkBookingTimingEntry(row, entry, days, allowHotel);
  }
}
