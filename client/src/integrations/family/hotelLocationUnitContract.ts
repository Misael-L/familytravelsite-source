import { z } from 'zod';
import { bookingUnitFailure, bookingUnitIntent } from './bookingUnitContract';
import { hotelBookingCommand, hotelBookingContext, hotelBookingOutcome } from './hotelBookingUnitContract';
import { bookingVenue } from './ordinaryBookingContract';

const id = z
  .string()
  .length(36)
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const sortedIds = z
  .array(id)
  .max(4000)
  .refine((ids) => ids.every((value, i) => i === 0 || ids[i - 1] < value), 'Sorted distinct identities required.');
export const hotelLocationAffected = z
  .object({
    stays: sortedIds,
    visits: sortedIds,
    bookings: sortedIds,
    retained_stays: z.number().int().min(0).max(10000),
    retained_visits: z.number().int().min(0).max(10000),
  })
  .strict();
const text = (limit: number) =>
  z
    .string()
    .refine(
      (s) =>
        s !== '' && s === s.trim() && !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s) && Array.from(s).length <= limit,
      'Canonical bounded lodging text required.'
    );
const decimal = (limit: number) =>
  z
    .string()
    .regex(/^-?[0-9]{1,3}(?:\.[0-9]{1,8})?$/)
    .refine((s) => s === s.trim() && Math.abs(Number(s)) <= limit, 'Exact in-range coordinate text required.');
const coordinates = z.object({ latitude: decimal(90), longitude: decimal(180) }).strict();
const fields = z.object({
  label: text(500).nullable(),
  address: text(2000).nullable(),
  coordinates: coordinates.nullable(),
});
export const hotelLocationChanges = fields
  .partial()
  .strict()
  .refine((p) => Object.values(p).every((v) => v !== undefined), 'Omit untouched fields; undefined is not JSON.');
const withinBound = (value: unknown, limit: number) => {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length <= limit;
  } catch {
    return false;
  }
};
const companionFormat = z.literal('family.hotel-location-companion.v1');
/** The complete unit owns this choice; it is never an independent location save. */
export const hotelLocationCompanion = z
  .discriminatedUnion('kind', [
    z.object({ format: companionFormat, kind: z.literal('retain') }).strict(),
    fields
      .extend({ format: companionFormat, kind: z.literal('create_manual'), location_id: id, label: text(500) })
      .strict(),
    z
      .object({
        format: companionFormat,
        kind: z.literal('update'),
        location_id: id,
        changes: hotelLocationChanges,
        affected: hotelLocationAffected,
      })
      .strict(),
  ])
  .refine((p) => withinBound(p, 32768), 'The complete hotel location companion exceeds its bound.');
const observation = hotelBookingContext.shape.observation
  .extend({ locations_sha256: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
const [create, update] = hotelBookingCommand.options;
const common = { format: z.literal('family.booking-unit.v5'), observation, location: hotelLocationCompanion };
export const hotelLocationCommand = z
  .discriminatedUnion('action', [
    create.extend({ ...common, booking: create.shape.booking.extend({ venue: bookingVenue }).strict() }).strict(),
    update
      .extend({ ...common, booking: update.shape.booking.extend({ venue: bookingVenue.optional() }).strict() })
      .strict(),
  ])
  .superRefine((p, ctx) => {
    const { location, booking, observation: observed, ...rest } = p;
    const { venue: _venue, ...baseBooking } = booking;
    const { locations_sha256: _digest, ...baseObservation } = observed;
    if (
      !hotelBookingCommand.safeParse({
        ...rest,
        format: 'family.booking-unit.v4',
        booking: baseBooking,
        observation: baseObservation,
      }).success
    )
      ctx.addIssue({ code: 'custom', message: 'The complete original hotel unit must satisfy v4 validation.' });
    if (Object.values(booking).some((v) => v === undefined))
      ctx.addIssue({ code: 'custom', message: 'Omit an untouched booking field; undefined is not JSON.' });
    if (location.kind !== 'retain' && booking.venue?.location_id !== location.location_id)
      ctx.addIssue({ code: 'custom', message: 'Location edits require their explicitly selected booking venue.' });
    if (location.kind === 'create_manual') {
      const ids = [p.operation_id, p.reservation_id, location.location_id];
      if (p.hotel.kind === 'create') ids.push(p.hotel.target.id);
      else if (p.hotel.kind === 'link' || p.hotel.kind === 'update') ids.push(p.hotel.stay_id);
      if ((p.hotel.kind === 'create' || p.hotel.kind === 'update') && p.hotel.arrival.policy === 'ensure')
        ids.push(p.hotel.arrival.visit_id);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({ code: 'custom', message: 'Use distinct new location, operation and owned child identities.' });
    }
    if (!withinBound(p, 229376))
      ctx.addIssue({ code: 'custom', message: 'The complete hotel location unit exceeds its bound.' });
  });
export const hotelLocationIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v5'),
    source_url: bookingUnitIntent.shape.source_url,
    command: hotelLocationCommand,
  })
  .strict();

export const hotelLocationContext = z
  .object({
    ...hotelBookingContext.shape,
    format: z.literal('family.booking-unit-context.v5'),
    observation,
    hotel_venue: bookingVenue.nullable(),
    location_impacts: z
      .array(z.object({ location_id: id, affected: hotelLocationAffected }).strict())
      .max(2000)
      .refine(
        (rows) => rows.every((row, i) => i === 0 || rows[i - 1].location_id < row.location_id),
        'Sorted distinct location impacts required.'
      ),
    location_admission: hotelBookingContext.shape.admission,
  })
  .strict()
  .superRefine((c, ctx) => {
    const { hotel_venue, location_impacts, location_admission: _admission, observation: observed, ...base } = c;
    const { locations_sha256: _digest, ...baseObservation } = observed;
    if (
      !hotelBookingContext.safeParse({
        ...base,
        format: 'family.booking-unit-context.v4',
        observation: baseObservation,
      }).success
    )
      ctx.addIssue({ code: 'custom', message: 'The complete original hotel context must satisfy v4 validation.' });
    const active = c.references.locations
      .filter((l) => l.deleted_at === null)
      .map((l) => l.id)
      .sort();
    if (
      active.length !== location_impacts.length ||
      active.some((value, i) => value !== location_impacts[i]?.location_id)
    )
      ctx.addIssue({ code: 'custom', message: 'Location impacts must cover exactly the active Trip locations.' });
    if (
      (c.action === 'create' && hotel_venue !== null) ||
      (hotel_venue?.location_id && !c.references.locations.some((l) => l.id === hotel_venue.location_id))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'An independent saved hotel venue must bind its original Trip context.',
      });
    if (!withinBound(c, 16777216))
      ctx.addIssue({ code: 'custom', message: 'The complete hotel location context exceeds its bound.' });
  });
export const hotelLocationOutcome = z
  .object({ ...hotelBookingOutcome.shape, format: z.literal('family.booking-unit-outcome.v5') })
  .strict()
  .refine(
    (o) => hotelBookingOutcome.safeParse({ ...o, format: 'family.booking-unit-outcome.v4' }).success,
    'Outcome must bind the original hotel location decision and final status.'
  );
export type HotelLocationCompanion = z.infer<typeof hotelLocationCompanion>;
export type HotelLocationCommand = z.infer<typeof hotelLocationCommand>;
export type HotelLocationIntent = z.infer<typeof hotelLocationIntent>;
export type HotelLocationContext = z.infer<typeof hotelLocationContext>;
export type HotelLocationOutcome = z.infer<typeof hotelLocationOutcome>;

/** Resolve the retained original, including an approved proposal, across Auth sessions. */
export function checkedHotelLocationOutcome(p: HotelLocationIntent, raw: unknown) {
  const o = hotelLocationOutcome.parse(raw),
    c = p.command;
  if (
    Object.entries({ trip_id: c.scope.trip_id, reservation_id: c.reservation_id, operation_id: c.operation_id }).some(
      ([k, value]) => o[k as keyof typeof o] !== value
    ) ||
    Object.entries({
      trip_id: c.scope.trip_id,
      family_id: c.scope.family_id,
      user_id: c.scope.user_id,
      person_id: c.scope.person_id,
    }).some(([k, value]) => o.current_scope[k as keyof typeof o.current_scope] !== value) ||
    (['proposed', 'rejected'].includes(o.status) && c.publication !== 'propose') ||
    (o.acknowledgement &&
      (o.acknowledgement.action !== c.action || (c.publication === 'direct' && o.status !== 'committed')))
  )
    bookingUnitFailure('The hotel location outcome differs from its exact original. Nothing was removed.');
  return o;
}
