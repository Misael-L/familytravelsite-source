import type { BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
export function bookingReviewPerson(view: BookingReviewWorkspaceView, id: string) {
  const person = view.roster.find((p) => p.person_id === id);
  return person
    ? `${person.display_name}${person.is_guest ? ' · Guest' : ''}${person.active ? '' : ' · Inactive'}`
    : 'Person no longer in this Trip';
}
