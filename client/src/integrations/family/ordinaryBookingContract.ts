import { z } from 'zod';
import { bookingCreationCommand, bookingCreationScope } from './bookingCreationContract';
import {
  bookingUnitChanges,
  bookingUnitContext,
  bookingUnitFailure,
  bookingUnitIntent,
  bookingUnitOutcome,
  bookingUnitPeople,
  checkedBookingUnitOutcome,
  checkedBookingUnitReceipt,
} from './bookingUnitContract';
import { locationId, locationSchema } from './planLocationContract';

const canonicalId = locationId.refine((id) => id === id.toLowerCase(), 'Canonical UUID required');
export const ordinaryBookingType = z.enum(['restaurant', 'event', 'tour', 'parking', 'other']);
export const bookingVenue = z
  .object({
    location_id: canonicalId.nullable(),
    address_text: z
      .string()
      .refine((s) => s === s.trim() && !!s && new TextEncoder().encode(s).length <= 8192)
      .nullable(),
  })
  .strict();
export const bookingReferences = z
  .object({
    locations: z.array(locationSchema.strict()).max(2000),
    visits: z
      .array(
        z
          .object({
            id: canonicalId,
            trip_id: canonicalId,
            revision: z.number().int().positive().safe(),
            plan_location_id: canonicalId.nullable(),
            deleted_at: z.string().nullable(),
            activity: z.string().nullable(),
            trip_day_id: canonicalId.nullable(),
          })
          .strict()
      )
      .max(2000),
  })
  .strict();
export function checkBookingReferences(refs: z.infer<typeof bookingReferences>, trip: string) {
  for (const rows of [refs.locations, refs.visits])
    if (new Set(rows.map((r) => r.id)).size !== rows.length || rows.some((r) => r.trip_id !== trip))
      bookingUnitFailure('The complete booking references belong to another Trip or contain duplicate identities.');
  return refs;
}
export const ordinaryBookingChanges = bookingUnitChanges
  .extend({
    type: ordinaryBookingType.optional(),
    venue: bookingVenue.optional(),
    visit_id: canonicalId.nullable().optional(),
  })
  .strict();
export const ordinaryBookingCreation = bookingCreationCommand.shape.booking
  .extend({ type: ordinaryBookingType, venue: bookingVenue, visit_id: canonicalId.nullable() })
  .strict();
const common = {
  format: z.literal('family.booking-unit.v2'),
  publication: z.enum(['direct', 'propose']),
  operation_id: canonicalId,
  reservation_id: canonicalId,
  scope: bookingCreationScope,
  observation: bookingUnitContext.shape.observation
    .extend({ references_sha256: z.string().regex(/^[a-f0-9]{64}$/) })
    .strict(),
  travelers: bookingUnitPeople,
};
export const ordinaryBookingCommand = z
  .discriminatedUnion('action', [
    z.object({ ...common, action: z.literal('create'), booking: ordinaryBookingCreation }).strict(),
    z.object({ ...common, action: z.literal('update'), booking: ordinaryBookingChanges }).strict(),
  ])
  .refine((c) => c.operation_id !== c.reservation_id);
export const ordinaryBookingContext = z
  .object({
    ...bookingUnitContext.shape,
    format: z.literal('family.booking-unit-context.v2'),
    state: bookingUnitContext.shape.state.unwrap().extend({ venue: bookingVenue }).strict().nullable(),
    observation: common.observation,
    references: bookingReferences,
  })
  .strict()
  .superRefine((c, ctx) => {
    try {
      const base = {
        ...c,
        format: 'family.booking-unit-context.v1',
        observation: {
          trip_revision: c.observation.trip_revision,
          state_sha256: c.observation.state_sha256,
          roster_sha256: c.observation.roster_sha256,
        },
        state: c.state && { booking: c.state.booking, travelers: c.state.travelers },
      };
      delete (base as Record<string, unknown>).references;
      bookingUnitContext.parse(base);
      checkBookingReferences(c.references, c.scope.trip_id);
      if (c.state?.venue.location_id && !c.references.locations.some((r) => r.id === c.state?.venue.location_id))
        throw new Error('Missing saved venue');
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Complete booking context identity or reference mismatch' });
    }
  });
export const ordinaryBookingIntent = z
  .object({
    format: z.literal('family.booking-unit-intent.v2'),
    source_url: bookingUnitIntent.shape.source_url,
    command: ordinaryBookingCommand,
  })
  .strict();
export const bookingUnitOriginal = z.union([bookingUnitIntent, ordinaryBookingIntent]);
export type BookingUnitOriginal = z.infer<typeof bookingUnitOriginal>;
export type OrdinaryBookingContext = z.infer<typeof ordinaryBookingContext>;
export const bookingUnitAnyContext = z.union([bookingUnitContext, ordinaryBookingContext]);
export type BookingUnitAnyContext = z.infer<typeof bookingUnitAnyContext>;
const ordinaryOutcome = z
  .object({ ...bookingUnitOutcome.shape, format: z.literal('family.booking-unit-outcome.v2') })
  .strict();
export function checkedBookingUnitOriginalReceipt(p: BookingUnitOriginal, raw: unknown) {
  // The receipt grammar is shared; only immutable operation/scope/publication facts are used.
  const common = p.command;
  const identity = {
    command: {
      scope: common.scope,
      operation_id: common.operation_id,
      reservation_id: common.reservation_id,
      action: common.action,
      publication: common.publication,
    },
  };
  return checkedBookingUnitReceipt(identity, raw);
}
export function checkedBookingUnitOriginalOutcome(p: BookingUnitOriginal, raw: unknown) {
  if (p.format === 'family.booking-unit-intent.v1') return checkedBookingUnitOutcome(p, raw);
  const o = ordinaryOutcome.parse(raw),
    c = p.command,
    s = o.current_scope;
  if (
    Object.entries({ trip_id: c.scope.trip_id, reservation_id: c.reservation_id, operation_id: c.operation_id }).some(
      ([k, value]) => o[k as keyof typeof o] !== value
    ) ||
    Object.entries({
      trip_id: c.scope.trip_id,
      family_id: c.scope.family_id,
      user_id: c.scope.user_id,
      person_id: c.scope.person_id,
    }).some(([k, value]) => s[k as keyof typeof s] !== value) ||
    (o.status === 'unknown' ? o.acknowledgement !== null : o.status !== 'cancelled' && o.acknowledgement === null) ||
    (o.status !== 'unknown' && o.status !== 'committed' && c.publication !== 'propose' && o.status !== 'cancelled') ||
    (o.acknowledgement &&
      (o.acknowledgement.status !== o.status ||
        o.acknowledgement.trip_id !== o.trip_id ||
        o.acknowledgement.operation_id !== o.operation_id ||
        o.acknowledgement.reservation_id !== o.reservation_id ||
        o.acknowledgement.action !== c.action))
  )
    bookingUnitFailure('The booking outcome differs from its exact original. Nothing was removed.');
  return o;
}
