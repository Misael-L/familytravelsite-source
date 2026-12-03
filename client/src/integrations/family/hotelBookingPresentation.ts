import type { Reservation } from '../../types';

/** An explicitly classified hotel address wins even when cleared. Undefined is
 * reserved for the historical/unclassified path, whose facts are not migrated here. */
export function classifiedHotelBookingAddress(reservation: Reservation): string | undefined {
  if (reservation.type !== 'hotel') return undefined;
  const venue = (
    reservation as Reservation & {
      family_hotel_booking?: { venue: { location_id: string | null; address_text: string | null } | null };
    }
  ).family_hotel_booking?.venue;
  return venue ? (venue.address_text ?? '') : undefined;
}

/** Shared initializer: a classified clear stays clear; unclassified legacy
 * bookings retain the established presentation fallback without being migrated. */
export function hotelBookingFormAddress(
  reservation: Reservation,
  savedPlaceAddress: string | null | undefined
): string {
  return classifiedHotelBookingAddress(reservation) ?? (savedPlaceAddress || reservation.location || '');
}
