import { z } from 'zod';
import { hotelBookingCompanion } from './hotelBookingCompanionContract';
import { hotelLocationCompanion } from './hotelLocationUnitContract';
import { bookingVenue } from './ordinaryBookingContract';
import { bookingTimingChoice } from './timedBookingUnitContract';

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const type = z.enum(['hotel', 'restaurant', 'event', 'tour', 'parking', 'other']);
const faithfulText = (value: unknown): boolean =>
  typeof value === 'string'
    ? !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value)
    : value !== null && typeof value === 'object'
      ? Object.values(value).every(faithfulText)
      : value !== undefined;
const retain = z.object({ kind: z.literal('retain') }).strict();
/** An explicit conversion choice, not a writer command or an authority grant. */
export const bookingTypeConversionChoice = z
  .object({
    format: z.literal('family.booking-type-conversion-choice.v1'),
    from_type: type,
    to_type: type,
    reason: z
      .string()
      .refine(
        (s) =>
          !!s &&
          s === s.trim() &&
          !s.includes('\0') &&
          !/[\uD800-\uDFFF]/u.test(s) &&
          new TextEncoder().encode(s).length <= 2000
      ),
    timing: z.discriminatedUnion('kind', [
      retain,
      z.object({ kind: z.literal('replace'), choice: bookingTimingChoice }).strict(),
    ]),
    venue: z.discriminatedUnion('kind', [
      retain,
      z
        .object({ kind: z.literal('set'), value: bookingVenue.extend({ location_id: id.nullable() }).strict() })
        .strict(),
    ]),
    visit: z.discriminatedUnion('kind', [
      retain,
      z.object({ kind: z.literal('set'), visit_id: id.nullable() }).strict(),
    ]),
    hotel: hotelBookingCompanion,
    location: hotelLocationCompanion,
  })
  .strict()
  .superRefine((c, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if ((c.from_type === 'hotel') === (c.to_type === 'hotel'))
      fail('Exactly one side of this conversion must be a hotel.');
    if (
      c.to_type === 'hotel'
        ? !['retain', 'link', 'create'].includes(c.hotel.kind)
        : !['retain', 'unlink'].includes(c.hotel.kind)
    )
      fail('Choose a stay relationship appropriate to the conversion direction.');
    if (
      c.location.kind !== 'retain' &&
      (c.to_type !== 'hotel' || c.venue.kind !== 'set' || c.venue.value.location_id !== c.location.location_id)
    )
      fail('Lodging edits require an explicitly selected final hotel venue.');
    const allocated: string[] = [];
    if (c.location.kind === 'create_manual') allocated.push(c.location.location_id);
    if (c.hotel.kind === 'create') {
      allocated.push(c.hotel.target.id);
      if (c.hotel.arrival.policy === 'ensure') allocated.push(c.hotel.arrival.visit_id);
      if (c.location.kind === 'create_manual' && c.hotel.target.location_id !== c.location.location_id)
        fail('A new lodging and stay must select the same location.');
    }
    if (new Set(allocated).size !== allocated.length)
      fail('New location, stay and arrival identities must be distinct.');
    // Preserve null/omission semantics and refuse values JSON cannot faithfully carry.
    const jsonText = JSON.stringify(c);
    if (!faithfulText(c) || new TextEncoder().encode(jsonText).length > 131072)
      fail('The complete conversion choice exceeds its bound.');
  });
export type BookingTypeConversionChoice = z.infer<typeof bookingTypeConversionChoice>;
