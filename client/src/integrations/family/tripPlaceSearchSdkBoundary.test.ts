import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
const state = vi.hoisted(() => ({
  native: false,
  source: 'http://127.0.0.1:58071',
  mode: 'write' as string | undefined,
}));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => state.mode }));
const family = 'ac328000-0000-4000-8000-000000000001';
const body = { p_family_id: family, p_query: 'Café %_ literal' };
const path = '/rest/v1/rpc/search_family_trip_places_v1';
beforeEach(() => {
  state.native = false;
  state.source = 'http://127.0.0.1:58071';
  state.mode = 'write';
  vi.stubEnv('VITE_SUPABASE_URL', state.source);
  vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', 'local-read-v1');
});
afterEach(() => vi.unstubAllEnvs());
it.each(['write', 'read'])(
  'passes the exact scoped read through the installed SDK boundary in %s mode',
  async (mode) => {
    state.mode = mode;
    const next = vi.fn<typeof fetch>(async () => new Response('{}'));
    await coreHttpsPlannerPackingFetch(next)(state.source + path, { method: 'POST', body: JSON.stringify(body) });
    expect(next).toHaveBeenCalledExactlyOnceWith(state.source + path, { method: 'POST', body: JSON.stringify(body) });
  }
);
it('the real SDK sends the fixed RPC and exact arguments through the boundary', async () => {
  const next = vi.fn<typeof fetch>(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }));
  const sdk = createClient(state.source, 'synthetic-public-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: coreHttpsPlannerPackingFetch(next) },
  });
  expect((await sdk.rpc('search_family_trip_places_v1', body)).error).toBeNull();
  expect(next).toHaveBeenCalledOnce();
  expect(JSON.parse(String(next.mock.calls[0][1]?.body))).toEqual(body);
});
it.each(['profile', 'native', 'hosted', 'blocked'])('keeps %s admission closed before transport', (kind) => {
  if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', '');
  if (kind === 'native') state.native = true;
  if (kind === 'hosted') {
    state.source = 'https://hosted.invalid';
    vi.stubEnv('VITE_SUPABASE_URL', state.source);
  }
  if (kind === 'blocked') state.mode = 'blocked';
  const next = vi.fn();
  expect(() =>
    coreHttpsPlannerPackingFetch(next)(state.source + path, { method: 'POST', body: JSON.stringify(body) })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it.each([
  { ...body, extra: true },
  { ...body, p_cancel: true },
  { ...body, p_family_id: 'foreign' },
  { ...body, p_query: 'x' },
  { ...body, p_query: 'x'.repeat(201) },
  { ...body, p_query: ' Café ' },
  { ...body, p_query: null },
  { ...body, p_family_id: null },
])('refuses changed read arguments %#', (args) => {
  const next = vi.fn();
  expect(() =>
    coreHttpsPlannerPackingFetch(next)(state.source + path, { method: 'POST', body: JSON.stringify(args) })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it.each(['GET', 'PUT', 'DELETE'])('refuses the %s method', (method) => {
  const next = vi.fn();
  expect(() =>
    coreHttpsPlannerPackingFetch(next)(state.source + path, { method, body: JSON.stringify(body) })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it('refuses URL parameters and neighboring unqualified RPCs', () => {
  const next = vi.fn(),
    call = coreHttpsPlannerPackingFetch(next);
  for (const url of [path + '?extra=1', '/rest/v1/rpc/search_family_trip_places_v2'])
    expect(() => call(state.source + url, { method: 'POST', body: JSON.stringify(body) })).toThrow();
  expect(next).not.toHaveBeenCalled();
});
