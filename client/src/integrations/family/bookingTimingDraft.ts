import { z } from 'zod';
import { bookingUnitFailure } from './bookingUnitContract';
import type { OrdinaryBookingTiming } from './ordinaryBookingTimingContract';
import { bookingTimingChoice, type TimedBookingContext } from './timedBookingUnitContract';
import { transportOffsetSeconds, transportOffsetText, type TransportClockDraft } from './transportFormDraft';
import { transportClock } from './transportScheduleContract';
export type BookingTimingContext = Pick<TimedBookingContext, 'action' | 'state' | 'days'>;
const eventDraft = z
  .object({ date: transportClock.shape.date, local_time: z.string().nullable(), utc_offset: z.string().nullable() })
  .strict();
export const bookingTimingDraftSchema = z
  .object({
    enabled: z.boolean(),
    time_zone: z.string().nullable(),
    start: eventDraft,
    end: eventDraft,
    legacy_replacement_reason: z.string(),
  })
  .strict();
export type BookingTimingDraft = {
  enabled: boolean;
  time_zone: string | null;
  start: Omit<TransportClockDraft, 'time_zone'>;
  end: Omit<TransportClockDraft, 'time_zone'>;
  legacy_replacement_reason: string;
};
export function legacyBookingTiming(c: BookingTimingContext) {
  const r = c.state?.booking.record;
  return (
    !!r &&
    (r.timing_kind === null ||
      r.timing_kind === 'legacy_unclassified' ||
      (!c.state?.timing && (r.starts_at !== null || r.ends_at !== null)))
  );
}
export function openingBookingTiming(c: BookingTimingContext): BookingTimingDraft {
  const t = c.state?.timing?.intent;
  const event = (name: 'start' | 'end') => {
    if (t) return { ...structuredClone(t[name]), utc_offset: transportOffsetText(t[name].utc_offset_seconds) };
    const date = c.state?.booking.dates[`${name}_date`];
    return {
      date: date ? { kind: 'civil' as const, value: date } : { kind: 'unspecified' as const },
      local_time: null,
      utc_offset: null,
    };
  };
  const start = event('start'),
    end = event('end');
  // Offset seconds live only in canonical intent, not in mutable text fields.
  return bookingTimingDraftSchema.parse({
    enabled: c.action === 'create',
    time_zone: t?.time_zone ?? null,
    start: { date: start.date, local_time: start.local_time, utc_offset: start.utc_offset },
    end: { date: end.date, local_time: end.local_time, utc_offset: end.utc_offset },
    legacy_replacement_reason: '',
  }) as BookingTimingDraft;
}
export function bookingTimingDraftChoice(c: BookingTimingContext, raw: unknown) {
  const parsed = bookingTimingDraftSchema.safeParse(raw);
  if (!parsed.success) bookingUnitFailure('Use the complete date and clock choices from this booking form.');
  const d = parsed.data as BookingTimingDraft;
  if (!d.enabled) {
    if (c.action === 'create')
      bookingUnitFailure('Choose the complete timing for the new booking. Blank dates and clocks are allowed.');
    if (JSON.stringify(d) !== JSON.stringify(openingBookingTiming(c)))
      bookingUnitFailure('Enable timing changes before changing the original timing fields.');
    return undefined;
  }
  const clock = (name: 'start' | 'end') => {
    const e = d[name],
      date = e.date;
    if (
      date.kind === 'day' &&
      !c.days.some((day) => day.id === date.day_id && day.civil_day === date.observed_civil_day)
    )
      bookingUnitFailure('A selected Trip day changed. Reopen the booking form.');
    return { date: e.date, local_time: e.local_time, utc_offset_seconds: transportOffsetSeconds(e.utc_offset) };
  };
  const reason = d.legacy_replacement_reason.trim();
  if (legacyBookingTiming(c) !== !!reason)
    bookingUnitFailure(
      legacyBookingTiming(c)
        ? 'Explain why the legacy timing should be replaced.'
        : 'A replacement reason is only used for legacy timing.'
    );
  const choice = bookingTimingChoice.safeParse({
    intent: {
      format: 'family.ordinary-booking-timing.v1',
      time_zone: d.time_zone,
      start: clock('start'),
      end: clock('end'),
    },
    legacy_replacement_reason: reason || null,
  });
  if (!choice.success) {
    const issue = choice.error.issues[0];
    if (issue.path.includes('time_zone')) bookingUnitFailure('Use a named booking time zone such as America/New_York.');
    if (issue.path.includes('local_time')) bookingUnitFailure('Use a local clock such as 09:30 or 09:30:00.123456.');
    if (issue.path.includes('legacy_replacement_reason')) bookingUnitFailure('Use a shorter replacement reason.');
    bookingUnitFailure(issue.message);
  }
  return choice.data;
}
export function bookingTimingEventValue(d: BookingTimingDraft, name: 'start' | 'end'): TransportClockDraft {
  return { ...d[name], time_zone: d.time_zone };
}
export function bookingTimingSummary(t: OrdinaryBookingTiming, days: readonly { id: string; day_index: number }[]) {
  const show = (name: 'start' | 'end') => {
    const e = t[name],
      date = e.date;
    const basis =
      date.kind === 'civil'
        ? date.value
        : date.kind === 'day'
          ? `Day ${days.find((d) => d.id === date.day_id)?.day_index ?? '(unavailable)'}${date.observed_civil_day ? ` · ${date.observed_civil_day}` : ' · dates not chosen'}`
          : 'Date not chosen';
    return `${name === 'start' ? 'Start' : 'End'}: ${basis}; ${e.local_time ?? 'time not chosen'}; ${e.utc_offset_seconds === null ? 'offset not confirmed' : `UTC${transportOffsetText(e.utc_offset_seconds)}`}`;
  };
  return `${show('start')}\n${show('end')}\nTime zone: ${t.time_zone ?? 'not chosen'}`;
}
