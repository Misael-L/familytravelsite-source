import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as primary from './corePrimaryProfile';

const source = ['https://family-core-fixture.', 'supabase', '.co'].join('');
beforeEach(() => {
  vi.stubEnv('VITE_DATA_PLANE', 'supabase');
  vi.stubEnv('VITE_SUPABASE_URL', source);
  vi.stubEnv('VITE_FAMILY_CORE_WRITER_PROFILE', 'isolated-planner-packing-v1');
  vi.stubEnv('VITE_FAMILY_OFFLINE_READ_QUALIFICATION', '');
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it.each(['', '/outcome', '/cancel'])('the primary writer admits only the explicit booking command %s', (suffix) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('write');
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/7/family/booking-create'+suffix })).not.toThrow();
});
it.each(['/trips/7/reservations', '/trips/7/family/booking-create/', '/trips/7/family/booking-create/cancel/x'])('the legacy or near-match route remains held: %s', (pathname) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('write');
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).toThrow();
});
it('a paused primary build admits Check but neither execution nor cancellation', () => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('read');
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/7/family/booking-create/outcome' })).not.toThrow();
  for (const suffix of ['', '/cancel'])
    expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/7/family/booking-create'+suffix })).toThrow('paused');
});
it.each(['GET', 'POST'])('a mismatched primary origin refuses even a booking %s', (method) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('blocked');
  expect(() => assertCoreHttpsPlannerPackingRequest({ method, pathname: '/trips/7/family/booking-create' })).toThrow('cannot connect');
});
it('the earlier isolated planner profile does not acquire booking admission', async () => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue(undefined);
  const next = vi.fn<typeof fetch>();
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname: '/trips/7/family/booking-create' })).toThrow();
  for (const name of ['get_family_booking_creation_context_v1', 'create_family_booking_v1', 'get_family_booking_creation_outcome_v1'])
    expect(() => coreHttpsPlannerPackingFetch(next)(source+'/rest/v1/rpc/'+name, { method: 'POST', body: '{}' })).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it.each(['get_family_booking_creation_context_v1', 'create_family_booking_v1', 'get_family_booking_creation_outcome_v1'])('the primary writer forwards the original %s SDK request', async (name) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('write');
  const result = new Response('{}'), next = vi.fn<typeof fetch>().mockResolvedValue(result);
  const url = source+'/rest/v1/rpc/'+name, init = { method: 'POST', body: '{"original":"unchanged"}' };
  expect(await coreHttpsPlannerPackingFetch(next)(url, init)).toBe(result);
  expect(next).toHaveBeenCalledExactlyOnceWith(url, init);
});
it.each(['{}', 'null', '[]', '{"p_command":{},"p_cancel":true}', '{"p_command":{},"p_cancel":"false"}',
  '{"p_command":{},"p_cancel":false,"other":1}'])('paused SDK outcome refuses a non-read body: %s', (body) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('read');
  const next = vi.fn<typeof fetch>();
  expect(() => coreHttpsPlannerPackingFetch(next)(source+'/rest/v1/rpc/get_family_booking_creation_outcome_v1', { method: 'POST', body })).toThrow('paused');
  expect(next).not.toHaveBeenCalled();
});
it('paused SDK Check requires explicit p_cancel false; creation remains held', async () => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('read');
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  await coreHttpsPlannerPackingFetch(next)(source+'/rest/v1/rpc/get_family_booking_creation_outcome_v1', {
    method: 'POST', body: '{"p_command":{},"p_cancel":false}',
  });
  expect(next).toHaveBeenCalledOnce();
  expect(() => coreHttpsPlannerPackingFetch(next)(source+'/rest/v1/rpc/create_family_booking_v1', { method: 'POST', body: '{}' })).toThrow('paused');
});
it.each(['?x=1', '/', '/other'])('booking SDK admission refuses a query or near-match: %s', (suffix) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('write');
  const next = vi.fn<typeof fetch>();
  expect(() => coreHttpsPlannerPackingFetch(next)(source+'/rest/v1/rpc/create_family_booking_v1'+suffix, { method: 'POST', body: '{}' })).toThrow();
  expect(next).not.toHaveBeenCalled();
});
