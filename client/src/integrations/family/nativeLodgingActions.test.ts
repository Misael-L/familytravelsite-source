import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import observed from '../../../tests/helpers/fixtures/completePlanner.json';
import { checkedCompletePlannerView, completePlannerView } from './completePlannerContract';
import { projectCompleteLodgings } from './completePlannerProjection';
import { FamilyIdentityRegistry } from './identity';
import { openFamilyLodging } from './nativeLodgingActions';
import { stayWorkspaceNavigation } from './stayWorkspaceNavigation';
import type { StayWorkspacePort } from './stayWorkspacePort';
const state = vi.hoisted(() => ({
  owner: null as unknown,
  reads: null as unknown,
  trip: 0,
  days: [] as { id: number }[],
  ended: false,
}));
vi.mock('./plannerBoundaryOwner', () => ({ currentPlannerBoundaryOwner: () => state.owner }));
vi.mock('../../repo/plannerReadPort', () => ({ currentPlannerReadPort: () => state.reads }));
vi.mock('../../store/tripStore', () => ({
  useTripStore: { getState: () => ({ trip: { id: state.trip }, days: state.days }) },
}));
vi.mock('../../sync/readSession', () => ({
  captureReadSession: () => ({
    assertCurrent: () => {
      if (state.ended) throw new Error('Ended');
    },
  }),
}));
async function fixture() {
  const v = completePlannerView.parse(structuredClone(observed)),
    checked = await checkedCompletePlannerView(v, v.planner.scope);
  const ids = new FamilyIdentityRegistry(v.scope.user_id),
    paired = projectCompleteLodgings(checked, ids);
  const port = {} as StayWorkspacePort;
  const publication = { ids, trip: v.scope.trip_id, layer: 'published', current: () => true };
  state.owner = { stayWorkspace: port, get: () => publication };
  state.reads = { currentStays: () => paired };
  state.trip = ids.register('trip', v.scope.trip_id);
  state.days = checked.planner.state.days.map((d) => ({ id: ids.register('day', d.id) }));
  return { port, paired, publication };
}
beforeEach(() => {
  state.owner = null;
  state.reads = null;
  state.ended = false;
});
afterEach(() => vi.clearAllMocks());
it('leaves a non-candidate native entrypoint to its existing handler', () =>
  expect(openFamilyLodging(1, 'create')).toBe(false));
it.each(['save', 'trash'] as const)('routes native %s into the exact full lodging observation', async (action) => {
  const f = await fixture(),
    stay = f.paired.accommodations[0];
  expect(openFamilyLodging(state.trip, action, stay)).toBe(true);
  expect(stayWorkspaceNavigation(f.port).get()).toMatchObject({ action, row: stay.family_lodging });
});
it('opens creation on the selected canonical day', async () => {
  const f = await fixture();
  openFamilyLodging(state.trip, 'create', undefined, state.days[1].id);
  expect(stayWorkspaceNavigation(f.port).get()).toMatchObject({
    action: 'create',
    dayId: f.publication.ids.uuid('day', state.days[1].id),
  });
});
it('refuses stale clocks or missing native targets without legacy fallback', async () => {
  const f = await fixture(),
    stale = structuredClone(f.paired.accommodations[0]);
  stale.family_lodging.fields.check_in_time = '01:00:00';
  expect(() => openFamilyLodging(state.trip, 'save', stale)).toThrow('changed');
  expect(() => openFamilyLodging(state.trip, 'save', -1)).toThrow('changed');
  expect(() => openFamilyLodging(state.trip, 'create', undefined, -1)).toThrow('changed');
  expect(stayWorkspaceNavigation(f.port).get()).toBeNull();
});
it.each(['ended', 'trip', 'reads', 'publication'] as const)('rejects a changed %s opening', async (change) => {
  const f = await fixture();
  if (change === 'ended') state.ended = true;
  if (change === 'trip') state.trip++;
  if (change === 'reads') state.reads = null;
  if (change === 'publication') f.publication.layer = 'myDraft';
  expect(() => openFamilyLodging(state.trip, 'create')).toThrow();
  expect(stayWorkspaceNavigation(f.port).get()).toBeNull();
});
