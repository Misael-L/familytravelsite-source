import { describe, expect, it } from 'vitest';
import { id, peopleScope, peopleView } from '../../../tests/helpers/familyTripPeople';
import { parseTripPeopleView, projectTripPeople, type TripPeopleView } from './tripPeopleContract';
describe('Complete scoped Trip people view', () => {
  it('preserves decimal revisions, retired guest identity and a nonattending owner', () => {
    const p = parseTripPeopleView(peopleView(), peopleScope);
    expect(p.revision).toBe('9007199254740993');
    const display = projectTripPeople(p, (uuid) => Number(uuid.slice(-12)));
    expect(display.owner).toMatchObject({ id: 4, selectable: false });
    expect(display.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 6, is_guest: false, selectable: true }),
        expect.objectContaining({ id: 8, is_guest: true, selectable: false }),
      ])
    );
    expect(display.management_enabled).toBe(false);
  });
  it.each(['trip_id', 'family_id', 'user_id', 'person_id', 'session_id'] as const)('refuses a changed %s', (key) => {
    const p = peopleView();
    p.scope[key] = id(99);
    expect(() => parseTripPeopleView(p, peopleScope)).toThrow();
  });
  it.each([
    (p: TripPeopleView) => {
      p.roster.push(p.roster[0]);
    },
    (p: TripPeopleView) => {
      p.directory.push(p.directory[0]);
    },
    (p: TripPeopleView) => {
      p.roster[1].roster_id = p.roster[0].roster_id;
    },
    (p: TripPeopleView) => {
      p.roster[1].selectable = true;
    },
    (p: TripPeopleView) => {
      p.roster[1].owner_eligible = true;
    },
    (p: TripPeopleView) => {
      p.directory.push(p.roster[1]);
    },
    (p: TripPeopleView) => {
      if (!p.owner) throw new Error('Owner fixture required');
      p.owner.is_active = true;
      p.owner.selectable = true;
    },
    (p: TripPeopleView) => {
      p.owner = null;
    },
    (p: TripPeopleView) => {
      p.ownership.source = 'unassigned';
    },
    (p: TripPeopleView) => {
      p.directory = p.directory.filter((v) => v.person_id !== p.roster[0].person_id);
    },
    (p: TripPeopleView) => {
      p.directory[1] = { ...p.directory[1], display_name: 'Changed' };
    },
    (p: TripPeopleView) => {
      p.roster[1] = { ...p.roster[1], user_id: id(99) } as never;
    },
    (p: TripPeopleView) => {
      p.admission.management_commands = true as never;
    },
    (p: TripPeopleView) => {
      p.revision = '9223372036854775808';
    },
  ])('refuses inconsistent or unreviewed people data %#', (change) => {
    const p = peopleView();
    change(p);
    expect(() => parseTripPeopleView(p, peopleScope)).toThrow();
  });
  it('retains distinct same-name guests without creating directory entries', () => {
    const p = peopleView();
    p.roster.push({ ...p.roster[1], person_id: id(10), roster_id: id(11) });
    expect(parseTripPeopleView(p, peopleScope).roster.map((v) => v.person_id)).toEqual([id(6), id(8), id(10)]);
  });
});
