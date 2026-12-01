import { z } from 'zod';
import { civilDate } from './bookingCalendarContract';
import { locationId } from './planLocationContract';

/** Stable day identity plus the calendar/order the author actually observed. */
const observedStayDay = z
  .object({ id: locationId, day_index: z.number().int().min(1).max(2147483647), civil_day: civilDate.nullable() })
  .strict();
export const stayCalendarSpan = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('civil'), arrival_date: civilDate, departure_date: civilDate }).strict(),
    z.object({ kind: z.literal('trip_days'), arrival: observedStayDay, departure: observedStayDay }).strict(),
  ])
  .superRefine((span, ctx) => {
    if (span.kind === 'civil' && span.arrival_date > span.departure_date)
      ctx.addIssue({ code: 'custom', message: 'Departure must follow arrival.' });
    if (
      span.kind === 'trip_days' &&
      span.arrival.id.toLowerCase() === span.departure.id.toLowerCase() &&
      (span.arrival.day_index !== span.departure.day_index || span.arrival.civil_day !== span.departure.civil_day)
    )
      ctx.addIssue({ code: 'custom', message: 'A single day identity has one observation.' });
  });
export type StayCalendarSpan = z.infer<typeof stayCalendarSpan>;

/** Private foundation read contract, not a public stay authoring command. */
export const stayCalendarSpanState = z
  .object({
    format: z.literal('family.stay-calendar.v1'),
    trip_id: locationId,
    stay_id: locationId,
    trip_revision: z.number().int().positive().safe(),
    stay_revision: z.number().int().positive().safe(),
    active: z.boolean(),
    dates: stayCalendarSpan,
    valid_order: z.boolean(),
  })
  .strict()
  .superRefine((state, ctx) => {
    const ordered = state.dates.kind === 'civil' || state.dates.arrival.day_index <= state.dates.departure.day_index;
    if (state.valid_order !== ordered || (state.active && !ordered))
      ctx.addIssue({ code: 'custom', message: 'Calendar order must match the retained stay state.' });
  });
export type StayCalendarSpanState = z.infer<typeof stayCalendarSpanState>;
