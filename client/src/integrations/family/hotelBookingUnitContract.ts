import { z } from 'zod';
import { bookingCreationCommand } from './bookingCreationContract';
import {
  bookingUnitChanges,
  bookingUnitContext,
  bookingUnitFailure,
  bookingUnitIntent,
  bookingUnitOutcome,
  bookingUnitPeople,
  bookingUnitReceipt,
} from './bookingUnitContract';
import { hotelBookingCompanion } from './hotelBookingCompanionContract';
import { bookingReferences, checkBookingReferences } from './ordinaryBookingContract';
import { locationId } from './planLocationContract';
import { stayCompanionView } from './stayCreationContract';
import { timedBookingContext } from './timedBookingUnitContract';

const id = locationId.refine((s) => s === s.toLowerCase());
const observation = bookingUnitContext.shape.observation
  .extend({ companions_sha256: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
const common = {
  format: z.literal('family.booking-unit.v4'),
  publication: z.enum(['direct', 'propose']),
  operation_id: id,
  reservation_id: id,
  scope: bookingUnitContext.shape.scope,
  observation,
  travelers: bookingUnitPeople,
  hotel: hotelBookingCompanion,
};
/** One booking/stay/arrival operation; no independent child dispatch is permitted. */
export const hotelBookingCommand = z
  .discriminatedUnion('action', [
    z
      .object({
        ...common,
        action: z.literal('create'),
        booking: bookingCreationCommand.shape.booking.extend({ type: z.literal('hotel') }).strict(),
      })
      .strict(),
    z.object({ ...common, action: z.literal('update'), booking: bookingUnitChanges }).strict(),
  ])
  .superRefine((p, ctx) => {
    const ids = [p.operation_id, p.reservation_id];
    if (p.hotel.kind === 'create') ids.push(p.hotel.target.id);
    else if (p.hotel.kind === 'link' || p.hotel.kind === 'update') ids.push(p.hotel.stay_id);
    if ((p.hotel.kind === 'create' || p.hotel.kind === 'update') && p.hotel.arrival.policy === 'ensure')
      ids.push(p.hotel.arrival.visit_id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'Use distinct operation and owned child identities.' });
    if (new TextEncoder().encode(JSON.stringify(p)).length > 196608)
      ctx.addIssue({ code: 'custom', message: 'The complete hotel unit exceeds its bound.' });
  });
export const hotelBookingIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v4'),
    source_url: bookingUnitIntent.shape.source_url,
    command: hotelBookingCommand,
  })
  .strict();
export type HotelBookingIntent = z.infer<typeof hotelBookingIntent>;

export const hotelBookingContext = z
  .object({
    ...bookingUnitContext.shape,
    format: z.literal('family.booking-unit-context.v4'),
    observation,
    stays: stayCompanionView.shape.stays,
    linked_stay: z.object({ stay_id: id, active: z.boolean() }).strict().nullable(),
    references: bookingReferences,
    days: timedBookingContext.shape.days,
    stay_admission: bookingUnitContext.shape.admission,
    native_controls: z.boolean(),
  })
  .strict()
  .superRefine((c, ctx) => {
    try {
      const { companions_sha256: _digest, ...observed } = c.observation;
      bookingUnitContext.parse({
        format: 'family.booking-unit-context.v1',
        scope: c.scope,
        reservation_id: c.reservation_id,
        action: c.action,
        state: c.state,
        roster: c.roster,
        observation: observed,
        admission: c.admission,
        native_controls: c.native_controls,
      });
      checkBookingReferences(c.references, c.scope.trip_id);
      if (c.state && c.state.booking.record.type !== 'hotel') throw new Error('Hotel context required.');
      if (c.action === 'create' && c.linked_stay !== null) throw new Error('A new booking has no saved link.');
      if (
        c.stays.some(
          (s) =>
            s.calendar.trip_id !== c.scope.trip_id ||
            !s.calendar.active ||
            s.calendar.trip_revision !== c.observation.trip_revision ||
            s.location.trip_id !== c.scope.trip_id
        ) ||
        new Set(c.stays.map((s) => s.calendar.stay_id)).size !== c.stays.length
      )
        throw new Error('Stay choices must be active, distinct and belong to this Trip.');
      if (c.linked_stay?.active && !c.stays.some((s) => s.calendar.stay_id === c.linked_stay?.stay_id))
        throw new Error('Missing current linked stay.');
      if (c.linked_stay && !c.linked_stay.active && c.stays.some((s) => s.calendar.stay_id === c.linked_stay?.stay_id))
        throw new Error('Retained Trash cannot be an active stay choice.');
      if (c.days.some((d) => d.trip_id !== c.scope.trip_id) || new Set(c.days.map((d) => d.id)).size !== c.days.length)
        throw new Error('Day choices must be distinct and belong to this Trip.');
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Complete hotel context identity, state or reference mismatch.' });
    }
  });
export type HotelBookingContext = z.infer<typeof hotelBookingContext>;
export const hotelBookingOutcome = z
  .object({ ...bookingUnitOutcome.shape, format: z.literal('family.booking-unit-outcome.v4') })
  .strict()
  .superRefine((o, ctx) => {
    if (!bookingUnitOutcome.safeParse({ ...o, format: 'family.booking-unit-outcome.v1' }).success)
      ctx.addIssue({ code: 'custom', message: 'Outcome must bind its original hotel decision and final status.' });
  });

/** Resolve only the exact retained original; a new Auth session may inspect it. */
export function checkedHotelBookingOutcome(p: HotelBookingIntent, raw: unknown) {
  const o = hotelBookingOutcome.parse(raw),
    c = p.command,
    s = o.current_scope;
  if (
    Object.entries({ trip_id: c.scope.trip_id, reservation_id: c.reservation_id, operation_id: c.operation_id }).some(
      ([k, v]) => o[k as keyof typeof o] !== v
    ) ||
    Object.entries({
      trip_id: c.scope.trip_id,
      family_id: c.scope.family_id,
      user_id: c.scope.user_id,
      person_id: c.scope.person_id,
    }).some(([k, v]) => s[k as keyof typeof s] !== v) ||
    (o.status === 'unknown' ? o.acknowledgement !== null : o.status !== 'cancelled' && o.acknowledgement === null) ||
    (o.status !== 'unknown' && o.status !== 'committed' && o.status !== 'cancelled' && c.publication !== 'propose') ||
    (o.acknowledgement && o.acknowledgement.status !== o.status)
  )
    bookingUnitFailure('The hotel outcome differs from its exact original. Nothing was removed.');
  if (o.acknowledgement) {
    const a = bookingUnitReceipt.parse(o.acknowledgement);
    if (
      a.trip_id !== c.scope.trip_id ||
      a.operation_id !== c.operation_id ||
      a.reservation_id !== c.reservation_id ||
      a.action !== c.action ||
      (c.publication === 'direct' && o.status !== 'committed')
    )
      bookingUnitFailure('The final hotel acknowledgement differs from its exact original. Nothing was removed.');
  }
  return o;
}
