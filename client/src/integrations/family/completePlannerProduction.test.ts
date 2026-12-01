import { afterEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { completePlannerQualificationEnabled } from './completePlannerQualification';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as writer from './coreHttpsWriterProfile';
import { primaryCoreMode } from './corePrimaryProfile';

const source = 'https://bound-source.example.invalid';
const site = 'https://bound-site.example.invalid';
const env = { VITE_DATA_PLANE: 'supabase', VITE_SUPABASE_URL: source, [policy.field]: policy.plannerProduction };
function configure() {
  vi.spyOn(writer, 'coreHttpsWriterProfileEnabled').mockImplementation(
    (p, e) =>
      p.originSha256 === policy.originSha256 &&
      e.VITE_DATA_PLANE === 'supabase' &&
      e.VITE_SUPABASE_URL === source &&
      e[p.field] === p.value &&
      Object.entries(e).every(([key, value]) => !/^VITE_FAMILY_.*_QUALIFICATION$/.test(key) || !value)
  );
  vi.spyOn(writer, 'writerOriginHash').mockImplementation((origin) =>
    origin === site || origin === window.location.origin ? policy.productionSiteSha256 : policy.previewSiteSha256
  );
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('selects the complete production cohort while retaining source/site checks', () => {
  configure();
  expect(primaryCoreMode(env, site)).toBe('write');
  expect(completePlannerProfileEnabled(env, site)).toBe(true);
  expect(completePlannerQualificationEnabled(env, site)).toBe(true);
  expect(writer.coreHttpsWriterProfileEnabled).toHaveBeenCalledWith(
    { ...policy, value: policy.plannerProduction },
    env
  );
  expect(completePlannerProfileEnabled(env, 'https://preview.example.invalid')).toBe(false);
});

it.each([
  { VITE_SUPABASE_URL: 'https://other.example.invalid' },
  { VITE_DATA_PLANE: 'legacy' },
  { VITE_FAMILY_OFFLINE_READ_QUALIFICATION: 'local-v1' },
  { VITE_FAMILY_STAY_WRITE_QUALIFICATION: 'local-v1' },
  { VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-complete-planner-production-v2' },
])('refuses changed sources, local qualification markers and unknown profiles: %s', (change) => {
  configure();
  expect(completePlannerProfileEnabled({ ...env, ...change }, site)).toBe(false);
});

it.each([policy.production, policy.preview, policy.fallback, policy.mexicoPreview])(
  'keeps the historical %s profile outside the complete planner',
  (profile) => {
    configure();
    expect(completePlannerProfileEnabled({ ...env, [policy.field]: profile }, site)).toBe(false);
  }
);

it('retains the explicit candidate and read-only fallback', () => {
  configure();
  expect(completePlannerProfileEnabled({ ...env, [policy.field]: policy.plannerCandidate }, site)).toBe(true);
  expect(primaryCoreMode({ ...env, [policy.field]: policy.fallback }, site)).toBe('read');
});

it('admits observed planner commands while refusing raw reservation routes', () => {
  configure();
  for (const suffix of ['stay-management/commands', 'transport-document/booking', 'transport-conversion/booking'])
    expect(() =>
      assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/trip/family/' + suffix })
    ).not.toThrow();
  for (const pathname of ['/trips/trip/reservations', '/trips/trip/family/stay-management/raw'])
    expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).toThrow();
});

it('keeps raw tables, files and unknown RPCs blocked for production', async () => {
  configure();
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const call = coreHttpsPlannerPackingFetch(next);
  await call(source + '/rest/v1/rpc/change_family_stay_v1', { method: 'POST', body: '{"p_command":{}}' });
  await call(source + '/rest/v1/rpc/save_family_transport_document_v1', { method: 'POST', body: '{"p_command":{}}' });
  for (const path of ['/rest/v1/trip_stays', '/rest/v1/rpc/unknown_command_v1', '/storage/v1/object/trip-files/raw'])
    expect(() => call(source + path, { method: 'POST', body: '{}' })).toThrow();
  expect(next).toHaveBeenCalledTimes(2);
});
