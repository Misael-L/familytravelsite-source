import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { peopleView } from '../../tests/helpers/familyTripPeople';
import { resetOfflineTestDatabase } from '../../tests/helpers/offlineDb';
import { projectTripPeople } from '../integrations/family/tripPeopleContract';
import { setAuthed } from '../sync/authGate';
import { setForcedOffline } from '../sync/networkMode';
import { installPlannerReadPort } from './plannerReadPort';
import { tripMembersRepo } from './tripMembersRepo';
let release: (() => void) | undefined;
beforeEach(async () => {
  await resetOfflineTestDatabase();
  setForcedOffline(false);
  setAuthed(true);
  const data = projectTripPeople(peopleView(), (id) => Number(id.slice(-12)));
  release = installPlannerReadPort({
    members: async () => data,
    places: async () => ({ places: [] }),
    days: async () => ({ days: [] }),
  });
});
afterEach(() => {
  release?.();
  vi.unstubAllEnvs();
  setForcedOffline(false);
});
it('keeps the full management roster while new assignments exclude a retired guest and a nonattending owner', async () => {
  const roster = await tripMembersRepo.roster(1);
  expect(roster.owner).toMatchObject({ id: 4, selectable: false });
  expect(roster.members).toHaveLength(2);
  expect(roster.directory).toHaveLength(2);
  expect(roster.management_enabled).toBe(false);
  expect(await tripMembersRepo.list(1)).toEqual([expect.objectContaining({ id: 6, is_guest: false })]);
});
it('preserves legacy member lists whose server has no participation metadata', async () => {
  release?.();
  release = installPlannerReadPort({
    members: async () => ({ owner: { id: 4, username: 'Owner' }, members: [{ id: 6, username: 'Child' }] }),
    places: async () => ({ places: [] }),
    days: async () => ({ days: [] }),
  });
  expect((await tripMembersRepo.list(1)).map((v) => v.id)).toEqual([4, 6]);
});

it('refuses an older roster shape in a selected Family people cohort', async () => {
  release?.();
  release = installPlannerReadPort({
    members: async () => ({ members: [{ id: 6, username: 'Retired unknown' }] }),
    places: async () => ({ places: [] }),
    days: async () => ({ days: [] }),
  });
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  await expect(tripMembersRepo.list(1)).rejects.toThrow('current complete Family people read');
});

it('refuses unqualified offline rosters in the selected people cohort', async () => {
  release?.();
  release = undefined;
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  setForcedOffline(true);
  await expect(tripMembersRepo.list(1)).rejects.toThrow('Reconnect for a current complete Family people read');
});
