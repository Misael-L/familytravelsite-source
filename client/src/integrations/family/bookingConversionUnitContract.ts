import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { bookingTypeConversionChoice } from './bookingTypeConversionContract';
import {
  bookingUnitChanges,
  bookingUnitCommand,
  bookingUnitIntent,
  bookingUnitOutcome,
  bookingUnitPeople,
} from './bookingUnitContract';

const id = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase());
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const faithful = (v: unknown): boolean =>
  typeof v === 'string'
    ? !v.includes('\0') && !/[\uD800-\uDFFF]/u.test(v)
    : v !== null && typeof v === 'object'
      ? Object.values(v).every(faithful)
      : v !== undefined;
export const bookingConversionCommand = z
  .object({
    format: z.literal('family.booking-unit.v6'),
    action: z.literal('update'),
    publication: z.enum(['direct', 'propose']),
    operation_id: id,
    reservation_id: id,
    scope: bookingCreationScope,
    observation: z
      .object({
        trip_revision: z.number().int().positive().safe(),
        state_sha256: digest,
        roster_sha256: digest,
        companions_sha256: digest,
        locations_sha256: digest,
      })
      .strict(),
    booking: bookingUnitChanges.omit({ dates: true }).strict(),
    travelers: bookingUnitPeople,
    conversion: bookingTypeConversionChoice,
  })
  .strict()
  .superRefine((p, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const { conversion, observation, ...base } = p;
    const { companions_sha256: _companions, locations_sha256: _locations, ...oldObservation } = observation;
    const original = { ...base, format: 'family.booking-unit.v1', observation: oldObservation };
    if (
      !bookingUnitCommand.safeParse(original).success ||
      new TextEncoder().encode(JSON.stringify(original)).length > 131072
    )
      fail('The complete original booking fields, roster and scope must satisfy the qualified base contract.');
    const allocated = [p.operation_id, p.reservation_id];
    if (conversion.location.kind === 'create_manual') allocated.push(conversion.location.location_id);
    if (conversion.hotel.kind === 'create') {
      allocated.push(conversion.hotel.target.id);
      if (conversion.hotel.arrival.policy === 'ensure') allocated.push(conversion.hotel.arrival.visit_id);
    }
    if (new Set(allocated).size !== allocated.length)
      fail('Distinct operation, reservation and allocated child identities required.');
    if (conversion.to_type === 'hotel' && conversion.visit.kind === 'set' && conversion.visit.visit_id !== null)
      fail('Hotel bookings cannot link an ordinary visit; the stay arrival is independent.');
    if (!faithful(p) || new TextEncoder().encode(JSON.stringify(p)).length > 229376)
      fail('A complete bounded JSON conversion original is required.');
  });
export const bookingConversionIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v6'),
    source_url: bookingUnitIntent.shape.source_url,
    command: bookingConversionCommand,
  })
  .strict();
export const bookingConversionOutcome = z
  .object({ ...bookingUnitOutcome.shape, format: z.literal('family.booking-unit-outcome.v6') })
  .strict()
  .refine(
    (o) => bookingUnitOutcome.safeParse({ ...o, format: 'family.booking-unit-outcome.v1' }).success,
    'Bind the complete original decision.'
  );
export type BookingConversionCommand = z.infer<typeof bookingConversionCommand>;
export type BookingConversionIntent = z.infer<typeof bookingConversionIntent>;
export function checkedBookingConversionOutcome(p: BookingConversionIntent, raw: unknown) {
  const o = bookingConversionOutcome.parse(raw),
    c = p.command;
  if (
    o.operation_id !== c.operation_id ||
    o.reservation_id !== c.reservation_id ||
    o.trip_id !== c.scope.trip_id ||
    ['trip_id', 'family_id', 'user_id', 'person_id'].some(
      (k) => o.current_scope[k as keyof typeof o.current_scope] !== c.scope[k as keyof typeof c.scope]
    ) ||
    (['proposed', 'rejected'].includes(o.status) && c.publication !== 'propose') ||
    (o.acknowledgement &&
      (o.acknowledgement.action !== 'update' || (c.publication === 'direct' && o.status !== 'committed')))
  )
    throw new Error('The conversion outcome differs from the retained original.');
  return o;
}
