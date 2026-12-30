import { familyTripRowToDashboardTrip } from '@family/backend/dashboard';
import { expect, it } from 'vitest';
import { id, peopleScope, peopleView } from '../../../tests/helpers/familyTripPeople';
import { FamilyIdentityRegistry } from './identity';
import { checkedTripBundlePeople } from './tripBundlePeople';
function fixture() {
  const people = peopleView();
  people.revision = '7';
  const actor = { userId: peopleScope.user_id, personId: peopleScope.person_id, familyId: peopleScope.family_id };
  const header = familyTripRowToDashboardTrip({
    id: peopleScope.trip_id,
    family_id: peopleScope.family_id,
    revision: 7,
    name: 'Review',
    notes: null,
    start_at: null,
    end_at: null,
    status: 'planning',
    cover_url: null,
    archived_at: null,
    reminder_days: 3,
  });
  const ids = new FamilyIdentityRegistry(actor.userId);
  const project = () => checkedTripBundlePeople(header, people, 7, actor, (p) => ids.register('person', p));
  return { people, actor, header, ids, project };
}
it('retains the database revision and leaves older data unversioned', () => {
  const f = fixture();
  expect(f.header.family_trip_revision).toBe(7);
  const { family_trip_revision: _revision, ...old } = f.header;
  expect(old).not.toHaveProperty('family_trip_revision');
});
it('keeps a nonparticipating owner out of the roster and retains distinct inactive guests', () => {
  const f = fixture(),
    p = f.project();
  expect(p.members).toHaveLength(2);
  expect(p.members.map((x) => x.username)).toEqual(['Same name', 'Same name']);
  expect(new Set(p.members.map((x) => x.id)).size).toBe(2);
  expect(p.members[1]).toMatchObject({ is_guest: true, selectable: false, is_active: false });
  expect(p.ownership).toEqual({ family_owner_person_id: peopleScope.person_id, is_owner: 1, owner_username: 'Owner' });
  expect(p.members.some((x) => x.id === f.ids.register('person', peopleScope.person_id))).toBe(false);
  expect(p.familyTripPeopleSnapshot).toBe(f.people);
});
it('does not promote a manager or the legacy always-owner header to canonical owner', () => {
  const f = fixture();
  f.actor.personId = id(6);
  f.people.scope.person_id = id(6);
  f.header.is_owner = 1;
  expect(f.project().ownership).toMatchObject({ is_owner: 0, owner_username: 'Owner' });
  expect(f.people.authority.manage).toBe(true);
});
it('does not invent an owner for an unassigned trip', () => {
  const f = fixture();
  f.people.owner = null;
  f.people.ownership = { person_id: null, creator_person_id: null, source: 'unassigned' };
  f.header.owner_username = 'Legacy name';
  expect(f.project().ownership).toEqual({ family_owner_person_id: null, is_owner: 0, owner_username: null });
});
it.each([
  'header revision',
  'missing revision',
  'unsafe revision',
  'people revision',
  'trip',
  'header family',
  'actor family',
  'actor user',
  'actor person',
  'layer',
])('refuses %s disagreement before bundle publication', (kind) => {
  const f = fixture();
  if (kind === 'header revision') f.header.family_trip_revision = 8;
  if (kind === 'missing revision') delete f.header.family_trip_revision;
  if (kind === 'unsafe revision') f.header.family_trip_revision = Number.MAX_SAFE_INTEGER + 1;
  if (kind === 'people revision') f.people.revision = '8';
  if (kind === 'trip') f.header.id = id(88);
  if (kind === 'header family') f.header.family_id = id(88);
  if (kind === 'actor family') f.actor.familyId = id(88);
  if (kind === 'actor user') f.actor.userId = id(88);
  if (kind === 'actor person') f.actor.personId = id(88);
  if (kind === 'layer') f.people.scope.layer = 'myDraft' as never;
  expect(f.project).toThrow(/changed between reads/);
});
