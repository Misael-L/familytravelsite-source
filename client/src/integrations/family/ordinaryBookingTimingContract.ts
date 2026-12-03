import { z } from 'zod';
import { civilDate } from './bookingCalendarContract';
import { transportClock, transportClockUtcMicros } from './transportScheduleContract';

const event = z
  .object({
    date: transportClock.shape.date,
    local_time: transportClock.shape.local_time.refine(
      (v) => v === null || !/\s/.test(v),
      'Exact clock without whitespace required'
    ),
    utc_offset_seconds: transportClock.shape.utc_offset_seconds,
  })
  .strict()
  .refine(
    (e) => e.date.kind !== 'day' || e.date.day_id === e.date.day_id.toLowerCase(),
    'Canonical observed day required'
  );
const shape = z
  .object({
    format: z.literal('family.ordinary-booking-timing.v1'),
    time_zone: transportClock.shape.time_zone.refine(
      (v) => v === null || (v === v.trim() && !/^(posix|right)\//.test(v)),
      'Supported exact named zone required'
    ),
    start: event,
    end: event,
  })
  .strict();
type Timing = z.infer<typeof shape>;
const dateOf = (e: Timing['start']) =>
  e.date.kind === 'civil' ? e.date.value : e.date.kind === 'day' ? e.date.observed_civil_day : null;
const clockOf = (t: Timing, e: Timing['start']) => ({ ...e, time_zone: t.time_zone });
const wallMicros = (clock: string) => {
  const [h, m, s = '0'] = clock.split(':'),
    [seconds, fraction = ''] = s.split('.');
  return BigInt(Number(h) * 3600 + Number(m) * 60 + Number(seconds)) * 1000000n + BigInt(fraction.padEnd(6, '0'));
};
function checkOrder(t: Timing, issue: (message: string) => void) {
  const startDate = dateOf(t.start),
    endDate = dateOf(t.end),
    start = transportClockUtcMicros(clockOf(t, t.start)),
    end = transportClockUtcMicros(clockOf(t, t.end));
  if (startDate && endDate && endDate < startDate) issue('The booking end date precedes its start.');
  if (start !== null && end !== null && end < start) issue('The confirmed booking end instant precedes its start.');
  const sameDay =
    (!!startDate && startDate === endDate) ||
    (t.start.date.kind === 'day' && t.end.date.kind === 'day' && t.start.date.day_id === t.end.date.day_id);
  if (
    sameDay &&
    t.start.local_time !== null &&
    t.end.local_time !== null &&
    (start === null || end === null) &&
    wallMicros(t.end.local_time) < wallMicros(t.start.local_time)
  )
    issue('Choose an explicit later end day/date or complete valid DST offsets. No overnight is inferred.');
}
/** Exact intent only. PostgreSQL verifies named-zone rules and owning day observations. */
export const ordinaryBookingTiming = shape.superRefine((t, ctx) => {
  let valid = true;
  for (const name of ['start', 'end'] as const) {
    const parsed = transportClock.safeParse(clockOf(t, t[name]));
    if (!parsed.success) {
      valid = false;
      for (const i of parsed.error.issues)
        ctx.addIssue({ code: 'custom', path: [name, ...i.path], message: i.message });
    }
  }
  if (valid) checkOrder(t, (message) => ctx.addIssue({ code: 'custom', message }));
  if (new TextEncoder().encode(JSON.stringify(t)).length > 4096)
    ctx.addIssue({ code: 'custom', message: 'The complete timing intent exceeds its bound.' });
});
export type OrdinaryBookingTiming = z.infer<typeof ordinaryBookingTiming>;
export const ordinaryBookingTimingResult = z
  .object({
    format: z.literal('family.ordinary-booking-timing-result.v1'),
    start_utc_microseconds: z
      .string()
      .regex(/^-?\d+$/)
      .max(20)
      .nullable(),
    end_utc_microseconds: z
      .string()
      .regex(/^-?\d+$/)
      .max(20)
      .nullable(),
    start_date: civilDate.nullable(),
    end_date: civilDate.nullable(),
    timing_kind: z.enum(['timed', 'untimed']),
    time_zone: transportClock.shape.time_zone,
    has_unresolved_clock: z.boolean(),
  })
  .strict();
/** Arithmetic/shape comparison, never certification of a region's offset or day ownership. */
export function ordinaryBookingTimingArithmetic(raw: unknown) {
  const t = ordinaryBookingTiming.parse(raw),
    s = transportClockUtcMicros(clockOf(t, t.start)),
    e = transportClockUtcMicros(clockOf(t, t.end));
  return ordinaryBookingTimingResult.parse({
    format: 'family.ordinary-booking-timing-result.v1',
    start_utc_microseconds: s?.toString() ?? null,
    end_utc_microseconds: e?.toString() ?? null,
    start_date: dateOf(t.start),
    end_date: dateOf(t.end),
    timing_kind: s !== null || e !== null ? 'timed' : 'untimed',
    time_zone: s !== null || e !== null ? t.time_zone : null,
    has_unresolved_clock: (t.start.local_time !== null && s === null) || (t.end.local_time !== null && e === null),
  });
}
