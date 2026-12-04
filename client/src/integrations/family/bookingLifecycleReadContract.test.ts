import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/bookingConversionTransfer.json';
import { checkedLifecyclePlannerView, completeLifecyclePlannerView } from './bookingLifecycleReadContract';
import { completeConversionBookingPlannerView, completeHotelBookingPlannerView } from './completePlannerContract';

const fixture = () => {
  const complete = completeConversionBookingPlannerView.parse(structuredClone(wire.converted));
  return completeLifecyclePlannerView.parse({
    format: 'family.complete-planner-view.v7',
    scope: complete.scope,
    revision: complete.revision,
    complete,
    lifecycle: complete.transport.booking_view.bookings
      .map((r) => ({
        format: 'family.booking-lifecycle-state.v1',
        trip_id: complete.scope.trip_id,
        reservation_id: r.record.id,
        revision: 0,
        trashed_at: null,
        trashed_by_person_id: null,
      }))
      .sort((a, b) => (a.reservation_id < b.reservation_id ? -1 : 1)),
    native_controls: false,
  });
};
type View = ReturnType<typeof fixture>;
const trash = (v: View) => {
  const state = v.lifecycle[0];
  state.revision = 1;
  state.trashed_at = '2026-12-03T18:07:25+00:00';
  state.trashed_by_person_id = v.scope.person_id;
};
const check = (v: View) => checkedLifecyclePlannerView(v, v.complete.planner.scope);

it('checks the whole v6 packet and partitions IDs without losing retained facts or provenance', async () => {
  const v = fixture();
  trash(v);
  const checked = await check(v);
  expect(checked.complete.view).toEqual(v.complete);
  expect(checked.complete.transport.packet.bookings).toHaveLength(2);
  expect(checked.trashedReservationIds).toEqual([v.lifecycle[0].reservation_id]);
  expect(checked.activeReservationIds).toEqual([v.lifecycle[1].reservation_id]);
  expect(v.native_controls).toBe(false);
});
it('supports generation zero, restored generations and repeated pure reads', async () => {
  const v = fixture();
  v.lifecycle[0].revision = 2;
  expect(await check(v)).toEqual(await check(v));
  expect((await check(v)).trashedReservationIds).toEqual([]);
  expect((await check(v)).activeReservationIds).toHaveLength(2);
});
it('never treats the lifecycle wrapper as an old complete planner packet', () => {
  expect(completeConversionBookingPlannerView.safeParse(fixture()).success).toBe(false);
  expect(completeHotelBookingPlannerView.safeParse(fixture()).success).toBe(false);
});

it.each<[string, (v: View) => void]>([
  ['missing state', (v) => v.lifecycle.pop()],
  ['duplicate state', (v) => (v.lifecycle[1] = structuredClone(v.lifecycle[0]))],
  ['unordered state', (v) => v.lifecycle.reverse()],
  ['foreign booking', (v) => (v.lifecycle[0].reservation_id = v.scope.person_id)],
  ['foreign Trip', (v) => (v.lifecycle[0].trip_id = v.scope.family_id)],
  ['uppercase UUID', (v) => (v.lifecycle[0].reservation_id = v.lifecycle[0].reservation_id.toUpperCase())],
  ['outer revision', (v) => v.revision++],
  ['outer actor', (v) => (v.scope.person_id = v.scope.user_id)],
  ['outer session', (v) => (v.scope.session_id = v.scope.user_id)],
  ['negative generation', (v) => (v.lifecycle[0].revision = -1)],
  ['unsafe generation', (v) => (v.lifecycle[0].revision = Number.MAX_SAFE_INTEGER + 1)],
  [
    'zero generation Trash',
    (v) => {
      trash(v);
      v.lifecycle[0].revision = 0;
    },
  ],
  [
    'missing Trash actor',
    (v) => {
      trash(v);
      v.lifecycle[0].trashed_by_person_id = null;
    },
  ],
  ['orphan actor', (v) => (v.lifecycle[0].trashed_by_person_id = v.scope.person_id)],
  [
    'nonfinite date',
    (v) => {
      trash(v);
      v.lifecycle[0].trashed_at = 'infinity';
    },
  ],
  ['unknown state field', (v) => Object.assign(v.lifecycle[0], { silently_cascade: true })],
  ['unqualified native admission', (v) => Object.assign(v, { native_controls: true })],
  ['unknown wrapper field', (v) => Object.assign(v, { silently_rebase: true })],
  ['nested v6 provenance mismatch', (v) => v.complete.booking_conversion_provenance_count++],
  ['nested scope mismatch', (v) => (v.complete.lodgings.scope.session_id = v.scope.user_id)],
  ['older nested grammar', (v) => Object.assign(v.complete, { format: 'family.complete-planner-view.v5' })],
])('refuses %s instead of publishing a partially checked view', async (_label, alter) => {
  const v = fixture();
  alter(v);
  await expect(check(v)).rejects.toThrow();
});

it('requires the distinct v8 grammar for native admission and keeps the full lifecycle validation', async () => {
  const old = fixture();
  trash(old);
  const native = { ...old, format: 'family.complete-planner-view.v8', native_controls: true };
  await expect(checkedLifecyclePlannerView(native, old.complete.planner.scope)).rejects.toThrow();
  await expect(checkedLifecyclePlannerView(old, old.complete.planner.scope, true)).rejects.toThrow();
  const result = await checkedLifecyclePlannerView(native, old.complete.planner.scope, true);
  expect(result.trashedReservationIds).toEqual([old.lifecycle[0].reservation_id]);
  expect(result.complete.view).toEqual(old.complete);
  native.lifecycle = native.lifecycle.slice(1);
  await expect(checkedLifecyclePlannerView(native, old.complete.planner.scope, true)).rejects.toThrow();
});
it.each([false, 'true', 1, null])(
  'native v8 cannot relax its exact admission declaration: %s',
  async (native_controls) => {
    const old = fixture();
    await expect(
      checkedLifecyclePlannerView(
        { ...old, format: 'family.complete-planner-view.v8', native_controls },
        old.complete.planner.scope,
        true
      )
    ).rejects.toThrow();
  }
);
