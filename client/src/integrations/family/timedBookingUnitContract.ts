import { z } from 'zod';
import { civilDate } from './bookingCalendarContract';
import { bookingUnitIntent, bookingUnitOutcome, bookingUnitReceipt } from './bookingUnitContract';
import {
  ordinaryBookingChanges,
  ordinaryBookingCommand,
  ordinaryBookingContext,
  ordinaryBookingCreation,
} from './ordinaryBookingContract';
import { ordinaryBookingTiming } from './ordinaryBookingTimingContract';
import { ordinaryBookingTimingState } from './ordinaryBookingTimingStateContract';
import { locationId } from './planLocationContract';

const id = locationId.refine((v) => v === v.toLowerCase());
export const bookingTimingChoice = z
  .object({
    intent: ordinaryBookingTiming,
    legacy_replacement_reason: z
      .string()
      .refine((s) => !!s && s === s.trim() && new TextEncoder().encode(s).length <= 2000)
      .nullable(),
  })
  .strict();
export const timedBookingCreation = ordinaryBookingCreation.extend({ timing: bookingTimingChoice }).strict();
export const timedBookingChanges = ordinaryBookingChanges.extend({ timing: bookingTimingChoice.optional() }).strict();
const observation = ordinaryBookingContext.shape.observation
  .extend({ days_sha256: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
const common = {
  ...ordinaryBookingCommand.options[0].shape,
  format: z.literal('family.booking-unit.v3'),
  observation,
};
export const timedBookingCommand = z
  .discriminatedUnion('action', [
    z
      .object({
        ...common,
        action: z.literal('create'),
        booking: timedBookingCreation,
      })
      .strict(),
    z
      .object({
        ...common,
        action: z.literal('update'),
        booking: timedBookingChanges,
      })
      .strict(),
  ])
  .superRefine((c, ctx) => {
    if (c.operation_id === c.reservation_id)
      ctx.addIssue({ code: 'custom', message: 'Distinct operation and booking identities required.' });
    if (c.booking.timing && c.booking.dates)
      for (const event of ['start', 'end'] as const) {
        const basis = c.booking.timing.intent[event].date,
          date = c.booking.dates[`${event}_date`];
        if (
          (basis.kind === 'civil' && basis.value !== date) ||
          (basis.kind === 'unspecified' && date !== null) ||
          (basis.kind === 'day' &&
            c.booking.timing.intent[event].utc_offset_seconds !== null &&
            basis.observed_civil_day !== date)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['booking', 'dates', `${event}_date`],
            message: 'Timing and independent calendar choice disagree.',
          });
      }
  });
export const timedBookingDays = z
  .array(
    z.object({ id, trip_id: id, day_index: z.number().int().positive(), civil_day: civilDate.nullable() }).strict()
  )
  .max(3660);
export const timedBookingContext = z
  .object({
    ...ordinaryBookingContext.shape,
    format: z.literal('family.booking-unit-context.v3'),
    state: ordinaryBookingContext.shape.state
      .unwrap()
      .extend({ timing: ordinaryBookingTimingState.nullable(), legacy_original_retained: z.boolean() })
      .strict()
      .nullable(),
    observation,
    days: timedBookingDays,
    native_controls: z.boolean(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const { days_sha256: _daysHash, ...oldObservation } = c.observation;
    const oldState = c.state && { booking: c.state.booking, travelers: c.state.travelers, venue: c.state.venue };
    const { days: _days, ...base } = c;
    if (
      !ordinaryBookingContext.safeParse({
        ...base,
        format: 'family.booking-unit-context.v2',
        state: oldState,
        observation: oldObservation,
      }).success ||
      new Set(c.days.map((d) => d.id)).size !== c.days.length ||
      c.days.some((d, i) => d.trip_id !== c.scope.trip_id || d.day_index !== i + 1)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Complete timing context does not bind the booking and ordered Trip days.',
      });
    const timing = c.state?.timing;
    if (timing && (timing.trip_id !== c.scope.trip_id || timing.reservation_id !== c.reservation_id))
      ctx.addIssue({ code: 'custom', message: 'Stored timing belongs to another booking.' });
    if (timing)
      for (const event of ['start', 'end'] as const) {
        const basis = timing.intent[event].date;
        if (
          basis.kind === 'day' &&
          !c.days.some((d) => d.id === basis.day_id && d.civil_day === basis.observed_civil_day)
        )
          ctx.addIssue({ code: 'custom', message: 'Stored timing day observation is missing or stale.' });
      }
  });
export const timedBookingIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v3'),
    source_url: bookingUnitIntent.shape.source_url,
    command: timedBookingCommand,
  })
  .strict();
export const timedBookingOutcome = z
  .object({ ...bookingUnitOutcome.shape, format: z.literal('family.booking-unit-outcome.v3') })
  .strict();
export type TimedBookingIntent = z.infer<typeof timedBookingIntent>;
export function checkedTimedBookingOutcome(p: TimedBookingIntent, raw: unknown) {
  const o = timedBookingOutcome.parse(raw),
    c = p.command;
  if (
    o.operation_id !== c.operation_id ||
    o.reservation_id !== c.reservation_id ||
    o.trip_id !== c.scope.trip_id ||
    ['trip_id', 'family_id', 'user_id', 'person_id'].some(
      (k) => o.current_scope[k as keyof typeof o.current_scope] !== c.scope[k as keyof typeof c.scope]
    ) ||
    (o.status === 'unknown' ? o.acknowledgement !== null : o.status !== 'cancelled' && o.acknowledgement === null) ||
    (o.status !== 'unknown' && o.status !== 'committed' && o.status !== 'cancelled' && c.publication !== 'propose')
  )
    throw new Error('The timing outcome differs from its exact original.');
  if (o.acknowledgement) {
    // This is the durable outcome, which may follow review or cancellation.
    // The initial-dispatch receipt checker accepts only committed/proposed.
    const a = bookingUnitReceipt.parse(o.acknowledgement);
    if (a.status !== o.status || a.trip_id !== c.scope.trip_id || a.operation_id !== c.operation_id ||
        a.reservation_id !== c.reservation_id || a.action !== c.action)
      throw new Error('The timing acknowledgement has a different original or result.');
  }
  return o;
}

export type TimedBookingContext = z.infer<typeof timedBookingContext>;
