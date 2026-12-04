import { afterEach, describe, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as writer from './coreHttpsWriterProfile';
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
describe.each([policy.lifecycleCandidate, policy.lifecycleProduction])('native admission: %s', (selectedProfile) => {
  const env = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: selectedProfile };
  function configure(profile = selectedProfile) {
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
    'bookingLifecycle',
    'bookingLifecycleControls',
    'nativeLifecycle',
    'nativeBookingControls',
    'bookingConversions',
    'completePlanner',
  ];
  it('normal startup composes native v8 lifecycle only for the bound versioned profile', () => {
    configure();
    expect(bookingLifecycleProfileEnabled(env, site)).toBe(true);
    expect(completePlannerProfileEnabled(env, site)).toBe(true);
    const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
    for (const key of settings) expect(cohort.options[0][key], key).toBe(true);
    binding.dispose();
  });
  it.each([
    policy.bookingCandidate,
    policy.bookingProduction,
    policy.production,
    policy.preview,
    policy.fallback,
    'primary-complete-booking-lifecycle-production-v2',
    'unknown',
  ])('does not add lifecycle capability to an older or unreviewed profile: %s', (profile) => {
    configure(profile);
    expect(bookingLifecycleProfileEnabled({ ...env, [policy.field]: profile }, site)).toBe(false);
    const binding = installFamilyPlanner({} as FamilyFrontendRepository, vi.fn());
    for (const key of settings.slice(0, 3)) expect(cohort.options[0][key], key).toBe(false);
    binding.dispose();
    if (!['unknown', 'primary-complete-booking-lifecycle-production-v2'].includes(profile))
      expect(() =>
        assertCoreHttpsPlannerPackingRequest({
          method: 'POST',
          pathname: '/trips/trip/family/booking-lifecycle/commands',
        })
      ).toThrow();
  });
  it.each([
    { VITE_SUPABASE_URL: 'https://other.invalid' },
    { VITE_DATA_PLANE: 'legacy' },
    { VITE_FAMILY_OFFLINE_READ_QUALIFICATION: 'local-v1' },
  ])('refuses source or qualification-marker drift: %s', (change) => {
    configure();
    expect(bookingLifecycleProfileEnabled({ ...env, ...change }, site)).toBe(false);
  });
  it('refuses a changed website even with an otherwise matching candidate', () => {
    configure();
    expect(bookingLifecycleProfileEnabled(env, 'https://other.invalid')).toBe(false);
  });
  it.each(['context', 'proposals', 'commands', 'outcome', 'cancel', 'reviews', 'review-outcome', 'review-cancel'])(
    'allows only the exact native lifecycle route: %s',
    (action) => {
      configure();
      expect(() =>
        assertCoreHttpsPlannerPackingRequest({
          method: 'POST',
          pathname: '/trips/trip/family/booking-lifecycle/' + action,
        })
      ).not.toThrow();
    }
  );
  it.each([
    ['get_family_booking_lifecycle_context_v2', { p_trip_id: 'trip', p_reservation_id: 'booking' }],
    ['get_family_booking_lifecycle_proposals_v2', { p_trip_id: 'trip' }],
    ['get_family_complete_planner_view_v8', { p_trip_id: 'trip' }],
    ['save_family_booking_lifecycle_v2', { p_command: {} }],
    ['review_family_booking_lifecycle_v2', { p_command: {} }],
    ['get_family_booking_lifecycle_outcome_v2', { p_command: {}, p_cancel: false }],
    ['get_family_booking_lifecycle_review_outcome_v2', { p_command: {}, p_cancel: true }],
  ])('SDK admits bounded native %s while refusing malformed bodies and old profiles', async (name, body) => {
    configure();
    const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const call = coreHttpsPlannerPackingFetch(next);
    await call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) });
    expect(next).toHaveBeenCalledTimes(1);
    for (const bad of [{}, { ...body, extra: true }, { p_command: [] }, { p_command: {}, p_cancel: 'false' }])
      expect(() => call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(bad) })).toThrow();
    vi.stubEnv(policy.field, policy.bookingProduction);
    expect(() => call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) })).toThrow();
    expect(next).toHaveBeenCalledTimes(1);
  });
  it.each([
    '/trips/trip/reservations',
    '/trips/trip/family/booking-lifecycle/delete',
    '/settings',
    '/trips/trip/files',
  ])('keeps unrelated native mutation blocked: %s', (pathname) => {
    configure();
    expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).toThrow();
  });
  it.each([
    'save_family_booking_lifecycle_v1',
    'save_family_booking_lifecycle_v3',
    'get_family_complete_planner_view_v7',
  ])('does not widen SDK access to historical or invented endpoint %s', (name) => {
    configure();
    const next = vi.fn<typeof fetch>();
    const call = coreHttpsPlannerPackingFetch(next);
    expect(() => call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: '{"p_command":{}}' })).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
});
