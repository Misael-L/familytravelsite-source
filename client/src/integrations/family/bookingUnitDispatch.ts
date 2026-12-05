import { z } from 'zod';
import {
  bookingUnitGeneration as previousGeneration,
  bookingUnitOriginal as previousOriginal,
  checkedBookingUnitOriginalOutcome as previousOutcome,
  checkedBookingUnitOriginalReceipt as previousReceipt,
} from './bookingUnitVersions';
import {
  checkedTransportProposalOutcome,
  checkedTransportProposalReceipt,
  transportProposalIntent,
} from './transportProposalContract';

/** Dispatch complete originals; the historical form grammars remain unchanged. */
export const bookingUnitOriginal = z.union([previousOriginal, transportProposalIntent]);
export type BookingUnitOriginal = z.infer<typeof bookingUnitOriginal>;
export const bookingUnitGeneration = (p: { format: string }) => (p.format.endsWith('.v7') ? 7 : previousGeneration(p));
export function checkedBookingUnitOriginalReceipt(p: BookingUnitOriginal, raw: unknown) {
  return p.format === 'family.booking-unit-intent.v7'
    ? checkedTransportProposalReceipt(p, raw)
    : previousReceipt(p, raw);
}
export function checkedBookingUnitOriginalOutcome(p: BookingUnitOriginal, raw: unknown) {
  return p.format === 'family.booking-unit-intent.v7'
    ? checkedTransportProposalOutcome(p, raw)
    : previousOutcome(p, raw);
}
