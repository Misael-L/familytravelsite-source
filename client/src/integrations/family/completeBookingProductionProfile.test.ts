import { afterEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { completeBookingProfileEnabled } from './completeBookingProfile';
import { completeBookingCandidateProfileEnabled } from './completeBookingCandidateProfile';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as writer from './coreHttpsWriterProfile';
import { primaryCoreMode } from './corePrimaryProfile';
import { installFamilyPlanner } from './plannerBootstrap';
import type { FamilyFrontendRepository } from './repository';
const cohort = vi.hoisted(() => ({
  install: vi.fn(),
  dispose: vi.fn(),
  handle: vi.fn(),
  release: vi.fn(),
  options: [] as Record<string, unknown>[],
}));
vi.mock('./plannerCohort', () => ({
  createFamilyPlannerCohort: (_r: unknown, options: Record<string, unknown>) => {
    cohort.options.push(options);
    return cohort;
  },
}));
const source = 'https://source.example.invalid',
  site = 'https://site.example.invalid';
const env = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: policy.bookingProduction };
function configure(profile = policy.bookingProduction) {
  vi.spyOn(writer, 'coreHttpsWriterProfileEnabled').mockImplementation(
    (p, e) =>
      e.VITE_DATA_PLANE === 'supabase' &&
      e.VITE_SUPABASE_URL === source &&
      e[p.field] === p.value &&
      Object.entries(e).every(([k, v]) => !/^VITE_FAMILY_.*_QUALIFICATION$/.test(k) || !v)
  );
  vi.spyOn(writer, 'writerOriginHash').mockImplementation((origin) =>
    origin === site || origin === window.location.origin ? policy.productionSiteSha256 : 'different-origin'
  );
  for (const [k, v] of Object.entries({ ...env, [policy.field]: profile })) vi.stubEnv(k, v);
  cohort.install.mockReturnValue(cohort.release);
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  cohort.options.length = 0;
});
const settings = [
  'bookingAllocations',
  'bookingUnits',
  'nativeBookingControls',
  'bookingReview',
  'ordinaryBookings',
  'timedBookingRead',
  'timedBookings',
  'hotelBookingRead',
  'hotelBookings',
  'bookingConversions',
];
it('composes the whole verified booking cohort through normal startup only for its exact production profile', () => {
  configure();
  expect(primaryCoreMode(env, site)).toBe('write');
  expect(completeBookingProfileEnabled(env, site)).toBe(true);
  expect(completeBookingCandidateProfileEnabled(env, site)).toBe(false);
  expect(completePlannerProfileEnabled(env, site)).toBe(true);
  const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
  for (const key of settings) expect(cohort.options[0][key], key).toBe(true);
  binding.dispose();
  expect(cohort.release).toHaveBeenCalledTimes(1);
});
it.each([
  policy.production,
  policy.preview,
  policy.fallback,
  policy.mexicoPreview,
  policy.plannerCandidate,
  policy.plannerProduction,
  'unknown',
  'primary-complete-booking-production-v2',
])('keeps %s outside the complete booking production profile', (profile) => {
  configure(profile);
  expect(completeBookingProfileEnabled({ ...env, [policy.field]: profile }, site)).toBe(false);
  const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
  for (const key of settings) expect(cohort.options[0][key], key).toBe(false);
  binding.dispose();
  if (!['unknown', 'primary-complete-booking-production-v2'].includes(profile))
    expect(() =>
      assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/trip/family/booking-unit/commands' })
    ).toThrow();
});
it.each([
  { VITE_SUPABASE_URL: 'https://other.invalid' },
  { VITE_DATA_PLANE: 'legacy' },
  { VITE_FAMILY_OFFLINE_READ_QUALIFICATION: 'local-v1' },
])('refuses changed source or qualification markers: %s', (change) => {
  configure();
  expect(completeBookingProfileEnabled({ ...env, ...change }, site)).toBe(false);
});
it('refuses another website and preserves the existing read fallback', () => {
  configure();
  expect(completeBookingProfileEnabled(env, 'https://other.invalid')).toBe(false);
  expect(primaryCoreMode({ ...env, [policy.field]: policy.fallback }, site)).toBe('read');
});
it.each([
  'booking-unit/context',
  'booking-unit/commands',
  'booking-unit/outcome',
  'booking-unit/cancel',
  'booking-unit-review/view',
  'booking-unit-review/commands',
  'booking-unit-review/outcome',
  'booking-unit-review/cancel',
])('admits exact production profile native route %s', (suffix) => {
  configure();
  expect(() =>
    assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/trip/family/' + suffix })
  ).not.toThrow();
});
it.each([
  '/trips/trip/reservations',
  '/trips/trip/family/booking-unit/raw',
  '/trips/trip/family/booking-unit-review/delete',
  '/settings',
  '/trips/trip/files',
])('keeps unrelated mutation %s blocked', (pathname) => {
  configure();
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).toThrow();
});
it.each([1, 2, 3, 4, 5, 6])(
  'admits exact v%s SDK originals and historical recovery without widening unrelated RPCs',
  async (v) => {
    configure();
    const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const call = coreHttpsPlannerPackingFetch(next);
    for (const [name, body] of [
      [`get_family_booking_unit_context_v${v}`, { p_trip_id: 'trip', p_reservation_id: 'booking', p_action: 'update' }],
      [`get_family_booking_unit_review_view_v${v}`, { p_trip_id: 'trip' }],
      [`save_family_booking_unit_v${v}`, { p_command: {} }],
      [`review_family_booking_unit_v${v}`, { p_command: {} }],
      [`get_family_booking_unit_outcome_v${v}`, { p_command: {}, p_cancel: false }],
      [`get_family_booking_unit_outcome_v${v}`, { p_command: {}, p_cancel: true }],
    ] as const)
      await call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) });
    expect(next).toHaveBeenCalledTimes(6);
    expect(() => call(source + '/rest/v1/rpc/save_family_booking_unit_v7', { method: 'POST', body: '{}' })).toThrow();
  }
);
it.each(['get_family_booking_unit_review_outcome_v2', 'get_family_booking_unit_review_outcome_v6'])(
  'admits exact legacy/conversion review recovery: %s',
  async (name) => {
    configure();
    const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const call = coreHttpsPlannerPackingFetch(next);
    for (const p_cancel of [false, true])
      await call(source + '/rest/v1/rpc/' + name, {
        method: 'POST',
        body: JSON.stringify({ p_command: {}, p_cancel }),
      });
    expect(next).toHaveBeenCalledTimes(2);
    for (const body of [
      '{}',
      '{"p_command":{}}',
      '{"p_command":{},"p_cancel":"false"}',
      '{"p_command":{},"p_cancel":false,"extra":1}',
    ])
      expect(() => call(source + '/rest/v1/rpc/' + name, { method: 'POST', body })).toThrow();
  }
);
it('limits the coherent SDK read and refuses malformed context/command bodies and raw table writes', async () => {
  configure();
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const call = coreHttpsPlannerPackingFetch(next);
  await call(source + '/rest/v1/rpc/get_family_complete_planner_view_v6', {
    method: 'POST',
    body: '{"p_trip_id":"trip"}',
  });
  expect(next).toHaveBeenCalledTimes(1);
  for (const [path, body] of [
    ['/rest/v1/rpc/get_family_complete_planner_view_v6', '{}'],
    [
      '/rest/v1/rpc/get_family_booking_unit_context_v6',
      '{"p_trip_id":"trip","p_reservation_id":"booking","p_action":"create"}',
    ],
    ['/rest/v1/rpc/save_family_booking_unit_v6', '{"p_command":{},"extra":1}'],
    ['/rest/v1/rpc/review_family_booking_unit_v6', '{"p_command":[]}'],
    ['/rest/v1/trip_reservations', '{}'],
    ['/storage/v1/object/trip-files/raw', '{}'],
  ])
    expect(() => call(source + path, { method: 'POST', body })).toThrow();
  expect(next).toHaveBeenCalledTimes(1);
});

it('keeps the candidate explicit and requires the complete observed protocol for both profiles', () => {
  configure(policy.bookingCandidate);
  const candidate = { ...env, [policy.field]: policy.bookingCandidate };
  expect(completeBookingProfileEnabled(candidate, site)).toBe(true);
  expect(completeBookingCandidateProfileEnabled(candidate, site)).toBe(true);
  const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
  for (const key of settings) expect(cohort.options[0][key], key).toBe(true);
  binding.dispose();
});
