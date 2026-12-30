import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as primary from './corePrimaryProfile';
import { allowsTripLinkExportRpc, tripLinkExportFetch } from './tripLinkExportSdkBoundary';
const state = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
const family = 'ac330000-0000-4000-8000-000000000001',
  job = 'ac330000-0000-4000-8000-000000000002';
const rpc = 'request_family_trip_external_cover_export_v1';
beforeEach(() => {
  state.source = 'http://127.0.0.1:58071';
  state.native = false;
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: state.source,
    VITE_FAMILY_CORE_WRITER_PROFILE: '',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
  }))
    vi.stubEnv(k, v);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('forwards only the exact22 request through the same outer and primary guards used by bootstrap', async () => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('write');
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
  const guarded = tripLinkExportFetch(coreHttpsPlannerPackingFetch(next)),
    url = state.source + '/rest/v1/rpc/' + rpc,
    init = { method: 'POST', body: JSON.stringify({ p_family_id: family }) };
  await guarded(url, init);
  expect(next).toHaveBeenCalledExactlyOnceWith(url, init);
});
it.each(['read', 'blocked'] as const)('does not promote primary %s to a writer', (mode) => {
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue(mode);
  const next = vi.fn<typeof fetch>(),
    guarded = tripLinkExportFetch(coreHttpsPlannerPackingFetch(next));
  expect(() =>
    guarded(state.source + '/rest/v1/rpc/' + rpc, { method: 'POST', body: JSON.stringify({ p_family_id: family }) })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it.each(['wrong-flag', 'native', 'hosted', 'extra', 'bad-id', 'array', 'query', 'GET', 'no-body', 'oversized'])(
  'refuses %s before network dispatch',
  (kind) => {
    const next = vi.fn<typeof fetch>();
    let path = '/rest/v1/rpc/' + rpc,
      body = JSON.stringify({ p_family_id: family }),
      method = 'POST';
    if (kind === 'wrong-flag') vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'wrong');
    if (kind === 'native') state.native = true;
    if (kind === 'hosted') state.source = 'https://fixture.invalid';
    if (kind === 'extra') body = JSON.stringify({ p_family_id: family, trusted: true });
    if (kind === 'bad-id') body = JSON.stringify({ p_family_id: '42' });
    if (kind === 'array') body = '[]';
    if (kind === 'query') path += '?extra=1';
    if (kind === 'GET') method = 'GET';
    if (kind === 'no-body') body = '';
    if (kind === 'oversized') body = ' '.repeat(1025);
    expect(() => tripLinkExportFetch(next)(state.source + path, { method, body })).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
);
it('permits exact private read/signing with new request admission closed', async () => {
  vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', '');
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('read');
  const next = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}')),
    guarded = tripLinkExportFetch(coreHttpsPlannerPackingFetch(next));
  await guarded(state.source + '/rest/v1/rpc/authorize_family_export_download', {
    method: 'POST',
    body: JSON.stringify({ p_family_id: family, p_job_id: job }),
  });
  await guarded(state.source + '/functions/v1/get-family-export-download', {
    method: 'POST',
    body: JSON.stringify({ family_id: family, job_id: job }),
  });
  expect(next).toHaveBeenCalledTimes(2);
});
it('rejects malformed read/signing bodies even in a local rehearsal', () => {
  for (const [path, body] of [
    ['/rest/v1/rpc/list_family_export_jobs', JSON.stringify({ p_family_id: family, extra: true })],
    ['/rest/v1/rpc/authorize_family_export_download', JSON.stringify({ p_family_id: family })],
    [
      '/functions/v1/get-family-export-download',
      JSON.stringify({ family_id: family, job_id: job, token: 'synthetic' }),
    ],
  ]) {
    const next = vi.fn<typeof fetch>();
    expect(() => tripLinkExportFetch(next)(state.source + path, { method: 'POST', body })).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
});
it('does not introduce prefix admission for another RPC', () => {
  expect(allowsTripLinkExportRpc(rpc + '_other', JSON.stringify({ p_family_id: family }), 'write')).toBeUndefined();
});
