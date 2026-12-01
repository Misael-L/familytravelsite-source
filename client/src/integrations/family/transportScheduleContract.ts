import { z } from 'zod';
import { civilDate } from './bookingCalendarContract';
import { locationId } from './planLocationContract';

/** An itinerary day is observed, not silently converted to today's calendar date. */
const dateBasis = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unspecified') }).strict(),
  z.object({ kind: z.literal('civil'), value: civilDate }).strict(),
  z.object({ kind: z.literal('day'), day_id: locationId, observed_civil_day: civilDate.nullable() }).strict(),
]);
const clockShape = z
  .object({
    date: dateBasis,
    local_time: z
      .string()
      .regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9](?:\.[0-9]{1,6})?)?$/)
      .nullable(),
    time_zone: z
      .string()
      .max(128)
      .regex(/^(?:UTC|(?:[A-Za-z0-9_+-]+\/)+[A-Za-z0-9_+-]+)$/)
      .nullable(),
    utc_offset_seconds: z.number().int().min(-86399).max(86399).nullable(),
  })
  .strict();
type ClockShape = z.infer<typeof clockShape>;
const dateOf = (c: ClockShape) =>
  c.date.kind === 'civil' ? c.date.value : c.date.kind === 'day' ? c.date.observed_civil_day : null;
const microsPerSecond = BigInt(1000000);
const minInstant = BigInt(new Date('0001-01-01T00:00:00Z').getTime()) * BigInt(1000);
const maxInstant = BigInt(new Date('9999-12-31T23:59:59Z').getTime()) * BigInt(1000) + BigInt(999999);

/** Arithmetic only; PostgreSQL validates the offset against its named-zone rules. */
function utcMicros(c: ClockShape): bigint | null {
  if (!clockShape.safeParse(c).success) return null;
  const date = dateOf(c);
  if (date === null || c.local_time === null || c.time_zone === null || c.utc_offset_seconds === null) return null;
  const [hours, minutes, seconds = '0'] = c.local_time.split(':');
  const [wholeSeconds, fraction = ''] = seconds.split('.');
  return (
    BigInt(new Date(date + 'T00:00:00Z').getTime()) * BigInt(1000) +
    BigInt(Number(hours) * 3600 + Number(minutes) * 60 + Number(wholeSeconds) - c.utc_offset_seconds) *
      microsPerSecond +
    BigInt(fraction.padEnd(6, '0'))
  );
}

export const transportClock = clockShape.superRefine((c, ctx) => {
  if (c.utc_offset_seconds !== null && (dateOf(c) === null || c.local_time === null || c.time_zone === null))
    ctx.addIssue({
      code: 'custom',
      message: 'An explicit offset requires a complete local date, clock and named zone.',
    });
  if (c.utc_offset_seconds !== null && dateOf(c) !== null && c.local_time !== null && c.time_zone !== null) {
    const instant = utcMicros(c);
    if (instant !== null && (instant < minInstant || instant > maxInstant))
      ctx.addIssue({ code: 'custom', message: 'The resolved instant exceeds the supported calendar range.' });
  }
});
export type TransportClock = z.infer<typeof transportClock>;
export const transportClockUtcMicros = (raw: unknown): bigint | null => utcMicros(transportClock.parse(raw));

/** Only temporal intent: route membership, catalog access and write authority belong to the complete writer. */
export const transportSchedule = z
  .object({
    format: z.literal('family.transport-schedule.v1'),
    legs: z
      .array(z.object({ leg_id: locationId, departure: transportClock, arrival: transportClock }).strict())
      .min(1)
      .max(63),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (new Set(s.legs.map((l) => l.leg_id.toLowerCase())).size !== s.legs.length)
      ctx.addIssue({ code: 'custom', message: 'Each logical leg has one timing pair.' });
    let previous: bigint | null = null;
    for (const leg of s.legs)
      for (const clock of [leg.departure, leg.arrival]) {
        const instant = utcMicros(clock);
        if (instant === null) continue;
        if (previous !== null && instant < previous)
          ctx.addIssue({ code: 'custom', message: 'Known leg instants must follow the route order.' });
        previous = instant;
      }
    if (new TextEncoder().encode(JSON.stringify(s)).length > 131072)
      ctx.addIssue({ code: 'custom', message: 'The temporal intent exceeds its bound.' });
  });
export type TransportSchedule = z.infer<typeof transportSchedule>;

/** Storage read shape only; a complete reader must additionally bind the expected Trip and booking. */
export const transportScheduleState = z
  .object({
    format: z.literal('family.transport-schedule-state.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    revision: z.number().int().positive().safe(),
    schedule: transportSchedule,
  })
  .strict();
export type TransportScheduleState = z.infer<typeof transportScheduleState>;
