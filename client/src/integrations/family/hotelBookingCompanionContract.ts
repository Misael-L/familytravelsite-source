import { z } from 'zod';
import { stayCalendarSpan } from './stayCalendarSpanContract';

// Match PostgreSQL's canonical UUID text, including imported UUIDs of any version.
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const text = (limit: number) =>
  z
    .string()
    .refine((s) => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s) && new TextEncoder().encode(s).length <= limit);
// Stay guidance is time(0). Never accept a fractional clock that PostgreSQL would round.
const clock = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
  .nullable();
const zone = text(128)
  .refine((s) => s === s.trim() && (s === 'UTC' || s.includes('/')) && !/^(posix|right)\//.test(s))
  .nullable();
const dates = stayCalendarSpan.superRefine((s, ctx) => {
  if (s.kind === 'trip_days' && s.arrival.day_index > s.departure.day_index)
    ctx.addIssue({ code: 'custom', message: 'A stay must depart on the arrival day or a later day.' });
  if (s.kind === 'trip_days' && [s.arrival, s.departure].some((d) => !id.safeParse(d.id).success))
    ctx.addIssue({ code: 'custom', message: 'Canonical observed day identities required.' });
});
const fields = z
  .object({
    location_id: id,
    dates,
    check_in_time: clock,
    check_in_window_end: clock,
    check_out_time: clock,
    check_in_window_end_day_offset: z.union([z.literal(0), z.literal(1)]),
    time_zone: zone,
    notes: text(20000).nullable(),
  })
  .strict();
const seconds = (v: string) => {
  const [h, m, s = '0'] = v.split(':');
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
};
/** Complete normalized stay facts; independent reservation facts never belong here. */
export const hotelStayTarget = fields
  .extend({ id })
  .strict()
  .superRefine((s, ctx) => {
    const end = s.check_in_window_end;
    const valid =
      end === null
        ? s.check_in_window_end_day_offset === 0
        : s.check_in_time !== null &&
          (s.check_in_window_end_day_offset === 0
            ? seconds(end) >= seconds(s.check_in_time)
            : seconds(end) < seconds(s.check_in_time));
    if (!valid)
      ctx.addIssue({ code: 'custom', message: 'Keep a complete explicit check-in window and overnight choice.' });
  });
/** Omission preserves; null explicitly clears nullable fields. No metadata replacement. */
export const hotelStayChanges = fields
  .partial()
  .strict()
  .superRefine((p, ctx) => {
    if (Object.values(p).some((v) => v === undefined))
      ctx.addIssue({ code: 'custom', message: 'Omit an untouched field; undefined is not a retained JSON choice.' });
  });
export type HotelStayTarget = z.infer<typeof hotelStayTarget>;
export type HotelStayChanges = z.infer<typeof hotelStayChanges>;
const arrival = z.discriminatedUnion('policy', [
  z.object({ policy: z.literal('preserve') }).strict(),
  z.object({ policy: z.literal('ensure'), visit_id: id }).strict(),
  z.object({ policy: z.literal('release') }).strict(),
]);
const format = z.literal('family.hotel-booking-companion.v1');
/** A future observed booking command owns this entire choice, not a second save. */
export const hotelBookingCompanion = z
  .discriminatedUnion('kind', [
    z.object({ format, kind: z.literal('retain') }).strict(),
    z.object({ format, kind: z.literal('unlink') }).strict(),
    z.object({ format, kind: z.literal('link'), stay_id: id }).strict(),
    z.object({ format, kind: z.literal('create'), target: hotelStayTarget, arrival }).strict(),
    z.object({ format, kind: z.literal('update'), stay_id: id, changes: hotelStayChanges, arrival }).strict(),
  ])
  .superRefine((p, ctx) => {
    if (p.kind === 'create' || p.kind === 'update') {
      if (p.kind === 'create' && p.arrival.policy === 'release')
        ctx.addIssue({ code: 'custom', message: 'A new stay has no owned arrival to release.' });
      if (p.arrival.policy === 'ensure' && p.arrival.visit_id === (p.kind === 'create' ? p.target.id : p.stay_id))
        ctx.addIssue({ code: 'custom', message: 'Use distinct stay and newly allocated arrival identities.' });
    }
    if (new TextEncoder().encode(JSON.stringify(p)).length > 65536)
      ctx.addIssue({ code: 'custom', message: 'The complete hotel companion exceeds its bound.' });
  });
export type HotelBookingCompanion = z.infer<typeof hotelBookingCompanion>;

/** Pure merge only. The server must obtain the original under its observed Trip lock. */
export function resolveHotelStayChanges(original: unknown, changes: unknown): HotelStayTarget {
  const before = hotelStayTarget.parse(original);
  const patch = hotelStayChanges.parse(changes);
  return hotelStayTarget.parse({ ...before, ...patch });
}
