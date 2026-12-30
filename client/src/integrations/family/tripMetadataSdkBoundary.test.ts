import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { metadataBytesDigest, metadataValueDigest, parseTripMetadataCommand } from './tripMetadataCommandContract';
import { tripMetadataCommandsQualified } from './tripMetadataCommandQualification';
import { METADATA_COVER_UPLOAD_TYPE, tripMetadataUploadFrame } from './tripMetadataUploadFrame';
const state = vi.hoisted(() => ({ native: false, source: 'http://127.0.0.1:58071', mode: 'write' as string }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => state.mode }));
beforeEach(() => {
  state.native = false;
  state.mode = 'write';
  state.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_SUPABASE_URL', state.source);
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION', 'local-preserve-v20');
});
afterEach(() => vi.unstubAllEnvs());
it('admits only the explicit local metadata qualification', () => expect(tripMetadataCommandsQualified()).toBe(true));
it.each(['read', 'commands', 'export', 'native', 'hosted'])('keeps %s mismatch closed', (kind) => {
  if (kind === 'read') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
  if (kind === 'commands') vi.stubEnv('VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION', 'enabled');
  if (kind === 'export') vi.stubEnv('VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION', 'local-preserve-v19');
  if (kind === 'native') state.native = true;
  if (kind === 'hosted') state.source = 'https://hosted.invalid';
  expect(tripMetadataCommandsQualified()).toBe(false);
});
it('passes only exact metadata RPC args through the real SDK boundary', async () => {
  const next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next),
    c = metadataGolden[0].command;
  await call(state.source + '/rest/v1/rpc/save_family_trip_header_v1', {
    method: 'POST',
    body: JSON.stringify({ p_command: c }),
  });
  expect(next).toHaveBeenCalledOnce();
  for (const [path, body] of [
    ['save_family_trip_header_v1', { p_command: c, extra: true }],
    ['save_family_trip_cover_v1', { p_command: c }],
    ['get_family_trip_header_outcome_v1', { p_command: c }],
    ['get_family_trip_cover_upload_target_v1', { p_command: c }],
  ] as const)
    expect(() => call(state.source + '/rest/v1/rpc/' + path, { method: 'POST', body: JSON.stringify(body) })).toThrow();
  vi.stubEnv('VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION', '');
  expect(() =>
    call(state.source + '/rest/v1/rpc/save_family_trip_header_v1', {
      method: 'POST',
      body: JSON.stringify({ p_command: c }),
    })
  ).toThrow();
  expect(next).toHaveBeenCalledOnce();
});
it('admits only the bounded typed binary upload on the fixed Edge path', async () => {
  const c = metadataGolden[0].command,
    b = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const p = parseTripMetadataCommand({
    format: 'family.trip-cover-command.v1',
    operation_id: c.operation_id,
    scope: c.scope,
    expected_revision: 1,
    cover_sha256: await metadataValueDigest({ kind: 'none' }),
    desired: {
      kind: 'upload',
      sha256: await metadataBytesDigest(b.buffer),
      mime_type: 'image/png',
      byte_size: b.length,
    },
  });
  const wire = await tripMetadataUploadFrame(p, b.buffer),
    next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next),
    url = state.source + '/functions/v1/save-existing-trip-cover',
    opts = { method: 'POST', headers: { 'Content-Type': METADATA_COVER_UPLOAD_TYPE }, body: wire };
  await call(url, opts);
  expect(next).toHaveBeenCalledOnce();
  expect(() => call(url + '?extra=1', opts)).toThrow();
  expect(() => call(url, { ...opts, body: JSON.stringify(p) })).toThrow();
  expect(() => call(url, { ...opts, headers: { 'Content-Type': 'image/png' } })).toThrow();
  state.mode = 'read';
  expect(() => call(url, opts)).toThrow();
  expect(next).toHaveBeenCalledOnce();
});

it('read mode permits metadata inspection but refuses save and cancellation', async () => {
  state.mode = 'read';
  const next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next),
    c = metadataGolden[0].command;
  await call(state.source + '/rest/v1/rpc/get_family_trip_header_context_v1', {
    method: 'POST',
    body: JSON.stringify({ p_trip_id: c.scope.trip_id }),
  });
  await call(state.source + '/rest/v1/rpc/get_family_trip_header_outcome_v1', {
    method: 'POST',
    body: JSON.stringify({ p_command: c, p_cancel: false }),
  });
  expect(() =>
    call(state.source + '/rest/v1/rpc/get_family_trip_header_outcome_v1', {
      method: 'POST',
      body: JSON.stringify({ p_command: c, p_cancel: true }),
    })
  ).toThrow();
  expect(() =>
    call(state.source + '/rest/v1/rpc/save_family_trip_header_v1', {
      method: 'POST',
      body: JSON.stringify({ p_command: c }),
    })
  ).toThrow();
  expect(next).toHaveBeenCalledTimes(2);
});
