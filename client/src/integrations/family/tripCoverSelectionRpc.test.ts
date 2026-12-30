import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { selectionFixture } from '../../../tests/helpers/tripCoverSelection';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { tripCoverPhotoSelectionQualified } from './tripCoverCommandQualification';
import { createTripCoverPhotoSelectionPort } from './tripCoverSelectionRpc';
import { metadataValueDigest } from './tripMetadataCommandContract';
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  mode: 'write',
  offline: false,
  auth: vi.fn(),
  rpc: vi.fn(),
  verify: vi.fn(),
  client: {} as any,
}));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => s.offline }));
const scope = metadataGolden[0].command.scope;
let context: any;
beforeEach(async () => {
  s.source = 'http://127.0.0.1:58071';
  s.native = false;
  s.mode = 'write';
  s.offline = false;
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: s.source,
    VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
    VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION: 'local-original-v2',
    VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
    VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION: 'local-verified-v1',
  }))
    vi.stubEnv(k, v);
  context = {
    format: 'family.trip-cover-context.v2',
    scope,
    expected_revision: 1,
    cover: { kind: 'none' },
    cover_sha256: await metadataValueDigest({ kind: 'none' }),
    admission: { edit: true, website_controls: false, upload_edge_qualified: false },
  };
  s.auth.mockReset().mockResolvedValue({ user_id: scope.user_id, session_id: scope.session_id });
  s.rpc.mockReset().mockImplementation(async () => ({ data: structuredClone(context), error: null }));
  s.verify.mockReset().mockResolvedValue({ data: selectionFixture(), error: null });
  s.client = { rpc: s.rpc, functions: { invoke: s.verify } };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('verifies once with full current context before and after, without cover save or URL fallback', async () => {
  expect(await createTripCoverPhotoSelectionPort(scope).select('SyntheticPhoto1')).toEqual(selectionFixture());
  expect(s.verify).toHaveBeenCalledOnce();
  expect(s.verify.mock.calls[0][0]).toBe('verify-trip-cover-photo');
  expect(s.verify.mock.calls[0][1].body).toEqual({ trip_id: scope.trip_id, photo_id: 'SyntheticPhoto1' });
  expect(s.rpc).toHaveBeenCalledTimes(2);
  expect(s.rpc.mock.calls.every(([name]) => name === 'get_family_trip_cover_context_v2')).toBe(true);
});
it.each(['missing', 'wrong', 'command', 'people', 'export', 'native', 'hosted', 'offline'])(
  'refuses %s before Auth, context or provider dispatch',
  async (kind) => {
    if (kind === 'missing') vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', '');
    if (kind === 'wrong') vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', 'enabled');
    if (kind === 'command') vi.stubEnv('VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION', '');
    if (kind === 'people') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
    if (kind === 'export') vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'local-preserve-v21');
    if (kind === 'native') s.native = true;
    if (kind === 'hosted') s.source = 'https://hosted.invalid';
    if (kind === 'offline') s.offline = true;
    await expect(createTripCoverPhotoSelectionPort(scope).select('SyntheticPhoto1')).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.verify).not.toHaveBeenCalled();
  }
);
it.each(['trip_id', 'family_id', 'person_id', 'user_id', 'session_id'])(
  'refuses wrong %s before provider dispatch',
  async (key) => {
    context.scope = { ...scope, [key]: id(99) };
    await expect(createTripCoverPhotoSelectionPort(scope).select('SyntheticPhoto1')).rejects.toThrow();
    expect(s.verify).not.toHaveBeenCalled();
  }
);
it('refuses missing edit authority before provider dispatch and never uses a fake Trip ID', async () => {
  context.admission.edit = false;
  await expect(createTripCoverPhotoSelectionPort(scope).select('SyntheticPhoto1')).rejects.toThrow();
  expect(s.verify).not.toHaveBeenCalled();
  s.auth.mockClear();
  await expect(createTripCoverPhotoSelectionPort(scope).select('../download')).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
});
it.each(['source', 'SDK', 'session', 'offline', 'profile', 'owner', 'permission', 'trip', 'family', 'person'])(
  'withholds a late %s result without retry',
  async (kind) => {
    let live = true;
    const port = createTripCoverPhotoSelectionPort(scope);
    s.verify.mockImplementation(async () => {
      if (kind === 'source') s.source = 'https://changed.invalid';
      if (kind === 'SDK') s.client = {};
      if (kind === 'session') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
      if (kind === 'offline') s.offline = true;
      if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', '');
      if (kind === 'owner') live = false;
      if (kind === 'permission') context.admission.edit = false;
      if (kind === 'trip') context.scope = { ...scope, trip_id: id(99) };
      if (kind === 'family') context.scope = { ...scope, family_id: id(99) };
      if (kind === 'person') context.scope = { ...scope, person_id: id(99) };
      return { data: selectionFixture(), error: null };
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!live) throw Error('Owner ended');
          },
        },
        () => port.select('SyntheticPhoto1')
      )
    ).rejects.toThrow();
    expect(s.verify).toHaveBeenCalledOnce();
  }
);
it.each(['reject', 'lost', 'malformed', 'foreign'])('does not retry, save or downgrade on %s', async (kind) => {
  if (kind === 'reject') s.verify.mockResolvedValue({ data: null, error: { code: '42501' } });
  if (kind === 'lost') s.verify.mockRejectedValue(Error('Lost reply'));
  if (kind === 'malformed') s.verify.mockResolvedValue({ data: {}, error: null });
  if (kind === 'foreign') s.verify.mockResolvedValue({ data: { ...selectionFixture(), trip_id: id(99) }, error: null });
  await expect(createTripCoverPhotoSelectionPort(scope).select('SyntheticPhoto1')).rejects.toBeDefined();
  expect(s.verify).toHaveBeenCalledOnce();
  expect(s.rpc.mock.calls.every(([name]) => name === 'get_family_trip_cover_context_v2')).toBe(true);
});
it('uses the installed Functions SDK and exact write-only JSON boundary', async () => {
  const next = vi.fn(async (input: RequestInfo | URL, opts?: RequestInit) => {
    const path = String(input);
    if (path.endsWith('/get_family_trip_cover_context_v2'))
      return new Response(JSON.stringify(context), { headers: { 'content-type': 'application/json' } });
    expect(path).toBe(s.source + '/functions/v1/verify-trip-cover-photo');
    expect(JSON.parse(String(opts?.body))).toEqual({ trip_id: scope.trip_id, photo_id: 'SyntheticPhoto1' });
    return new Response(JSON.stringify(selectionFixture()), { headers: { 'content-type': 'application/json' } });
  });
  s.client = createClient(s.source, 'synthetic-local-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: coreHttpsPlannerPackingFetch(next) },
  });
  expect(await createTripCoverPhotoSelectionPort(scope).select('SyntheticPhoto1')).toEqual(selectionFixture());
  expect(next).toHaveBeenCalledTimes(3);
  const call = coreHttpsPlannerPackingFetch(next),
    url = s.source + '/functions/v1/verify-trip-cover-photo',
    opts = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ trip_id: scope.trip_id, photo_id: 'SyntheticPhoto1' }),
    };
  for (const [path, o] of [
    [url + '?extra=1', opts],
    [url, { ...opts, method: 'GET' }],
    [url, { ...opts, headers: { 'content-type': 'text/plain' } }],
    [
      url,
      {
        ...opts,
        body: JSON.stringify({ trip_id: scope.trip_id, photo_id: 'SyntheticPhoto1', author: { name: 'spoof' } }),
      },
    ],
    [url, { ...opts, body: ' '.repeat(1025) }],
    [s.source + '/rest/v1/rpc/register_family_external_photo_fact_v1', { method: 'POST', body: '{}' }],
  ] as const)
    expect(() => call(path, o)).toThrow();
  s.mode = 'read';
  expect(() => call(url, opts)).toThrow();
  expect(next).toHaveBeenCalledTimes(3);
  vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', '');
  expect(tripCoverPhotoSelectionQualified()).toBe(false);
  expect(() => call(url, opts)).toThrow();
});
