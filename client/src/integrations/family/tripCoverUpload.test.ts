import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createClient } from '@supabase/supabase-js';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { parseTripCoverCommandV2 } from './tripCoverCommandContract';
import { tripCoverUploadsV2Qualified } from './tripCoverCommandQualification';
import { createTripCoverPortV2 } from './tripCoverRpc';
import {
  COVER_UPLOAD_TYPE_V2,
  parseTripCoverUploadFrameV2,
  parseTripCoverUploadReceiptV2,
  tripCoverUploadFrameV2,
} from './tripCoverUploadFrame';
import { metadataBytesDigest, parseTripMetadataCommand } from './tripMetadataCommandContract';
import { parseTripMetadataUploadFrame, tripMetadataUploadFrame } from './tripMetadataUploadFrame';
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  mode: 'write',
  offline: false,
  auth: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  client: {} as any,
}));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => s.offline }));
const scope = metadataGolden[0].command.scope,
  image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 4, 5]);
let c: ReturnType<typeof parseTripCoverCommandV2>, receipt: any;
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
    VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION: 'local-inspected-v2',
  }))
    vi.stubEnv(k, v);
  c = parseTripCoverCommandV2({
    format: 'family.trip-cover-command.v2',
    scope,
    operation_id: id(90),
    expected_revision: 4,
    cover_sha256: 'a'.repeat(64),
    desired: {
      kind: 'upload',
      sha256: await metadataBytesDigest(image.buffer),
      mime_type: 'image/png',
      byte_size: image.length,
    },
  });
  receipt = {
    format: 'family.trip-cover-upload-response.v2',
    status: 'committed',
    read_current_required: true,
    acknowledgement: {
      format: 'family.trip-cover-ack.v2',
      operation_id: c.operation_id,
      trip_id: scope.trip_id,
      status: 'committed',
      changed: true,
      revision_before: 4,
      revision_after: 5,
      file_id: id(91),
      fact_id: null,
      original_session_id: scope.session_id,
      read_current_required: true,
    },
  };
  s.auth.mockReset().mockResolvedValue({ user_id: scope.user_id, session_id: scope.session_id });
  s.rpc.mockReset();
  s.upload.mockReset().mockResolvedValue({ data: receipt, error: null });
  s.client = { rpc: s.rpc, functions: { invoke: s.upload } };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('frames exact copied bytes and keeps both original grammars distinct', async () => {
  const bytes = image.slice(),
    promise = tripCoverUploadFrameV2(c, bytes.buffer);
  bytes.fill(0);
  const frame = await promise;
  expect(parseTripCoverUploadFrameV2(frame)).toEqual(c);
  expect(new Uint8Array(frame).slice(-image.length)).toEqual(image);
  expect(() => parseTripMetadataUploadFrame(frame)).toThrow();
  const old = await tripMetadataUploadFrame(
    parseTripMetadataCommand({ ...c, format: 'family.trip-cover-command.v1' }),
    image.buffer
  );
  expect(() => parseTripCoverUploadFrameV2(old)).toThrow();
  await expect(tripCoverUploadFrameV2(c, new ArrayBuffer(1))).rejects.toThrow();
  const bad = frame.slice(0);
  new DataView(bad).setUint32(0, 32769);
  expect(() => parseTripCoverUploadFrameV2(bad)).toThrow();
  expect(() => parseTripCoverUploadFrameV2(frame.slice(0, -1))).toThrow();
});
it('uses only the inspected Edge once with the immutable original, never direct upload SQL', async () => {
  const bytes = image.slice(),
    promise = createTripCoverPortV2(scope).upload(c, bytes.buffer);
  bytes.fill(0);
  expect(await promise).toEqual(receipt.acknowledgement);
  expect(s.upload).toHaveBeenCalledOnce();
  const [name, opts] = s.upload.mock.calls[0];
  expect(name).toBe('save-existing-trip-cover');
  expect(opts.headers['Content-Type']).toBe(COVER_UPLOAD_TYPE_V2);
  expect(parseTripCoverUploadFrameV2(opts.body)).toEqual(c);
  expect(new Uint8Array(opts.body).slice(-image.length)).toEqual(image);
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(['missing', 'wrong', 'command', 'people', 'export', 'native', 'hosted'])(
  'refuses %s admission before Auth or HTTP',
  async (kind) => {
    if (kind === 'missing') vi.stubEnv('VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION', '');
    if (kind === 'wrong') vi.stubEnv('VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION', 'enabled');
    if (kind === 'command') vi.stubEnv('VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION', '');
    if (kind === 'people') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
    if (kind === 'export') vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'local-preserve-v21');
    if (kind === 'native') s.native = true;
    if (kind === 'hosted') s.source = 'https://hosted.invalid';
    expect(tripCoverUploadsV2Qualified()).toBe(false);
    await expect(createTripCoverPortV2(scope).upload(c, image.buffer)).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.upload).not.toHaveBeenCalled();
  }
);
it.each(['owner', 'source', 'SDK', 'profile', 'offline', 'session'])(
  'refuses %s change across hashing/authentication before binary dispatch',
  async (kind) => {
    let current = true;
    const real = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
      const hash = await real(...args);
      if (kind === 'owner') current = false;
      if (kind === 'source') s.source = 'https://changed.invalid';
      if (kind === 'SDK') s.client = {};
      if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION', '');
      if (kind === 'offline') s.offline = true;
      if (kind === 'session') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
      return hash;
    });
    await expect(
      withFamilyOperationContext(
        {
          assertCurrent() {
            if (!current) throw Error('Expired owner');
          },
        },
        () => createTripCoverPortV2(scope).upload(c, image.buffer)
      )
    ).rejects.toThrow();
    expect(s.upload).not.toHaveBeenCalled();
  }
);
it.each(['lost', 'receipt', 'source', 'SDK', 'profile', 'offline', 'session'])(
  'preserves uncertainty after %s reply without retry',
  async (kind) => {
    s.upload.mockImplementation(async () => {
      if (kind === 'lost') throw Error('Lost reply');
      if (kind === 'source') s.source = 'https://changed.invalid';
      if (kind === 'SDK') s.client = {};
      if (kind === 'profile') vi.stubEnv('VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION', '');
      if (kind === 'offline') s.offline = true;
      if (kind === 'session') s.auth.mockResolvedValue({ user_id: scope.user_id, session_id: id(99) });
      return {
        data: kind === 'receipt' ? { ...receipt, format: 'family.trip-cover-upload-response.v1' } : receipt,
        error: null,
      };
    });
    await expect(createTripCoverPortV2(scope).upload(c, image.buffer)).rejects.toThrow();
    expect(s.upload).toHaveBeenCalledOnce();
    expect(s.rpc).not.toHaveBeenCalled();
  }
);
it('rejects a successor session as an upload retry before authentication', async () => {
  const current = { ...scope, session_id: id(98) };
  await expect(createTripCoverPortV2(current).upload(c, image.buffer)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.upload).not.toHaveBeenCalled();
});
it('requires the exact upload receipt with no provider fact or foreign file acknowledgement', async () => {
  for (const alter of [
    (r: any) => (r.acknowledgement.fact_id = id(99)),
    (r: any) => (r.acknowledgement.file_id = null),
    (r: any) => (r.acknowledgement.operation_id = id(99)),
    (r: any) => (r.extra = true),
    (r: any) => (r.read_current_required = false),
  ]) {
    const bad = structuredClone(receipt);
    alter(bad);
    await expect(parseTripCoverUploadReceiptV2(bad, c)).rejects.toThrow();
  }
});
it('admits only the exact typed binary frame on the fixed write-only path', async () => {
  const wire = await tripCoverUploadFrameV2(c, image.buffer),
    next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next),
    url = s.source + '/functions/v1/save-existing-trip-cover',
    opts = { method: 'POST', headers: { 'Content-Type': COVER_UPLOAD_TYPE_V2 }, body: wire };
  await call(url, opts);
  expect(next).toHaveBeenCalledOnce();
  for (const [path, o] of [
    [url + '?extra=1', opts],
    [url, { ...opts, method: 'GET' }],
    [url, { ...opts, body: JSON.stringify(c) }],
    [url, { ...opts, headers: { 'Content-Type': 'application/vnd.family.trip-cover-upload.v1' } }],
    [s.source + '/rest/v1/rpc/save_family_trip_cover_v2', { method: 'POST', body: JSON.stringify({ p_command: c }) }],
    [
      s.source + '/rest/v1/rpc/get_family_trip_cover_upload_target_v2',
      { method: 'POST', body: JSON.stringify({ p_command: c }) },
    ],
  ] as const)
    expect(() => call(path, o)).toThrow();
  s.mode = 'read';
  expect(() => call(url, opts)).toThrow();
  expect(next).toHaveBeenCalledOnce();
});

it('sends the binary frame through the actual installed Functions SDK and primary guard', async () => {
  const next = vi.fn(async (_input: RequestInfo | URL, opts?: RequestInit) => {
    expect(parseTripCoverUploadFrameV2(opts?.body)).toEqual(c);
    return new Response(JSON.stringify(receipt), { headers: { 'content-type': 'application/json' } });
  });
  const sdk = createClient(s.source, 'synthetic-local-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: coreHttpsPlannerPackingFetch(next) },
  });
  s.client = sdk;
  expect(await createTripCoverPortV2(scope).upload(c, image.buffer)).toEqual(receipt.acknowledgement);
  expect(next).toHaveBeenCalledOnce();
});

it('accepts genuine cross-realm retained bytes and refuses forged buffer objects', async () => {
  const foreign = runInNewContext('new Uint8Array(' + JSON.stringify(Array.from(image)) + ').buffer');
  expect(foreign instanceof ArrayBuffer).toBe(false);
  Object.defineProperty(foreign, 'slice', {
    value: () => {
      throw Error('Do not call caller hooks');
    },
  });
  expect(await createTripCoverPortV2(scope).upload(c, foreign)).toEqual(receipt.acknowledgement);
  const fake = { [Symbol.toStringTag]: 'ArrayBuffer', byteLength: image.length, slice: () => image.buffer };
  expect(() => createTripCoverPortV2(scope).upload(c, fake as unknown as ArrayBuffer)).toThrow();
  expect(s.upload).toHaveBeenCalledOnce();
});
