import { z } from 'zod';
import { bookingConversionContext } from './bookingConversionContextContract';
import { bookingConversionIntent, checkedBookingConversionOutcome } from './bookingConversionUnitContract';
import { checkedBookingUnitReceipt } from './bookingUnitContract';
import { checkedHotelBookingOutcome, hotelBookingContext, hotelBookingIntent } from './hotelBookingUnitContract';
import { checkedHotelLocationOutcome, hotelLocationContext, hotelLocationIntent } from './hotelLocationUnitContract';
import {
  bookingUnitAnyContext as historicalContext,
  bookingUnitOriginal as historicalOriginal,
  checkedBookingUnitOriginalOutcome as historicalOutcome,
} from './ordinaryBookingContract';
import { checkedTimedBookingOutcome, timedBookingContext, timedBookingIntent } from './timedBookingUnitContract';

/** Dispatch versions without widening the immutable historical v1/v2 grammars. */
export const bookingUnitOriginal = z.union([
  historicalOriginal,
  timedBookingIntent,
  hotelBookingIntent,
  hotelLocationIntent,
  bookingConversionIntent,
]);
export const bookingUnitAnyContext = z.union([
  historicalContext,
  timedBookingContext,
  hotelBookingContext,
  hotelLocationContext,
  bookingConversionContext,
]);
export type BookingUnitOriginal = z.infer<typeof bookingUnitOriginal>;
export type BookingUnitAnyContext = z.infer<typeof bookingUnitAnyContext>;
export const bookingUnitGeneration = (value: { format: string }) =>
  value.format.endsWith('.v6')
    ? 6
    : value.format.endsWith('.v5')
      ? 5
      : value.format.endsWith('.v4')
        ? 4
        : value.format.endsWith('.v3')
          ? 3
          : value.format.endsWith('.v2')
            ? 2
            : 1;
export function checkedBookingUnitOriginalReceipt(p: BookingUnitOriginal, raw: unknown) {
  return checkedBookingUnitReceipt({ command: p.command }, raw);
}
export function checkedBookingUnitOriginalOutcome(p: BookingUnitOriginal, raw: unknown) {
  if (p.format === 'family.booking-unit-intent.v6') return checkedBookingConversionOutcome(p, raw);
  if (p.format === 'family.booking-unit-intent.v5') return checkedHotelLocationOutcome(p, raw);
  if (p.format === 'family.booking-unit-intent.v4') return checkedHotelBookingOutcome(p, raw);
  return p.format === 'family.booking-unit-intent.v3' ? checkedTimedBookingOutcome(p, raw) : historicalOutcome(p, raw);
}
