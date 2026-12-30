import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ack, command, image, scope } from '../../../../supabase/tests/new_trip_protocol338_corpus.mjs';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { newTripUploadFrame } from './newTripUploadFrame';
import { metadataBytesDigest } from './tripMetadataCommandContract';
const s = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false, mode: 'write' }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
beforeEach(() => {
  s.source = 'http://127.0.0.1:58071';
  s.native = false;
  s.mode = 'write';
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: s.source,
    VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
    VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_NEW_TRIP_UPLOAD_QUALIFICATION: 'local-inspected-v1',
    VITE_FAMILY_NEW_TRIP_EXPORT_QUALIFICATION: 'local-preserve-v23',
  }))
    vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());
it('admits only the exact original command and explicit outcome modes', async () => {
  const next = vi.fn(async () => new Response('{}')),
    f = coreHttpsPlannerPackingFetch(next);
  for (const [name, body] of [
    ['get_family_new_trip_cover_context_v1', { p_family_id: scope.family_id }],
    ['create_family_new_trip_v1', { p_command: command() }],
    ['get_family_new_trip_outcome_v1', { p_command: command(), p_cancel: false }],
    ['get_family_new_trip_outcome_v1', { p_command: command(), p_cancel: true }],
  ])
    await f(s.source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) });
  expect(next).toHaveBeenCalledTimes(4);
});
for (const mode of [
  'people',
  'command',
  'export',
  'native',
  'hosted',
  'blocked',
  'read-create',
  'target',
  'complete',
  'extra',
  'query',
  'GET',
])
  it('blocks ' + mode + ' before network dispatch', () => {
    const next = vi.fn(),
      call = coreHttpsPlannerPackingFetch(next);
    const name = 'create_family_new_trip_v1',
      body: any = { p_command: command() };
    let url = s.source + '/rest/v1/rpc/' + name,
      method = 'POST';
    if (mode === 'people') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
    if (mode === 'command') vi.stubEnv('VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION', '');
    if (mode === 'export') vi.stubEnv('VITE_FAMILY_NEW_TRIP_EXPORT_QUALIFICATION', '');
    if (mode === 'native') s.native = true;
    if (mode === 'hosted') {
      s.source = 'https://other.invalid';
      vi.stubEnv('VITE_SUPABASE_URL', s.source);
      url = s.source + '/rest/v1/rpc/' + name;
    }
    if (mode === 'blocked') s.mode = 'blocked';
    if (mode === 'read-create') s.mode = 'read';
    if (mode === 'target') url = s.source + '/rest/v1/rpc/get_family_new_trip_cover_target_v2';
    if (mode === 'complete') url = s.source + '/rest/v1/rpc/complete_family_new_trip_cover_v2';
    if (mode === 'extra') body.extra = true;
    if (mode === 'query') url += '?x=1';
    if (mode === 'GET') method = 'GET';
    expect(() => call(url, { method, body: JSON.stringify(body) })).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
it('read mode permits inspection but cannot cancel', async () => {
  s.mode = 'read';
  const next = vi.fn(async () => new Response('{}')),
    f = coreHttpsPlannerPackingFetch(next),
    url = s.source + '/rest/v1/rpc/get_family_new_trip_outcome_v1';
  await f(url, { method: 'POST', body: JSON.stringify({ p_command: command(), p_cancel: false }) });
  expect(() => f(url, { method: 'POST', body: JSON.stringify({ p_command: command(), p_cancel: true }) })).toThrow();
  expect(next).toHaveBeenCalledOnce();
});
it('admits only a framed receipt-bound binary upload and no target/completion shortcut', async () => {
  const b = image(),
    c = command({
      kind: 'upload',
      sha256: await metadataBytesDigest(b.buffer),
      mime_type: 'image/png',
      byte_size: b.length,
    }),
    body = await newTripUploadFrame(c, ack(c), b.buffer),
    next = vi.fn(async () => new Response('{}')),
    f = coreHttpsPlannerPackingFetch(next),
    url = s.source + '/functions/v1/save-new-trip-cover';
  await f(url, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/vnd.family.new-trip-cover-upload.v1' },
  });
  expect(next).toHaveBeenCalledOnce();
  for (const opts of [
    { method: 'GET', body },
    { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } },
    {
      method: 'POST',
      body: new Blob([body]),
      headers: { 'Content-Type': 'application/vnd.family.new-trip-cover-upload.v1' },
    },
  ])
    expect(() => f(url, opts)).toThrow();
  vi.stubEnv('VITE_FAMILY_NEW_TRIP_UPLOAD_QUALIFICATION', '');
  expect(() =>
    f(url, { method: 'POST', body, headers: { 'Content-Type': 'application/vnd.family.new-trip-cover-upload.v1' } })
  ).toThrow();
  expect(next).toHaveBeenCalledOnce();
});
it('admits one exact pre-Trip verified-photo metadata request without a Trip or save shortcut', async () => {
  vi.stubEnv('VITE_FAMILY_NEW_TRIP_PHOTO_QUALIFICATION', 'local-verified-v1');
  const next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next);
  await call(s.source + '/functions/v1/verify-new-trip-cover-photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ family_id: scope.family_id, draft_id: scope.person_id, photo_id: 'SyntheticPhoto1' }),
  });
  expect(next).toHaveBeenCalledOnce();
});
it.each(['profile', 'command', 'native', 'hosted', 'read', 'GET', 'query', 'extra', 'type', 'size'] as const)(
  'blocks pre-Trip photo %s before SDK network dispatch',
  (kind) => {
    vi.stubEnv('VITE_FAMILY_NEW_TRIP_PHOTO_QUALIFICATION', 'local-verified-v1');
    if (kind === 'profile') vi.stubEnv('VITE_FAMILY_NEW_TRIP_PHOTO_QUALIFICATION', 'future');
    if (kind === 'command') vi.stubEnv('VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION', '');
    if (kind === 'native') s.native = true;
    if (kind === 'hosted') {
      s.source = 'https://other.invalid';
      vi.stubEnv('VITE_SUPABASE_URL', s.source);
    }
    if (kind === 'read') s.mode = 'read';
    const next = vi.fn(),
      call = coreHttpsPlannerPackingFetch(next),
      body = JSON.stringify({
        family_id: scope.family_id,
        draft_id: scope.person_id,
        photo_id: 'SyntheticPhoto1',
        ...(kind === 'extra' ? { trip_id: scope.person_id } : {}),
      });
    expect(() =>
      call(s.source + '/functions/v1/verify-new-trip-cover-photo' + (kind === 'query' ? '?source=bad' : ''), {
        method: kind === 'GET' ? 'GET' : 'POST',
        headers: { 'Content-Type': kind === 'type' ? 'text/plain' : 'application/json' },
        body: kind === 'size' ? 'x'.repeat(1025) : body,
      })
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
);
