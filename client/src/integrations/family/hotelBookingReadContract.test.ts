import { expect, it } from 'vitest';
import observed from '../../../tests/helpers/fixtures/completeHotelBooking.json';
import { reservationFieldsFrom } from '../../components/Planner/reservationFormModel';
import {
  checkedCompletePlannerView,
  completeHotelBookingPlannerView,
  completeTimedBookingPlannerView,
} from './completePlannerContract';
import { projectCompleteLodgings, projectCompleteReservations } from './completePlannerProjection';
import { classifiedHotelBookingAddress } from './hotelBookingPresentation';
import { FamilyIdentityRegistry } from './identity';
import { retainedOrdinaryBookingLinks } from './ordinaryBookingRelations';
import { reconcilePlannerResources } from './plannerCohortRelations';
import { projectPlannerState } from './plannerProjection';
import { FamilyViews } from './views';

const fixture = (kind = 'manual_stay') =>
  completeHotelBookingPlannerView.parse(structuredClone(observed[kind as keyof typeof observed]));
type View = ReturnType<typeof fixture>;
const required = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('Complete synthetic fact required');
  return value;
};
const check = (v: View) => checkedCompletePlannerView(v, v.planner.scope);
const hotel = (v: View) => {
  const row = v.transport.booking_view.bookings.find((r) => r.record.type === 'hotel');
  if (!row) throw new Error('Synthetic hotel required');
  return row;
};
const venue = (v: View) => {
  const row = v.booking_venues.find((e) => e.reservation_id === hotel(v).record.id);
  if (!row) throw new Error('Complete synthetic venue required');
  return row;
};
const projection = async (v: View) => {
  const checked = await check(v),
    ids = new FamilyIdentityRegistry(v.scope.family_id),
    views = new FamilyViews(ids);
  const rows = projectCompleteReservations(checked, views),
    row = rows.find((r) => r.id === ids.register('reservation', hotel(v).record.id));
  if (!row) throw new Error('Projected hotel required');
  return { checked, ids, rows, row, stays: projectCompleteLodgings(checked, ids) };
};
it.each(Object.keys(observed))('accepts complete actual API %s without losing any field', async (kind) => {
  const v = fixture(kind);
  expect((await check(v)).view).toEqual(v);
  expect(completeTimedBookingPlannerView.safeParse(v).success).toBe(false);
});
const corruptions: [string, (v: View) => void][] = [
  [
    'missing venue',
    (v) => {
      v.booking_venues = v.booking_venues.filter((e) => e.reservation_id !== hotel(v).record.id);
    },
  ],
  [
    'duplicate venue',
    (v) => {
      v.booking_venues.push(structuredClone(venue(v)));
    },
  ],
  [
    'foreign venue booking',
    (v) => {
      venue(v).reservation_id = v.scope.person_id;
    },
  ],
  [
    'missing saved location',
    (v) => {
      required(venue(v).venue).location_id = v.scope.person_id;
    },
  ],
  [
    'foreign catalog identity',
    (v) => {
      hotel(v).record.hotel_id = v.scope.person_id;
    },
  ],
  [
    'non-lodging source',
    (v) => {
      const l = required(v.booking_references.locations.find((r) => r.id === required(venue(v).venue).location_id));
      l.source = { kind: 'food', id: v.scope.person_id };
    },
  ],
  [
    'different final stay location',
    (v) => {
      const other = required(v.booking_references.locations.find((r) => r.id !== required(venue(v).venue).location_id));
      required(venue(v).venue).location_id = other.id;
    },
  ],
  [
    'split Trip revision',
    (v) => {
      v.revision++;
    },
  ],
  [
    'different actor',
    (v) => {
      v.scope.person_id = v.scope.user_id;
    },
  ],
  [
    'missing timing',
    (v) => {
      v.booking_timings = [];
    },
  ],
  [
    'duplicate timing',
    (v) => {
      v.booking_timings.push(structuredClone(v.booking_timings[0]));
    },
  ],
  [
    'missing allocation',
    (v) => {
      v.booking_allocations = [];
    },
  ],
  [
    'foreign reference Trip',
    (v) => {
      v.booking_references.locations[0].trip_id = v.scope.family_id;
    },
  ],
];
it.each(corruptions)('refuses %s before native publication', async (_name, change) => {
  const v = fixture();
  change(v);
  await expect(check(v)).rejects.toThrow();
});
it('does not accept unclassified ordinary venues through hotel null semantics', async () => {
  const v = fixture('mixed'),
    row = required(v.transport.booking_view.bookings.find((r) => r.record.type !== 'hotel'));
  required(v.booking_venues.find((e) => e.reservation_id === row.record.id)).venue = null;
  await expect(check(v)).rejects.toThrow();
});
it('keeps legacy-unclassified, classified clear and independent hotel text distinct', async () => {
  const legacy = await projection(fixture('baseline')),
    cleared = await projection(fixture('empty')),
    addressed = await projection(fixture('address_only'));
  expect(legacy.row.family_hotel_booking.venue).toBeNull();
  expect(classifiedHotelBookingAddress(legacy.row)).toBeUndefined();
  expect(cleared.row.family_hotel_booking.venue).toEqual({ location_id: null, address_text: null });
  expect(cleared.row.location).toBeNull();
  expect(classifiedHotelBookingAddress(cleared.row)).toBe('');
  expect(classifiedHotelBookingAddress(addressed.row)).toBe(
    required(addressed.row.family_hotel_booking.venue).address_text
  );
  expect(addressed.row.family_hotel_booking.linked_stay).toBeNull();
});
it('projects independent booking text without borrowing the saved-place address', async () => {
  const { row, checked } = await projection(fixture()),
    info = row.family_hotel_booking;
  expect(required(info.venue).address_text).not.toBe(required(info.location).address);
  expect(row.location).toBe(required(info.venue).address_text);
  expect(info.trip_revision).toBe(checked.view.revision);
  expect(info.linked_stay?.active).toBe(true);
});
it('shared desktop/phone seeding honors a classified clear over any saved-place fallback', async () => {
  const { row } = await projection(fixture('empty'));
  const reservation = { ...row, accommodation_id: 991 };
  const accommodations = [
    { id: 991, place_id: 992, check_in: '15:00', check_out: '11:00', start_day_id: 1, end_day_id: 3 },
  ];
  const places = [{ id: 992, address: 'Do not borrow this shared address' }];
  for (const windowEnd of [true, false] as const)
    expect(
      (windowEnd
        ? reservationFieldsFrom(reservation, accommodations as never, places, true)
        : reservationFieldsFrom(reservation, accommodations as never, places, false)
      ).hotel_address
    ).toBe('');
});
it('does not overwrite historical unclassified address presentation', () => {
  const res = { id: 1, type: 'hotel', location: 'Historical presentation' };
  expect(classifiedHotelBookingAddress(res as never)).toBeUndefined();
  expect(reservationFieldsFrom(res as never, [], [], true).hotel_address).toBe('Historical presentation');
});
it('retains off-calendar and inactive stay identities without fabricating native days', async () => {
  const off = await projection(fixture('off_calendar'));
  expect(off.row.accommodation_id).toBeNull();
  expect(off.row.family_hotel_booking.linked_stay?.active).toBe(true);
  expect(off.stays.unplacedStayIds).toContain(off.row.family_hotel_booking.linked_stay?.stay_id);
  const retained = await projection(fixture('retained'));
  expect(retained.row.accommodation_id).toBeNull();
  expect(retained.row.family_hotel_booking.linked_stay?.active).toBe(false);
  expect(retained.stays.accommodations).toHaveLength(0);
});
it('deep-clones the classified snapshot independently of the complete packet', async () => {
  const v = fixture(),
    { row } = await projection(v),
    before = structuredClone(v);
  required(row.family_hotel_booking.venue).address_text = 'Local presentation edit';
  required(row.family_hotel_booking.location).address = 'Local place edit';
  expect(v).toEqual(before);
});
it('retained hotel places survive only the exact booking reconciliation', async () => {
  const v = fixture('retained_location'),
    f = await projection(v),
    state = await projectPlannerState(f.checked.planner.state, f.ids),
    allowances = retainedOrdinaryBookingLinks(f.checked.view, f.ids);
  expect(f.row.family_hotel_booking.location?.deleted_at).not.toBeNull();
  expect(state.locations.some((l) => l.id === f.row.family_hotel_booking.venue?.location_id)).toBe(false);
  expect(reconcilePlannerResources({ reservations: f.rows }, state, f.ids, allowances).reservations).toEqual(f.rows);
  expect(() => reconcilePlannerResources({ reservations: f.rows }, state, f.ids)).toThrow('identity bridge');
  for (const key of ['files', 'budgetItems', 'todoItems'])
    expect(() => reconcilePlannerResources({ [key]: [f.row] }, state, f.ids, allowances)).toThrow('identity bridge');
  expect(() =>
    reconcilePlannerResources(
      { reservations: [{ ...f.row, id: f.ids.register('reservation', crypto.randomUUID()) }] },
      state,
      f.ids,
      allowances
    )
  ).toThrow('identity bridge');
  expect(() =>
    reconcilePlannerResources(
      { reservations: [{ ...f.row, place_id: f.ids.register('place', crypto.randomUUID()) }] },
      state,
      f.ids,
      allowances
    )
  ).toThrow('identity bridge');
});
it('older generations cannot admit a retained hotel allowance', async () => {
  const v = fixture('retained_location'),
    f = await projection(v);
  const old = {
    ...v,
    format: 'family.complete-planner-view.v4',
    booking_venues: v.booking_venues.map((e) => ({ ...e, venue: { location_id: null, address_text: null } })),
  } as never;
  expect(retainedOrdinaryBookingLinks(old, f.ids).has(f.row.id)).toBe(false);
});
