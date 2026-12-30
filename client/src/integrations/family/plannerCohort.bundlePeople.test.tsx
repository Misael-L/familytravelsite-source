// organize-imports-ignore
// sort-imports-ignore
import '../../../tests/helpers/familyPlannerCohort/state';
import { afterEach, expect, it, vi } from 'vitest';
import '../../../tests/helpers/familyPlannerCohort/setup';
import { load } from '../../../tests/helpers/familyPlannerCohort/core';
import { cohortState, family, trip, uuid } from '../../../tests/helpers/familyPlannerCohort/state';
import { peopleView } from '../../../tests/helpers/familyTripPeople';
import * as peopleRead from './tripPeopleRead';
import { useTripStore } from '../../store/tripStore';
import { offlineDb } from '../../db/offlineDb';

async function setup(revisionAfter: number = 1) {
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  const { repo, session } = cohortState;
  const people = peopleView();
  people.revision = '1';
  people.scope = {
    version: 1,
    layer: 'published',
    trip_id: trip,
    family_id: family,
    user_id: session.userId,
    person_id: session.personId,
    session_id: uuid(9700),
  };
  // A different canonical owner is not a traveler; the viewer may manage but is not owner.
  const owner = { ...people.owner!, person_id: uuid(9701) };
  people.owner = owner;
  people.directory[0] = owner;
  people.ownership = { person_id: owner.person_id, creator_person_id: owner.person_id, source: 'explicit' };
  const ids = (await repo.views()).ids;
  vi.spyOn(peopleRead, 'createTripPeopleSnapshotReader').mockReturnValue(async () => ({
    value: people,
    ids,
    check: () => {},
    fence: async () => {},
  }));
  const readHeader = repo.tripHeader.bind(repo);
  let reads = 0;
  const header = vi.spyOn(repo, 'tripHeader').mockImplementation(async (key) => ({
    ...(await readHeader(key)),
    family_trip_revision: ++reads === 1 ? 1 : revisionAfter,
  }));
  return { people, header, ids };
}
afterEach(() => vi.unstubAllEnvs());
it('the actual HTTP bundle and store use canonical ownership and retained roster identities', async () => {
  const { people, header } = await setup();
  await load();
  const state = useTripStore.getState();
  expect(state.trip).toMatchObject({
    is_owner: 0,
    owner_username: 'Owner',
    user_id: 0,
    family_owner_person_id: people.owner!.person_id,
  });
  expect(header.mock.calls.length).toBeGreaterThanOrEqual(2);
  const bundle = (await cohortState.client.get(`/trips/${trip}/bundle`)).data;
  expect(bundle.familyTripPeopleSnapshot).toEqual(people);
  expect(bundle.members).toHaveLength(2);
  expect(bundle.members.filter((m: { username: string }) => m.username === 'Same name')).toHaveLength(2);
  expect(bundle.members[1]).toMatchObject({ is_active: false, selectable: false, is_guest: true });
  expect(bundle.trip).toMatchObject({ is_owner: 0, family_calendar: { trip_revision: 1 } });
  expect(state).not.toHaveProperty('familyTripPeopleSnapshot');
  expect(await offlineDb.tripMembers.count()).toBe(0);
});
it('a remote revision change in the final header read refuses publication', async () => {
  await setup(2);
  const before = useTripStore.getState().trip;
  await expect(load()).rejects.toMatchObject({ code: 'planner_bundle_changed' });
  expect(useTripStore.getState().trip).toBe(before);
  expect(await offlineDb.tripMembers.count()).toBe(0);
});
it('missing header revision cannot downgrade to the legacy owner projection', async () => {
  const { header } = await setup();
  const read = header.getMockImplementation()!;
  const before = useTripStore.getState().trip;
  header.mockImplementation(async (key) => {
    const value = await read(key);
    delete value.family_trip_revision;
    return value;
  });
  await expect(load()).rejects.toMatchObject({ code: 'planner_bundle_changed' });
  expect(useTripStore.getState().trip).toBe(before);
});
