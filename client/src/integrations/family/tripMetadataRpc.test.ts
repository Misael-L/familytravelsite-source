import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { metadataValueDigest, parseTripMetadataCommand } from './tripMetadataCommandContract';
import { createTripMetadataPort } from './tripMetadataRpc';
import { tripMetadataRpcRequest } from './tripMetadataRpcContract';
import { allowsTripMetadataRpc, allowsTripMetadataUpload } from './tripMetadataSdkBoundary';
import {
  METADATA_COVER_UPLOAD_TYPE,
  parseTripMetadataUploadFrame,
  tripMetadataUploadFrame,
} from './tripMetadataUploadFrame';
const s = vi.hoisted(() => ({
  qualified: true,
  offline: false,
  source: 'http://127.0.0.1:58071',
  auth: vi.fn(),
  rpc: vi.fn(),
  upload: vi.fn(),
  client: {} as { rpc: ReturnType<typeof vi.fn>; functions: { invoke: ReturnType<typeof vi.fn> } },
}));
vi.mock('./tripMetadataCommandQualification', () => ({ tripMetadataCommandsQualified: () => s.qualified }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../sync/networkMode', () => ({ isEffectivelyOffline: () => s.offline }));
const g = metadataGolden[0],
  c = g.command,
  identity = { user_id: c.scope.user_id, session_id: c.scope.session_id };
beforeEach(() => {
  s.qualified = true;
  s.offline = false;
  s.source = 'http://127.0.0.1:58071';
  s.auth.mockReset().mockResolvedValue(identity);
  s.rpc.mockReset().mockResolvedValue({ data: g.ack, error: null });
  s.upload.mockReset();
  s.client = { rpc: s.rpc, functions: { invoke: s.upload } };
});
afterEach(() => vi.restoreAllMocks());
it('sends the exact reviewed command once and validates its response', async () => {
  expect(await createTripMetadataPort(c.scope).save(c)).toEqual(g.ack);
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('save_family_trip_header_v1', { p_command: c });
});
it.each(['source', 'SDK', 'profile', 'offline', 'identity'] as const)(
  'blocks %s change before any RPC',
  async (kind) => {
    const p = createTripMetadataPort(c.scope);
    if (kind === 'source') s.source = 'https://other.invalid';
    if (kind === 'SDK') s.client = { rpc: vi.fn(), functions: { invoke: vi.fn() } };
    if (kind === 'profile') s.qualified = false;
    if (kind === 'offline') s.offline = true;
    if (kind === 'identity') s.auth.mockResolvedValue({ ...identity, session_id: id(70) });
    await expect(p.save(c)).rejects.toThrow();
    expect(s.rpc).not.toHaveBeenCalled();
    if (kind !== 'identity') expect(s.auth).not.toHaveBeenCalled();
  }
);
it.each(['trip_id', 'family_id', 'person_id', 'user_id', 'session_id'])('refuses wrong %s before Auth', async (k) => {
  const p = parseTripMetadataCommand({ ...c, scope: { ...c.scope, [k]: id(70) } });
  await expect(createTripMetadataPort(c.scope).save(p)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it('permits successor outcomes but blocks successor send without rebasing', async () => {
  const next = { ...c.scope, session_id: id(72) };
  s.auth.mockResolvedValue({ user_id: next.user_id, session_id: next.session_id });
  const value = {
    format: 'family.trip-header-outcome.v1',
    operation_id: c.operation_id,
    current_scope: next,
    status: 'committed',
    acknowledgement: g.ack,
  };
  s.rpc.mockResolvedValue({ data: value, error: null });
  const p = createTripMetadataPort(next);
  await expect(p.save(c)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(await p.outcome(c, false)).toEqual(value);
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('get_family_trip_header_outcome_v1', { p_command: c, p_cancel: false });
});
it.each(['source', 'SDK', 'profile', 'identity', 'offline'])('blocks %s drift while authenticating', async (kind) => {
  s.auth.mockImplementationOnce(async () => {
    if (kind === 'source') s.source = 'https://other.invalid';
    if (kind === 'SDK') s.client = { rpc: vi.fn(), functions: { invoke: vi.fn() } };
    if (kind === 'profile') s.qualified = false;
    if (kind === 'offline') s.offline = true;
    return kind === 'identity' ? { ...identity, session_id: id(73) } : identity;
  });
  await expect(createTripMetadataPort(c.scope).save(c)).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(['identity', 'source', 'owner'])('refuses late %s change after a real send', async (kind) => {
  let live = true;
  s.rpc.mockImplementation(async () => {
    if (kind === 'identity') s.auth.mockResolvedValue({ ...identity, session_id: id(74) });
    if (kind === 'source') s.source = 'https://other.invalid';
    if (kind === 'owner') live = false;
    return { data: g.ack, error: null };
  });
  await expect(
    withFamilyOperationContext(
      {
        assertCurrent() {
          if (!live) throw Error('Owner ended');
        },
      },
      () => createTripMetadataPort(c.scope).save(c)
    )
  ).rejects.toThrow();
  expect(s.rpc).toHaveBeenCalledOnce();
});
it.each(['reject', 'throw', 'malformed'])('does not retry or fall back on %s', async (kind) => {
  if (kind === 'reject') s.rpc.mockResolvedValue({ data: null, error: { code: '42501' } });
  if (kind === 'throw') s.rpc.mockRejectedValue(Error('Lost reply'));
  if (kind === 'malformed') s.rpc.mockResolvedValue({ data: {}, error: null });
  await expect(createTripMetadataPort(c.scope).save(c)).rejects.toBeDefined();
  expect(s.rpc).toHaveBeenCalledOnce();
});
it.each([{}, null, { p_cancel: null }, { p_cancel: 'false' }])(
  'requires exact explicit cancellation mode %#',
  (change) =>
    expect(() => tripMetadataRpcRequest('get_family_trip_header_outcome_v1', { p_command: c, ...change })).toThrow()
);
it('does not admit internal upload targets, mixed domains or extra RPC arguments', () => {
  for (const [name, args] of [
    ['get_family_trip_cover_upload_target_v1', { p_command: c }],
    ['save_family_trip_cover_v1', { p_command: c }],
    ['save_family_trip_header_v1', { p_command: c, extra: true }],
  ] as const)
    expect(() => tripMetadataRpcRequest(name, args)).toThrow();
  expect(allowsTripMetadataRpc('save_family_trip_header_v1', JSON.stringify({ p_command: c }), true)).toBe(true);
  s.qualified = false;
  expect(allowsTripMetadataRpc('save_family_trip_header_v1', JSON.stringify({ p_command: c }), true)).toBe(false);
});
const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const uploadCommand = async () =>
  parseTripMetadataCommand({
    format: 'family.trip-cover-command.v1',
    operation_id: id(90),
    scope: c.scope,
    expected_revision: 1,
    cover_sha256: await metadataValueDigest({ kind: 'none' }),
    desired: {
      kind: 'upload',
      sha256: await metadataValueDigest('unused'),
      mime_type: 'image/png',
      byte_size: image.length,
    },
  });
it('frames exact reviewed bytes and admits only the fixed typed upload endpoint', async () => {
  const base = await uploadCommand();
  if (base.format !== 'family.trip-cover-command.v1') throw Error('Cover required');
  const digest = await crypto.subtle.digest('SHA-256', image);
  const sha = [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, '0')).join('');
  const p = parseTripMetadataCommand({ ...base, desired: { ...base.desired, sha256: sha } });
  const wire = await tripMetadataUploadFrame(p, image.buffer);
  expect(parseTripMetadataUploadFrame(wire)).toEqual(p);
  expect(new Uint8Array(wire).slice(-image.length)).toEqual(image);
  const headers = { 'content-type': METADATA_COVER_UPLOAD_TYPE };
  expect(allowsTripMetadataUpload(wire, headers)).toBe(true);
  expect(allowsTripMetadataUpload(wire, { 'content-type': 'application/octet-stream' })).toBe(false);
  expect(allowsTripMetadataUpload(new Uint8Array(wire), headers)).toBe(false);
  expect(() => tripMetadataRpcRequest('save_family_trip_cover_v1', { p_command: p })).toThrow();
  const wrong = wire.slice(0);
  new DataView(wrong).setUint32(0, 32769);
  expect(allowsTripMetadataUpload(wrong, headers)).toBe(false);
  await expect(createTripMetadataPort(c.scope).upload(p, new ArrayBuffer(1))).rejects.toThrow();
  expect(s.upload).not.toHaveBeenCalled();
});
it('does not send an upload after the captured host expires during byte hashing', async () => {
  const base = await uploadCommand();
  if (base.format !== 'family.trip-cover-command.v1') throw Error('Cover required');
  const h = await crypto.subtle.digest('SHA-256', image);
  const sha = [...new Uint8Array(h)].map((v) => v.toString(16).padStart(2, '0')).join('');
  const p = parseTripMetadataCommand({ ...base, desired: { ...base.desired, sha256: sha } });
  let live = true;
  const real = crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
    const out = await real(...args);
    live = false;
    return out;
  });
  await expect(
    withFamilyOperationContext(
      {
        assertCurrent() {
          if (!live) throw Error('Owner expired');
        },
      },
      () => createTripMetadataPort(c.scope).upload(p, image.buffer)
    )
  ).rejects.toThrow();
  expect(s.upload).not.toHaveBeenCalled();
});

it('does not treat a cancellation receipt as a successful save', async () => {
  s.rpc.mockResolvedValue({
    data: { ...g.ack, status: 'cancelled', changed: null, revision_after: null },
    error: null,
  });
  await expect(createTripMetadataPort(c.scope).save(c)).rejects.toThrow();
  expect(s.rpc).toHaveBeenCalledOnce();
});

it('refuses a header passed to the upload port before Auth or network work', async () => {
  await expect(createTripMetadataPort(c.scope).upload(c, image.buffer)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.upload).not.toHaveBeenCalled();
});
