import { afterEach, expect, it, vi } from 'vitest';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as primary from './corePrimaryProfile';

const source = ['https://family-core-fixture.', 'supabase', '.co'].join('');
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it.each(['write', 'read', undefined] as const)('transport preparation does not expand the %s primary profile', (mode) => {
  vi.stubEnv('VITE_DATA_PLANE', 'supabase');
  vi.stubEnv('VITE_SUPABASE_URL', source);
  vi.stubEnv('VITE_FAMILY_CORE_WRITER_PROFILE', 'isolated-planner-packing-v1');
  vi.stubEnv('VITE_FAMILY_OFFLINE_READ_QUALIFICATION', '');
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue(mode);
  const next = vi.fn<typeof fetch>();
  for (const name of ['get_family_transport_route_context_v1', 'save_family_transport_route_v1', 'get_family_transport_route_outcome_v1']) {
    expect(() => coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/' + name, {
      method: 'POST', body: '{"p_command":{},"p_cancel":false}',
    })).toThrow();
  }
  for (const base of ['/trips/7/family/transport-route', '/trips/7/family/transport-route/f0240000-0000-4000-8000-000000000006'])
    for (const suffix of ['', '/outcome', '/cancel']) {
      expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: base + suffix })).toThrow();
    }
  expect(next).not.toHaveBeenCalled();
});
