import type { AssignmentOption } from '../../components/Planner/assignmentOptions';
import type { Reservation } from '../../types';
import type { BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';

/** Keep a retained current link selectable so clearing it is an explicit edit. */
export function retainedBookingChoices(original: Reservation | null | undefined) {
  const info = (
    original as
      | (Reservation & {
          family_booking_venue?: {
            location?: { name: string; deleted_at: string | null };
            visit?: { activity: string | null; deleted_at: string | null };
          };
        })
      | null
  )?.family_booking_venue;
  return {
    place:
      info?.location?.deleted_at && original?.place_id
        ? { value: original.place_id, label: `${info.location.name} (in Trash)` }
        : null,
    visit:
      info?.visit?.deleted_at && original?.assignment_id
        ? { value: original.assignment_id, label: `${info.visit.activity ?? 'Linked stop'} (in Trash)` }
        : null,
  };
}
export function retainedBookingStops(
  options: AssignmentOption[],
  original: Reservation | null | undefined
): AssignmentOption[] {
  const retained = retainedBookingChoices(original).visit;
  return retained && !options.some((o) => String(o.value) === String(retained.value))
    ? [...options, retained]
    : options;
}
export function shownBookingReference(view: BookingReviewWorkspaceView, key: string, value: unknown) {
  if (key === 'visit_id') {
    if (!value) return 'Unlinked';
    const visit = 'references' in view ? view.references.visits.find((v) => v.id === value) : undefined;
    return visit
      ? `${visit.activity ?? 'Linked stop'}${visit.deleted_at ? ' (in Trash)' : ''}`
      : 'Linked stop unavailable';
  }
  if (key === 'venue') {
    if (!value || typeof value !== 'object' || !('location_id' in value) || !('address_text' in value))
      return 'Not set';
    const place = 'references' in view ? view.references.locations.find((l) => l.id === value.location_id) : undefined;
    const label = value.location_id
      ? place
        ? `${place.name}${place.deleted_at ? ' (in Trash)' : ''}`
        : 'Saved place unavailable'
      : 'Unlinked';
    return `${label}; ${typeof value.address_text === 'string' ? value.address_text : 'Address not set'}`;
  }
  return null;
}
