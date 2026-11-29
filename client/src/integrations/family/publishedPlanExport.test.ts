import { beforeEach, expect, it, vi } from 'vitest';
import {
  DAYS_FAMILY_ID,
  DAYS_PERSON_ID,
  DAYS_TRIP_ID,
  decideDaysRequest,
} from '../../../e2e/family/fullFrontend.fixture';
import type { TripStoreState } from '../../store/tripStore';
import { FamilyIdentityRegistry } from './identity';
import { buildFamilyPlanIcs } from './legacy/lib/plan/familyPlanIcs';
import { buildFamilyPlanPdfHtml } from './legacy/lib/plan/familyPlanPdf';
import { loadFamilyPlanExport } from './planExport';
import { projectPlannerState } from './plannerProjection';
import { checkedPlannerView } from './plannerViewContract';
import { projectPublishedPlanExport } from './publishedPlanExport';

const wire = vi.hoisted(() => ({ owner: null as any, snapshot: null as any }));
vi.mock('./plannerBoundaryOwner', () => ({ currentPlannerBoundaryOwner: () => wire.owner }));
vi.mock('../../store/tripStore', () => ({ useTripStore: { getState: () => wire.snapshot } }));
vi.mock('./uiPermissions', () => ({ useFamilyUiPermissions: { getState: () => ({ controller: null }) } }));
const user = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const copy = {
  travelPlan: 'Travel plan',
  saveAsPdf: 'Save as PDF',
  emptyDay: 'Empty',
  dayN: (n: number) => `Day ${n}`,
};
beforeEach(() => {
  wire.owner = null;
  wire.snapshot = null;
});

async function fixture(undated = false) {
  const verdict = decideDaysRequest({
    method: 'POST',
    href: 'http://127.0.0.1:5199/rest/v1/rpc/get_family_trip_planner_view_v1',
    member: 'direct',
  });
  if (verdict.action !== 'fulfill') throw new Error('Fixture unavailable');
  const raw = JSON.parse(verdict.body);
  const scope = {
    user_id: user,
    family_id: DAYS_FAMILY_ID,
    person_id: DAYS_PERSON_ID,
    trip_id: DAYS_TRIP_ID,
    layer: 'published' as const,
  };
  if (undated) {
    raw.state.days[0].civil_day = null;
    raw.state.days[0].title = null;
    for (const visit of raw.state.visits)
      Object.assign(visit, {
        starts_at: null,
        ends_at: null,
        time_zone: null,
        start_local: null,
        end_local: null,
        planning_day: null,
        timing_kind: 'untimed',
      });
    raw.state.notes[0].civil_day = null;
    raw.state.notes.push({
      ...raw.state.notes[0],
      id: '77777777-7777-4777-8777-777777777778',
      body: 'Second <note>',
      sort_order: 1,
    });
  }
  const view = checkedPlannerView(raw, scope);
  const ids = new FamilyIdentityRegistry(user);
  const projected = await projectPlannerState(view.state, ids);
  const snapshot = {
    trip: { id: ids.register('trip', DAYS_TRIP_ID), title: 'Family plan' },
    days: projected.native.days,
  } as Pick<TripStoreState, 'trip' | 'days'>;
  return { ids, snapshot, view };
}

it('exports the current canonical visit UUIDs and notes without querying the old controller', async () => {
  const { ids, snapshot } = await fixture();
  const input = projectPublishedPlanExport(snapshot, DAYS_TRIP_ID, ids);
  expect(input.days).toHaveLength(1);
  expect(input.itemsByDayId.get(input.days[0].id)?.map((item) => item.activity)).toEqual([
    'Zócalo walk',
    'Museum hour',
  ]);
  expect(input.notesByDayId?.get(input.days[0].id)?.[0].body).toBe('Land before lunch');
  const ics = buildFamilyPlanIcs(input);
  expect(ics).toContain('UID:55555555-5555-4555-8555-555555555555@familytravel');
  expect(ics).toContain('DTSTART:20261201T180000Z');
  expect(buildFamilyPlanPdfHtml(input, copy, 'en')).toContain('City museum');
});

it('an undated published plan prints numbered days and all day-bound notes without inventing calendar dates', async () => {
  const { ids, snapshot } = await fixture(true);
  const input = projectPublishedPlanExport(snapshot, DAYS_TRIP_ID, ids);
  const pdf = buildFamilyPlanPdfHtml(input, copy, 'en');
  expect(pdf).toContain('Day 1');
  expect(pdf).toContain('Land before lunch');
  expect(pdf).toContain('Second &lt;note&gt;');
  expect(pdf).not.toContain('Invalid Date');
  expect(pdf).not.toContain('1970');
  expect(() => buildFamilyPlanIcs(input)).toThrow('Choose dates before exporting a calendar.');
});

it('rejects a foreign Trip or substituted day identity', async () => {
  const { ids, snapshot, view } = await fixture();
  expect(() => projectPublishedPlanExport(snapshot, '11111111-1111-4111-8111-111111111112', ids)).toThrow();
  Object.assign(snapshot.days[0], { family_day: { ...view.state.days[0], trip_id: DAYS_FAMILY_ID } });
  expect(() => projectPublishedPlanExport(snapshot, DAYS_TRIP_ID, ids)).toThrow();
});

it('the modern publication takes precedence and a draft, paused, or stale publication never falls back', async () => {
  const { ids, snapshot } = await fixture();
  wire.snapshot = snapshot;
  const publication = { trip: DAYS_TRIP_ID, ids, layer: 'published', current: () => true };
  wire.owner = { get: () => publication };
  expect(loadFamilyPlanExport(DAYS_TRIP_ID).tripTitle).toBe('Family plan');
  publication.layer = 'myDraft';
  expect(() => loadFamilyPlanExport(DAYS_TRIP_ID)).toThrow();
  publication.layer = 'published';
  publication.current = () => false;
  expect(() => loadFamilyPlanExport(DAYS_TRIP_ID)).toThrow();
  wire.owner = { get: () => null };
  expect(() => loadFamilyPlanExport(DAYS_TRIP_ID)).toThrow();
});

it('rejects an owner retirement during capture', async () => {
  const { ids, snapshot } = await fixture();
  wire.snapshot = snapshot;
  let checks = 0;
  const publication = {
    trip: DAYS_TRIP_ID,
    ids,
    layer: 'published',
    current: () => {
      if (++checks > 1) wire.owner = null;
      return true;
    },
  };
  wire.owner = { get: () => publication };
  expect(() => loadFamilyPlanExport(DAYS_TRIP_ID)).toThrow();
});
