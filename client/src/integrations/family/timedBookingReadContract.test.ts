import { expect, it } from 'vitest';
import observed from '../../../tests/helpers/fixtures/completeTimedBooking.json';
import old from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import {
  checkedCompletePlannerView,
  completeOrdinaryBookingPlannerView,
  completeTimedBookingPlannerView,
} from './completePlannerContract';
import { projectCompleteReservations } from './completePlannerProjection';
import { FamilyIdentityRegistry } from './identity';
import { retainedOrdinaryBookingLinks } from './ordinaryBookingRelations';
import { reconcilePlannerResources } from './plannerCohortRelations';
import { projectPlannerState } from './plannerProjection';
import { bookingInstantMicros } from './timedBookingReadContract';
import { FamilyViews } from './views';

const fixture = (kind: keyof typeof observed = 'confirmed') =>
  completeTimedBookingPlannerView.parse(structuredClone(observed[kind]));
type View = ReturnType<typeof fixture>;
const check = (v: View) => checkedCompletePlannerView(v, v.planner.scope);
const timing = (v: View) => {
  const t = v.booking_timings.find((e) => e.timing)?.timing;
  if (!t) throw new Error('Classified owned timing required');
  return t;
};
it.each(Object.keys(observed) as (keyof typeof observed)[])(
  'accepts the owned %s complete read without dropping any field',
  async (kind) => {
    const v = fixture(kind);
    expect((await check(v)).view).toEqual(v);
    expect(completeOrdinaryBookingPlannerView.safeParse(v).success).toBe(false);
  }
);
const alterations: [string, (v: View) => void][] = [
  [
    'missing entry',
    (v) => {
      v.booking_timings = [];
    },
  ],
  [
    'duplicate entry',
    (v) => {
      v.booking_timings.push(structuredClone(v.booking_timings[0]));
    },
  ],
  [
    'different booking',
    (v) => {
      v.booking_timings[0].reservation_id = v.scope.person_id;
    },
  ],
  [
    'different timing booking',
    (v) => {
      timing(v).reservation_id = v.scope.person_id;
    },
  ],
  [
    'different timing Trip',
    (v) => {
      timing(v).trip_id = v.scope.family_id;
    },
  ],
  [
    'derived instant',
    (v) => {
      timing(v).derived.start_utc_microseconds = '1';
    },
  ],
  [
    'header microsecond',
    (v) => {
      v.transport.booking_view.bookings[0].record.starts_at = '2027-04-01T09:00:00.123455Z';
    },
  ],
  [
    'header lost instant',
    (v) => {
      v.transport.booking_view.bookings[0].record.starts_at = null;
    },
  ],
  [
    'header unresolved kind',
    (v) => {
      v.transport.booking_view.bookings[0].record.timing_kind = 'untimed';
    },
  ],
  [
    'header zone',
    (v) => {
      v.transport.booking_view.bookings[0].record.time_zone = 'Europe/London';
    },
  ],
  [
    'independent calendar conflict',
    (v) => {
      v.transport.booking_view.bookings[0].dates.start_date = '2027-03-31';
    },
  ],
  [
    'hotel companion',
    (v) => {
      v.transport.booking_view.bookings[0].record.hotel_id = v.scope.person_id;
    },
  ],
  [
    'legacy place companion',
    (v) => {
      v.transport.booking_view.bookings[0].record.place_id = v.scope.person_id;
    },
  ],
  [
    'transport type',
    (v) => {
      v.transport.booking_view.bookings[0].record.type = 'flight';
    },
  ],
  [
    'unexplained retained original',
    (v) => {
      v.booking_timings[0].timing = null;
      v.booking_timings[0].legacy_original_retained = true;
    },
  ],
  [
    'unbound venue',
    (v) => {
      v.booking_venues = [];
    },
  ],
  [
    'unbound allocation',
    (v) => {
      v.booking_allocations = [];
    },
  ],
  [
    'split revision',
    (v) => {
      v.revision++;
    },
  ],
];
it.each(alterations)('refuses %s before publishing a native booking', async (_name, alter) => {
  const v = fixture();
  alter(v);
  await expect(check(v)).rejects.toThrow();
});
it.each(['undated', 'assigned_unconfirmed'] as const)('refuses a stale or foreign numbered day in %s', async (kind) => {
  for (const change of ['id', 'date'] as const) {
    const v = fixture(kind),
      t = timing(v),
      basis = t.intent.start.date;
    if (basis.kind !== 'day') throw new Error('Owned day fixture required');
    if (change === 'id') basis.day_id = v.scope.person_id;
    else basis.observed_civil_day = '2027-05-01';
    await expect(check(v)).rejects.toThrow();
  }
});
it('preserves independent calendar facts beside an unconfirmed numbered-day clock', async () => {
  const v = fixture('independent_calendar'),
    checked = await check(v);
  expect(timing(v).derived.start_date).toBe('2027-04-01');
  expect(checked.transport.packet.bookings[0].dates.start_date).toBe('2027-03-31');
});
it('copies exact timing, provenance flag and Trip revision into the booking projection', async () => {
  const v = fixture(),
    checked = await check(v),
    ids = new FamilyIdentityRegistry(v.scope.family_id);
  const projected = projectCompleteReservations(checked, new FamilyViews(ids))[0];
  expect(projected.family_booking_timing).toEqual({ ...v.booking_timings[0], trip_revision: v.revision });
  projected.family_booking_timing.timing.intent.start.local_time = '15:00';
  expect(timing(v).intent.start.local_time).toBe('09:00:00.123456');
  expect(timing(completeTimedBookingPlannerView.parse(checked.view)).intent.start.local_time).toBe('09:00:00.123456');
});
it('preserves opaque nonfinite legacy values without guessing typed timing', async () => {
  const checked = await check(fixture('nonfinite'));
  const row = checked.transport.packet.bookings.find((r) => r.record.starts_at === '-infinity');
  expect(row?.record.ends_at).toBe('infinity');
  expect(checked.view.format).toBe('family.complete-planner-view.v4');
});
it.each(['retained_complete', 'retained_stop_complete'] as const)(
  'keeps the exact %s allowance in the timing generation only',
  async (kind) => {
    const base = structuredClone(old[kind]);
    const v = completeTimedBookingPlannerView.parse({
      ...base,
      format: 'family.complete-planner-view.v4',
      booking_timings: base.transport.booking_view.bookings.map((r) => ({
        reservation_id: r.record.id,
        timing: null,
        legacy_original_retained: false,
      })),
    });
    const checked = await check(v),
      ids = new FamilyIdentityRegistry(v.scope.family_id),
      state = await projectPlannerState(checked.planner.state, ids),
      bookings = projectCompleteReservations(checked, new FamilyViews(ids)),
      allowances = retainedOrdinaryBookingLinks(checked.view, ids);
    expect(reconcilePlannerResources({ reservations: bookings }, state, ids, allowances).reservations).toEqual(
      bookings
    );
    expect(() => reconcilePlannerResources({ reservations: bookings }, state, ids)).toThrow();
    expect(() => reconcilePlannerResources({ files: bookings }, state, ids, allowances)).toThrow();
  }
);
it('older planner packets retain their grammar and do not acquire inferred timing metadata', async () => {
  const v = structuredClone(old.complete),
    checked = await checkedCompletePlannerView(v, { ...v.planner.scope, layer: 'published' });
  expect(
    projectCompleteReservations(checked, new FamilyViews(new FamilyIdentityRegistry(v.scope.family_id)))[0]
  ).not.toHaveProperty('family_booking_timing');
});
it.each([
  ['2027-04-01T09:00:00.123456Z', '2027-04-01T14:30:45.123456+05:30:45'],
  ['2027-04-01T09:00:00.123456Z', '2027-04-01T04:00:00.123456-05'],
  ['0001-01-01T00:00:00.000001Z', '0001-01-01 00:00:00.000001+00:00'],
  ['9999-12-31T23:59:59.999999Z', '9999-12-31T23:59:59.999999+00'],
])('compares exact microseconds across PostgreSQL offset renderings %s / %s', (a, b) => {
  expect(bookingInstantMicros(a)).not.toBeNull();
  expect(bookingInstantMicros(b)).toBe(bookingInstantMicros(a));
});
it.each([
  'infinity',
  '-infinity',
  '2027-02-29T09:00:00Z',
  '2027-04-01T24:00:00Z',
  '2027-04-01T09:00:00.1234567Z',
  '2027-04-01T09:00:00',
  '2027-04-01T09:00:00+24:00',
  '2027-04-01T09:00:00+05:60',
  '2027-04-01T09:00:00+05:00:60',
])('does not normalize invalid or opaque timestamp %s', (value) => {
  expect(bookingInstantMicros(value)).toBeNull();
});
