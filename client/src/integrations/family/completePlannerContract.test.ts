import { expect, it } from 'vitest';
import observed from '../../../tests/helpers/fixtures/completePlanner.json';
import { checkedCompletePlannerView, completePlannerView, type CompletePlannerView } from './completePlannerContract';
import { projectCompleteLodgings, projectCompleteReservations } from './completePlannerProjection';
import { FamilyIdentityRegistry } from './identity';
import { FamilyViews } from './views';

// Captured from the owned schema210 SQL/API rehearsal. Synthetic UUIDs and
// audit timestamps are deterministic; no credentials or account data are retained.
const fixture = () => completePlannerView.parse(structuredClone(observed));
const check = (v: CompletePlannerView) => checkedCompletePlannerView(v, v.planner.scope);
it('accepts the real complete SQL grammar without dropping transport-only booking markers', async () => {
  const view = fixture();
  const result = await check(view);
  expect(result.view).toEqual(view);
  expect(result.transport.packet.bookings).toEqual(view.transport.booking_view.bookings);
});
const alterations: [string, (v: CompletePlannerView) => void][] = [
  ['outer revision', (v) => v.revision++],
  ['lodging revision', (v) => v.lodgings.revision++],
  ['transport revision', (v) => v.transport.booking_view.trip_revision++],
  [
    'lodging session',
    (v) => {
      v.lodgings.scope.session_id = v.scope.person_id;
    },
  ],
  [
    'outer actor',
    (v) => {
      v.scope.person_id = v.scope.user_id;
    },
  ],
  [
    'booking actor',
    (v) => {
      v.transport.booking_view.person_id = v.scope.user_id;
    },
  ],
  [
    'inactive stay',
    (v) => {
      v.lodgings.stays[0].calendar.active = false;
    },
  ],
  ['stay revision', (v) => v.lodgings.stays[0].calendar.trip_revision++],
  [
    'stay trip',
    (v) => {
      v.lodgings.stays[0].calendar.trip_id = v.scope.person_id;
    },
  ],
  [
    'location observation',
    (v) => {
      v.lodgings.stays[0].location.name += ' changed';
    },
  ],
  [
    'numbered day observation',
    (v) => {
      const d = v.lodgings.stays[0].calendar.dates;
      if (d.kind !== 'trip_days') throw new Error('Numbered fixture required');
      d.arrival.day_index++;
    },
  ],
  [
    'booking metadata',
    (v) => {
      const b = v.lodgings.stays[0].booking;
      if (!b) throw new Error('Linked fixture required');
      b.record.notes = 'Changed independently';
    },
  ],
  [
    'arrival observation',
    (v) => {
      const a = v.lodgings.stays[0].arrival;
      if (!a) throw new Error('Owned arrival fixture required');
      a.revision++;
    },
  ],
  [
    'missing active backlink',
    (v) => {
      v.stay_links = [];
    },
  ],
  [
    'wrong backlink',
    (v) => {
      v.stay_links[0].stay_id = v.lodgings.stays[1].calendar.stay_id;
    },
  ],
  [
    'retained active backlink',
    (v) => {
      v.stay_links[0].state = 'retained';
    },
  ],
  [
    'duplicate backlinks',
    (v) => {
      v.stay_links.push(structuredClone(v.stay_links[0]));
    },
  ],
  [
    'duplicate stays',
    (v) => {
      v.lodgings.stays.push(structuredClone(v.lodgings.stays[0]));
    },
  ],
];
it.each(alterations)('rejects inconsistent %s before projection', async (_name, alter) => {
  const view = fixture();
  alter(view);
  await expect(check(view)).rejects.toThrow();
});
it('projects numbered lodging clocks and independent hotel dates without manufacturing an off-calendar day', async () => {
  const checked = await check(fixture());
  const ids = new FamilyIdentityRegistry(checked.view.scope.family_id);
  const result = projectCompleteLodgings(checked, ids);
  expect(result.accommodations).toHaveLength(1);
  const stay = result.accommodations[0],
    source = checked.view.lodgings.stays[0];
  expect(stay.family_lodging).toEqual(source);
  expect(stay.check_in).toBe('22:00:01');
  expect(stay.check_in_end).toBe('02:00:59');
  expect(stay.family_lodging.fields.check_in_window_end_day_offset).toBe(1);
  expect(stay.family_lodging.fields.time_zone).toBe('America/Mexico_City');
  expect(stay.family_lodging.booking?.dates.start_date).toBe('2027-05-01');
  expect(result.familyLodgings).toEqual(checked.view.lodgings);
  expect(result.unplacedStayIds).toEqual([checked.view.lodgings.stays[1].calendar.stay_id]);
  expect(result.accommodations.every((a) => a.start_day_id > 0 && a.end_day_id > 0)).toBe(true);
  stay.family_lodging.fields.notes = 'Local consumer edit';
  expect(checked.view.lodgings.stays[0].fields.notes).toEqual(source.fields.notes);
  expect(checked.view.lodgings.stays[0].fields.notes).not.toBe('Local consumer edit');
});
it('refuses using the complete grammar as an older packet or draft planner', async () => {
  await expect(
    checkedCompletePlannerView(
      { ...fixture(), format: 'family.offline-trip.v4' },
      observed.planner.scope as CompletePlannerView['planner']['scope']
    )
  ).rejects.toThrow();
  await expect(
    checkedCompletePlannerView(fixture(), { ...fixture().planner.scope, layer: 'myDraft' })
  ).rejects.toThrow();
});
it('attaches a hotel card to its placed active lodging and preserves independent dates', async () => {
  const checked = await check(fixture()),
    ids = new FamilyIdentityRegistry(checked.view.scope.user_id);
  const lodging = projectCompleteLodgings(checked, ids).accommodations[0];
  const hotel = projectCompleteReservations(checked, new FamilyViews(ids)).find((r) => r.type === 'hotel');
  expect(hotel?.accommodation_id).toBe(lodging.id);
  expect(hotel?.family_booking_calendar.start_date).toBe('2027-05-01');
  expect(hotel?.family_stay_link).toEqual(checked.view.stay_links[0]);
});
