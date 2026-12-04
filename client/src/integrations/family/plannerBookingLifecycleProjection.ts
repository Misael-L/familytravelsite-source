import type { Reservation } from '../../types';
import type { BookingLifecycleSnapshot } from './bookingLifecycleReadContract';
import type { FamilyIdentityRegistry } from './identity';
import { FamilyApiError } from './repository';

/** Both sets receive the same checked resource/roster projection before one atomic Trip publication. */
export function projectPlannerBookingLifecycle(
  lifecycle: BookingLifecycleSnapshot | undefined,
  reservations: Reservation[],
  ids: FamilyIdentityRegistry
): { reservations: Reservation[]; familyBookingLifecycle: BookingLifecycleSnapshot | null } {
  if (!lifecycle) return { reservations, familyBookingLifecycle: null };
  const states = new Map(lifecycle.view.lifecycle.map((s) => [ids.register('reservation', s.reservation_id), s]));
  if (
    states.size !== reservations.length ||
    new Set(reservations.map((r) => r.id)).size !== states.size ||
    reservations.some((r) => r.trip_id !== ids.register('trip', lifecycle.view.scope.trip_id) || !states.has(r.id))
  )
    throw new FamilyApiError(
      502,
      'booking_lifecycle_projection',
      'The complete active and retained booking sets disagree.'
    );
  const retained = reservations.filter((r) => states.get(r.id)?.trashed_at !== null);
  return {
    reservations: reservations.filter((r) => states.get(r.id)?.trashed_at === null),
    familyBookingLifecycle: { view: lifecycle.view, retainedReservations: retained },
  };
}
