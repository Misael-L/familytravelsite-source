import { afterEach, expect, it, vi } from 'vitest';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as primary from './corePrimaryProfile';
const source = ['https://family-core-fixture.', 'supabase', '.co'].join('');
const configure = (mode: primary.PrimaryCoreMode) => {
  vi.stubEnv('VITE_DATA_PLANE', 'supabase');
  vi.stubEnv('VITE_SUPABASE_URL', source);
  vi.stubEnv('VITE_FAMILY_CORE_WRITER_PROFILE', 'isolated-planner-packing-v1');
  vi.stubEnv('VITE_FAMILY_OFFLINE_READ_QUALIFICATION', '');
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue(mode);
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it.each(['read', 'write'] as const)(
  'admits explicit lodging reads in %s while keeping all mutations held',
  async (mode) => {
    configure(mode);
    const network = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    for (const name of [
      'get_family_stay_management_view_v1',
      'get_family_stay_creation_context_v1',
      'get_family_stay_change_context_v1',
      'get_family_stay_creation_review_outcome_v1',
      'get_family_stay_change_review_outcome_v1',
    ])
      await coreHttpsPlannerPackingFetch(network)(source + '/rest/v1/rpc/' + name, { method: 'POST', body: '{}' });
    for (const name of [
      'get_family_stay_creation_outcome_v1',
      'get_family_stay_change_outcome_v1',
      'get_family_stay_creation_review_outcome_v2',
      'get_family_stay_change_review_outcome_v2',
    ]) {
      await coreHttpsPlannerPackingFetch(network)(source + '/rest/v1/rpc/' + name, {
        method: 'POST',
        body: '{"p_command":{},"p_cancel":false}',
      });
      expect(() =>
        coreHttpsPlannerPackingFetch(network)(source + '/rest/v1/rpc/' + name, {
          method: 'POST',
          body: '{"p_command":{},"p_cancel":true}',
        })
      ).toThrow();
    }
    expect(network).toHaveBeenCalledTimes(9);
    for (const name of [
      'create_family_stay_companions_v1',
      'change_family_stay_v1',
      'review_family_stay_creation_v1',
      'review_family_stay_change_v1',
    ])
      expect(() =>
        coreHttpsPlannerPackingFetch(network)(source + '/rest/v1/rpc/' + name, { method: 'POST', body: '{}' })
      ).toThrow();
    for (const suffix of ['context', 'page', 'outcome'])
      expect(() =>
        assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/7/family/stay-management/' + suffix })
      ).not.toThrow();
    for (const suffix of ['commands', 'cancel'])
      expect(() =>
        assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/7/family/stay-management/' + suffix })
      ).toThrow();
  }
);
it.each([
  undefined,
  '{}',
  '{"p_command":{}}',
  '{"p_command":{},"p_cancel":null}',
  '{"p_command":{},"p_cancel":false,"extra":true}',
])('refuses ambiguous author outcome body %s', (body) => {
  configure('read');
  const network = vi.fn<typeof fetch>();
  for (const name of [
    'get_family_stay_creation_outcome_v1',
    'get_family_stay_change_outcome_v1',
    'get_family_stay_creation_review_outcome_v2',
    'get_family_stay_change_review_outcome_v2',
  ])
    expect(() =>
      coreHttpsPlannerPackingFetch(network)(source + '/rest/v1/rpc/' + name, { method: 'POST', body })
    ).toThrow();
  expect(network).not.toHaveBeenCalled();
});
it('keeps the new protocol out of unqualified preparation profiles', () => {
  configure(undefined);
  const network = vi.fn<typeof fetch>();
  expect(() =>
    coreHttpsPlannerPackingFetch(network)(source + '/rest/v1/rpc/get_family_stay_management_view_v1', {
      method: 'POST',
      body: '{}',
    })
  ).toThrow();
  expect(network).not.toHaveBeenCalled();
});
