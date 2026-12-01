import { afterEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { completePlannerQualificationEnabled } from './completePlannerQualification';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as writer from './coreHttpsWriterProfile';
import { primaryCoreMode } from './corePrimaryProfile';
const source = 'https://candidate.example.invalid',
  site = 'https://site.example.invalid';
const candidate = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: policy.plannerCandidate };
function configure() {
  vi.spyOn(writer, 'coreHttpsWriterProfileEnabled').mockImplementation(
    (p, env) =>
      env.VITE_DATA_PLANE === 'supabase' &&
      env.VITE_SUPABASE_URL === source &&
      env[p.field] === p.value &&
      Object.entries(env).every(([name, value]) => !/^VITE_FAMILY_.*_QUALIFICATION$/.test(name) || !value)
  );
  vi.spyOn(writer, 'writerOriginHash').mockImplementation((origin) =>
    origin === site || origin === window.location.origin ? policy.productionSiteSha256 : 'different-origin'
  );
  for (const [key, value] of Object.entries(candidate)) vi.stubEnv(key, value);
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('selects only the bound candidate and not a loopback marker mixed with primary settings', () => {
  configure();
  expect(primaryCoreMode(candidate, site)).toBe('write');
  expect(completePlannerProfileEnabled(candidate, site)).toBe(true);
  expect(completePlannerQualificationEnabled(candidate, site)).toBe(true);
  expect(
    completePlannerProfileEnabled({ ...candidate, VITE_FAMILY_OFFLINE_READ_QUALIFICATION: 'local-v1' }, site)
  ).toBe(false);
});
it.each([policy.production, policy.preview, policy.fallback, policy.mexicoPreview, '', 'unknown'])(
  'keeps %s outside complete planner admission',
  (profile) => {
    configure();
    expect(completePlannerProfileEnabled({ ...candidate, [policy.field]: profile }, site)).toBe(false);
  }
);
it.each([{ VITE_DATA_PLANE: 'legacy' }, { VITE_SUPABASE_URL: 'https://other.invalid' }])(
  'refuses changed configuration %s',
  (change) => {
    configure();
    expect(completePlannerProfileEnabled({ ...candidate, ...change }, site)).toBe(false);
  }
);
it('refuses another website and keeps fallback read-only', () => {
  configure();
  expect(primaryCoreMode(candidate, 'https://other.invalid')).toBe('blocked');
  expect(completePlannerProfileEnabled(candidate, 'https://other.invalid')).toBe(false);
  expect(primaryCoreMode({ ...candidate, [policy.field]: policy.fallback }, site)).toBe('read');
});
it('admits only complete native command routes in the explicit candidate', () => {
  configure();
  for (const suffix of [
    'stay-management/commands',
    'stay-management/cancel',
    'transport-document/booking',
    'transport-document/booking/cancel',
    'transport-conversion/booking',
    'transport-conversion/booking/cancel',
  ])
    expect(() =>
      assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/trip/family/' + suffix })
    ).not.toThrow();
  for (const pathname of [
    '/trips/trip/family/transport-document/booking/raw',
    '/trips/trip/family/stay-management/raw',
    '/trips/trip/reservations',
  ])
    expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).toThrow();
  vi.stubEnv(policy.field, policy.production);
  expect(() =>
    assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/trip/family/stay-management/commands' })
  ).toThrow();
});
it('admits observed RPCs while refusing raw table and unknown writes', async () => {
  configure();
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const call = coreHttpsPlannerPackingFetch(next);
  for (const name of [
    'save_family_transport_document_v1',
    'convert_family_transport_document_v1',
    'create_family_stay_companions_v1',
    'change_family_stay_v1',
    'review_family_stay_creation_v1',
    'review_family_stay_change_v1',
  ])
    await call(source + '/rest/v1/rpc/' + name, { method: 'POST', body: '{"p_command":{}}' });
  expect(next).toHaveBeenCalledTimes(6);
  for (const path of ['/rest/v1/trip_stays', '/rest/v1/rpc/unknown_command_v1', '/storage/v1/object/trip-files/raw'])
    expect(() => call(source + path, { method: 'POST', body: '{}' })).toThrow();
});
it.each([
  'get_family_transport_document_outcome_v1',
  'get_family_transport_conversion_outcome_v1',
  'get_family_stay_creation_outcome_v1',
  'get_family_stay_change_outcome_v1',
  'get_family_stay_creation_review_outcome_v2',
  'get_family_stay_change_review_outcome_v2',
])('requires explicit outcome/cancel body for %s', async (name) => {
  configure();
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const call = coreHttpsPlannerPackingFetch(next);
  for (const cancel of [false, true])
    await call(source + '/rest/v1/rpc/' + name, {
      method: 'POST',
      body: JSON.stringify({ p_command: {}, p_cancel: cancel }),
    });
  for (const body of [
    '{}',
    '{"p_command":{}}',
    '{"p_command":{},"p_cancel":null}',
    '{"p_command":{},"p_cancel":false,"extra":true}',
  ])
    expect(() => call(source + '/rest/v1/rpc/' + name, { method: 'POST', body })).toThrow();
  expect(next).toHaveBeenCalledTimes(2);
});
