import { afterEach, expect, it, vi } from 'vitest';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as primary from './corePrimaryProfile';
const source = ['https://family-core-fixture.', 'supabase', '.co'].join('');
const env = (mode: primary.PrimaryCoreMode) => {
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
it.each(['write', 'read'] as const)(
  'admits complete reads and explicit outcome lookup in %s mode without admitting writes',
  async (mode) => {
    env(mode);
    const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    for (const name of [
      'get_family_trip_transport_booking_view_v3',
      'get_family_transport_conversion_context_v1',
      'get_family_transport_conversion_v1',
    ])
      await coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/' + name, { method: 'POST', body: '{}' });
    await coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/get_family_transport_conversion_outcome_v1', {
      method: 'POST',
      body: '{"p_command":{},"p_cancel":false}',
    });
    expect(next).toHaveBeenCalledTimes(4);
    for (const name of ['convert_family_transport_document_v1', 'get_family_transport_conversion_outcome_v1'])
      expect(() =>
        coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/' + name, {
          method: 'POST',
          body: '{"p_command":{},"p_cancel":true}',
        })
      ).toThrow();
    expect(() =>
      assertCoreHttpsPlannerPackingRequest({
        method: 'POST',
        pathname: '/trips/7/family/transport-conversion/9/outcome',
      })
    ).not.toThrow();
    for (const suffix of ['', '/cancel'])
      expect(() =>
        assertCoreHttpsPlannerPackingRequest({
          method: 'POST',
          pathname: '/trips/7/family/transport-conversion/9' + suffix,
        })
      ).toThrow();
  }
);
it.each([
  undefined,
  '{}',
  '{"p_command":{}}',
  '{"p_command":{},"p_cancel":null}',
  '{"p_command":{},"p_cancel":false,"extra":true}',
])('refuses an ambiguous outcome body %s', (body) => {
  env('read');
  const next = vi.fn<typeof fetch>();
  expect(() =>
    coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/get_family_transport_conversion_outcome_v1', {
      method: 'POST',
      body,
    })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it('keeps full transport commands out of nonprimary preparation profiles', () => {
  env(undefined);
  const next = vi.fn<typeof fetch>();
  for (const name of [
    'get_family_transport_conversion_context_v1',
    'get_family_transport_conversion_v1',
    'convert_family_transport_document_v1',
    'get_family_transport_conversion_outcome_v1',
  ])
    expect(() =>
      coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/' + name, {
        method: 'POST',
        body: '{"p_command":{},"p_cancel":false}',
      })
    ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
