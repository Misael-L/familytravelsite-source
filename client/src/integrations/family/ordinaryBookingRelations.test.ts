import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { checkedCompletePlannerView } from './completePlannerContract';
import { projectCompleteReservations } from './completePlannerProjection';
import { FamilyIdentityRegistry } from './identity';
import { retainedOrdinaryBookingLinks } from './ordinaryBookingRelations';
import { reconcilePlannerResources } from './plannerCohortRelations';
import { projectPlannerState } from './plannerProjection';
import { FamilyViews } from './views';
async function fixture(kind: 'retained_complete' | 'retained_stop_complete' = 'retained_complete') {
  const view = wire[kind],
    checked = await checkedCompletePlannerView(view, { ...view.planner.scope, layer: 'published' as const }),
    ids = new FamilyIdentityRegistry(view.scope.family_id),
    state = await projectPlannerState(checked.planner.state, ids),
    bookings = projectCompleteReservations(checked, new FamilyViews(ids)),
    retained = retainedOrdinaryBookingLinks(checked.view, ids);
  return { state, ids, bookings, retained };
}
it.each(['retained_complete', 'retained_stop_complete'] as const)(
  'checked %s survives whole-bundle reconciliation without entering the active pool',
  async (kind) => {
    const f = await fixture(kind),
      before = structuredClone(f.state);
    expect(reconcilePlannerResources({ reservations: f.bookings }, f.state, f.ids, f.retained).reservations).toEqual(
      f.bookings
    );
    expect(f.state).toEqual(before);
    expect(() => reconcilePlannerResources({ reservations: f.bookings }, f.state, f.ids)).toThrow('identity bridge');
  }
);
it.each(['files', 'budgetItems', 'todoItems'])('a retained booking reference never admits a %s row', async (key) => {
  const f = await fixture();
  expect(() => reconcilePlannerResources({ [key]: f.bookings }, f.state, f.ids, f.retained)).toThrow('identity bridge');
});
it('one booking cannot borrow another retained saved-place allowance', async () => {
  const f = await fixture();
  expect(() =>
    reconcilePlannerResources(
      { reservations: [{ ...f.bookings[0], id: f.ids.register('reservation', crypto.randomUUID()) }] },
      f.state,
      f.ids,
      f.retained
    )
  ).toThrow('identity bridge');
});
it('a checked retained allowance does not admit a different missing place', async () => {
  const f = await fixture();
  expect(() =>
    reconcilePlannerResources(
      { reservations: [{ ...f.bookings[0], place_id: f.ids.register('place', crypto.randomUUID()) }] },
      f.state,
      f.ids,
      f.retained
    )
  ).toThrow('identity bridge');
});
it('a retained stop cannot authorize another missing assignment', async () => {
  const f = await fixture('retained_stop_complete');
  expect(() =>
    reconcilePlannerResources(
      { reservations: [{ ...f.bookings[0], assignment_id: f.ids.register('assignment', crypto.randomUUID()) }] },
      f.state,
      f.ids,
      f.retained
    )
  ).toThrow('identity bridge');
});
it('the ordinary allowance does not relax Trip identity checks', async () => {
  const f = await fixture();
  expect(() =>
    reconcilePlannerResources(
      { reservations: [{ ...f.bookings[0], trip_id: f.ids.register('trip', crypto.randomUUID()) }] },
      f.state,
      f.ids,
      f.retained
    )
  ).toThrow('identity bridge');
});
it('earlier complete read generations cannot grant retained ordinary allowances', () => {
  expect(retainedOrdinaryBookingLinks(undefined, new FamilyIdentityRegistry(crypto.randomUUID())).size).toBe(0);
});

it('linked-place array positions cannot become a retained allowance', async () => {
  const f = await fixture();
  expect(() => reconcilePlannerResources({ files: [{ linked_place_ids: [0] }] }, f.state, f.ids, f.retained)).toThrow(
    'identity bridge'
  );
});
