import type { TripPeopleView } from '../../src/integrations/family/tripPeopleContract';
export const id = (n: number) => `ab320000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const peopleScope = {
  version: 1 as const,
  layer: 'published' as const,
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
export function peopleView(): TripPeopleView {
  const owner = {
    person_id: id(4),
    roster_id: null,
    display_name: 'Owner',
    color: null,
    kind: 'family_person' as const,
    archived: false,
    is_active: false,
    selectable: false,
    owner_eligible: true,
  };
  const child = {
    ...owner,
    person_id: id(6),
    roster_id: id(7),
    display_name: 'Same name',
    is_active: true,
    selectable: true,
    owner_eligible: false,
  };
  const guest = {
    ...child,
    person_id: id(8),
    roster_id: id(9),
    kind: 'trip_guest' as const,
    is_active: false,
    selectable: false,
  };
  return {
    format: 'family.trip-people-view.v1',
    scope: { ...peopleScope },
    revision: '9007199254740993',
    roster: [child, guest],
    directory: [owner, child],
    owner,
    ownership: { person_id: owner.person_id, source: 'creator_default', creator_person_id: owner.person_id },
    authority: { manage: true },
    admission: { management_commands: false, native_controls: false },
  };
}
