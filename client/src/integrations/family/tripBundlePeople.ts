import type { FamilyDashboardTrip } from '@family/backend/dashboard';
import { FamilyApiError } from './errors';
import { projectTripPeopleRoster, type TripPeopleView } from './tripPeopleContract';

/** A bundle may label ownership only from its checked canonical people packet.
 * This is presentation, not permission to issue a management command. */
export function checkedTripBundlePeople(
  header: FamilyDashboardTrip,
  people: TripPeopleView,
  revision: number,
  actor: { userId: string; personId: string; familyId: string },
  register: (person: string) => number
) {
  if (
    !Number.isSafeInteger(revision) ||
    revision <= 0 ||
    header.family_trip_revision !== revision ||
    people.revision !== String(revision) ||
    header.id !== people.scope.trip_id ||
    header.family_id !== people.scope.family_id ||
    people.scope.family_id !== actor.familyId ||
    people.scope.user_id !== actor.userId ||
    people.scope.person_id !== actor.personId ||
    people.scope.layer !== 'published'
  )
    throw new FamilyApiError(
      409,
      'planner_bundle_changed',
      'The Trip header, people and planner changed between reads.'
    );
  return {
    members: projectTripPeopleRoster(people, register),
    familyTripPeopleSnapshot: people,
    ownership: {
      // A Family Person is not a Nest account/creator. Keep that boundary intact.
      family_owner_person_id: people.ownership.person_id,
      is_owner: people.ownership.person_id === actor.personId ? 1 : 0,
      owner_username: people.owner?.display_name ?? null,
    },
  };
}
