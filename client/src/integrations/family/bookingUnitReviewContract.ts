import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { bookingUnitFailure, bookingUnitIntent, bookingUnitReceipt } from './bookingUnitContract';
import { dependencyIdentity } from './packingBagDependencyContract';
import { locationId } from './planLocationContract';
import { stayCreationReview } from './stayCreationContract';

export const bookingUnitReviewCommand = stayCreationReview.extend({
  format: z.literal('family.booking-unit-review.v1'),
});
export const bookingUnitReviewIntentV1 = z
  .object({
    format: z.literal('family.booking-unit-review-intent.v1'),
    source_url: bookingUnitIntent.shape.source_url,
    command: bookingUnitReviewCommand,
    // Review acknowledgements identify the proposal author's booking operation.
    // Retain its exact identity separately from this review attempt's operation.
    booking: z
      .object({ operation_id: locationId, reservation_id: locationId, action: z.enum(['create', 'update']) })
      .strict(),
  })
  .strict()
  .refine(
    (p) => new TextEncoder().encode(JSON.stringify(p.command)).length <= 24000,
    'The complete review command exceeds its durable bound'
  );
export const bookingUnitReviewIntentV2 = z
  .object({
    ...bookingUnitReviewIntentV1.shape,
    format: z.literal('family.booking-unit-review-intent.v2'),
    protocol: z.literal('family.booking-unit.v2'),
  })
  .strict()
  .refine((p) => new TextEncoder().encode(JSON.stringify(p.command)).length <= 24000);
export const bookingUnitReviewIntentV3 = z
  .object({
    ...bookingUnitReviewIntentV1.shape,
    format: z.literal('family.booking-unit-review-intent.v3'),
    protocol: z.literal('family.booking-unit.v3'),
  })
  .strict()
  .refine((p) => new TextEncoder().encode(JSON.stringify(p.command)).length <= 24000);
const hotelReviewIntent = <V extends 4 | 5 | 6>(version: V) =>
  z
    .object({
      ...bookingUnitReviewIntentV1.shape,
      format: z.literal(`family.booking-unit-review-intent.v${version}`),
      protocol: z.literal(`family.booking-unit.v${version}`),
    })
    .strict()
    .refine((p) => new TextEncoder().encode(JSON.stringify(p.command)).length <= 24000);
export const bookingUnitReviewIntentV4 = hotelReviewIntent(4);
export const bookingUnitReviewIntentV5 = hotelReviewIntent(5);
export const bookingUnitReviewIntentV6 = hotelReviewIntent(6).refine(
  (p) => p.booking.action === 'update',
  'A conversion review identifies an existing booking update'
);
export const bookingUnitReviewIntent = z.union([
  bookingUnitReviewIntentV1,
  bookingUnitReviewIntentV2,
  bookingUnitReviewIntentV3,
  bookingUnitReviewIntentV4,
  bookingUnitReviewIntentV5,
  bookingUnitReviewIntentV6,
]);
const fields = {
  current_scope: bookingCreationScope,
  operation_id: locationId,
  proposal_id: locationId,
  acknowledgement: bookingUnitReceipt.nullable(),
};
export const bookingUnitReviewOutcomeV1 = z
  .object({
    format: z.literal('family.booking-unit-review-outcome.v1'),
    ...fields,
    status: z.enum(['unknown', 'committed', 'superseded']),
  })
  .strict()
  .refine((o) => (o.status === 'committed') === (o.acknowledgement !== null));
export const bookingUnitReviewOutcomeV2 = z
  .object({
    format: z.literal('family.booking-unit-review-outcome.v2'),
    ...fields,
    status: z.enum(['unknown', 'committed', 'superseded', 'cancelled']),
  })
  .strict()
  .refine((o) => (o.status === 'committed') === (o.acknowledgement !== null));
const outcome = z.union([bookingUnitReviewOutcomeV1, bookingUnitReviewOutcomeV2]);
export type BookingUnitReviewIntent = z.infer<typeof bookingUnitReviewIntent>;
export const bookingUnitReviewOriginalIdentity = (value: unknown) => dependencyIdentity(value, true);
export const bookingUnitReviewUrl = (trip: string | number) => `/trips/${trip}/family/booking-unit-review`;
export { bookingUnitFailure };
export function checkedBookingUnitReviewReceipt(p: BookingUnitReviewIntent, raw: unknown) {
  const a = bookingUnitReceipt.parse(raw),
    b = p.booking;
  if (
    a.trip_id !== p.command.scope.trip_id ||
    a.operation_id !== b.operation_id ||
    a.reservation_id !== b.reservation_id ||
    a.action !== b.action ||
    a.status !== (p.command.accept ? 'committed' : 'rejected')
  )
    bookingUnitFailure('The booking review receipt differs from its exact submitted proposal.');
  return a;
}
export function checkedBookingUnitReviewOutcome(p: BookingUnitReviewIntent, raw: unknown) {
  const o = outcome.parse(raw),
    s = o.current_scope,
    original = p.command.scope;
  if (
    (p.format === 'family.booking-unit-review-intent.v6' && o.format !== 'family.booking-unit-review-outcome.v2') ||
    o.operation_id !== p.command.operation_id ||
    o.proposal_id !== p.command.proposal_id ||
    s.trip_id !== original.trip_id ||
    s.family_id !== original.family_id ||
    s.person_id !== original.person_id ||
    s.user_id !== original.user_id
  )
    bookingUnitFailure('The booking review outcome belongs to another original. Nothing was removed.');
  if (o.acknowledgement) checkedBookingUnitReviewReceipt(p, o.acknowledgement);
  return o;
}
