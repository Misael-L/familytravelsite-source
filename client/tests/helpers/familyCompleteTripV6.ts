import type { CompleteTripV6Data } from '../../src/integrations/family/completeTripV6';
import type { TripPeopleView } from '../../src/integrations/family/tripPeopleContract';
import { completeId } from './familyCompleteTrip';
import { exactTripCapture } from './familyCompleteTripV5';
export function peopleTripCapture() {
  const c = exactTripCapture();
  const { members, ...companions } = c.data.companions;
  const owner = {
    person_id: c.scope.person_id,
    roster_id: null,
    display_name: 'Non-traveling owner',
    color: null,
    kind: 'family_person' as const,
    archived: false,
    is_active: false,
    selectable: false,
    owner_eligible: true,
  };
  const child = {
    ...owner,
    person_id: completeId(901),
    roster_id: completeId(910),
    display_name: 'Same name',
    is_active: true,
    selectable: true,
    owner_eligible: false,
  };
  const guest = {
    ...child,
    person_id: completeId(902),
    roster_id: completeId(911),
    kind: 'trip_guest' as const,
    is_active: false,
    selectable: false,
  };
  const family = members
    .filter((r) => ![owner.person_id, child.person_id, guest.person_id].includes(r.person_id))
    .map((r, i) => ({
      ...child,
      person_id: r.person_id,
      roster_id: completeId(920 + i),
      display_name: (Array.isArray(r.people) ? r.people[0] : r.people).display_name,
      color: (Array.isArray(r.people) ? r.people[0] : r.people).color,
    }));
  const people: TripPeopleView = {
    format: 'family.trip-people-view.v1',
    scope: { ...c.data.expenses.scope, version: 1, layer: 'published' },
    revision: String(c.data.core.trip_revision),
    roster: [...family, child, guest],
    directory: [owner, ...family, child],
    owner,
    ownership: { person_id: owner.person_id, source: 'creator_default', creator_person_id: owner.person_id },
    authority: { manage: true },
    admission: { management_commands: false, native_controls: false },
  };
  const data: CompleteTripV6Data = { ...c.data, companions, people };
  return { ...c, data };
}
