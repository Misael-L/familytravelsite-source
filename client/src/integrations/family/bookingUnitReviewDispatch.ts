import { z } from 'zod';
import {
  bookingUnitReviewIntent as previousIntent,
  checkedBookingUnitReviewOutcome as previousOutcome,
  checkedBookingUnitReviewReceipt as previousReceipt,
} from './bookingUnitReviewContract';
import {
  checkedTransportProposalReviewOutcome,
  checkedTransportProposalReviewReceipt,
  transportProposalReviewIntent,
} from './transportProposalContract';
export {
  bookingUnitFailure,
  bookingUnitReviewOriginalIdentity,
  bookingUnitReviewUrl,
} from './bookingUnitReviewContract';

/** v7 retains the established review command while binding its transport original. */
export const bookingUnitReviewIntent = z.union([previousIntent, transportProposalReviewIntent]);
export type BookingUnitReviewIntent = z.infer<typeof bookingUnitReviewIntent>;
export function checkedBookingUnitReviewReceipt(p: BookingUnitReviewIntent, raw: unknown) {
  return p.format === 'family.booking-unit-review-intent.v7'
    ? checkedTransportProposalReviewReceipt(p, raw)
    : previousReceipt(p, raw);
}
export function checkedBookingUnitReviewOutcome(p: BookingUnitReviewIntent, raw: unknown) {
  return p.format === 'family.booking-unit-review-intent.v7'
    ? checkedTransportProposalReviewOutcome(p, raw)
    : previousOutcome(p, raw);
}
