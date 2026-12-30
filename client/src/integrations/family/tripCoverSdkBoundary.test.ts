import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { metadataId as id, metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { parseTripCoverCommandV2 } from './tripCoverCommandContract';
import { tripCoverCommandsV2Qualified } from './tripCoverCommandQualification';
const s = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false, mode: 'write' as string }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
const scope = metadataGolden[0].command.scope,
  c = parseTripCoverCommandV2({
    format: 'family.trip-cover-command.v2',
    operation_id: id(50),
    scope,
    expected_revision: 4,
    cover_sha256: 'a'.repeat(64),
    desired: { kind: 'external', fact_id: id(51), fact_sha256: 'b'.repeat(64) },
  });
beforeEach(() => {
  s.source = 'http://127.0.0.1:58071';
  s.native = false;
  s.mode = 'write';
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: s.source,
    VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
    VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION: 'local-original-v2',
    VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
  }))
    vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());
it('admits exact v2 context/save/outcome bodies through the installed primary guard', async () => {
  expect(tripCoverCommandsV2Qualified()).toBe(true);
  const next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next);
  for (const [name, body] of [
    ['get_family_trip_cover_context_v2', { p_trip_id: scope.trip_id }],
    ['save_family_trip_cover_v2', { p_command: c }],
    ['get_family_trip_cover_outcome_v2', { p_command: c, p_cancel: false }],
    ['get_family_trip_cover_outcome_v2', { p_command: c, p_cancel: true }],
  ])
    await call(s.source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) });
  expect(next).toHaveBeenCalledTimes(4);
});
it.each(['people', 'command', 'export', 'native', 'hosted', 'blocked'])('keeps %s mismatch closed', (kind) => {
  if (kind === 'people') vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', '');
  if (kind === 'command') vi.stubEnv('VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION', 'wrong');
  if (kind === 'export') vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'local-preserve-v21');
  if (kind === 'native') s.native = true;
  if (kind === 'hosted') {
    s.source = 'https://other.invalid';
    vi.stubEnv('VITE_SUPABASE_URL', s.source);
  }
  if (kind === 'blocked') s.mode = 'blocked';
  const next = vi.fn(),
    call = coreHttpsPlannerPackingFetch(next);
  expect(() =>
    call(s.source + '/rest/v1/rpc/save_family_trip_cover_v2', {
      method: 'POST',
      body: JSON.stringify({ p_command: c }),
    })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it('read mode allows observation and outcome discovery but cannot save or cancel', async () => {
  s.mode = 'read';
  const next = vi.fn(async () => new Response('{}')),
    call = coreHttpsPlannerPackingFetch(next);
  await call(s.source + '/rest/v1/rpc/get_family_trip_cover_context_v2', {
    method: 'POST',
    body: JSON.stringify({ p_trip_id: scope.trip_id }),
  });
  await call(s.source + '/rest/v1/rpc/get_family_trip_cover_outcome_v2', {
    method: 'POST',
    body: JSON.stringify({ p_command: c, p_cancel: false }),
  });
  for (const [name, body] of [
    ['save_family_trip_cover_v2', { p_command: c }],
    ['get_family_trip_cover_outcome_v2', { p_command: c, p_cancel: true }],
  ])
    expect(() => call(s.source + '/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(body) })).toThrow();
  expect(next).toHaveBeenCalledTimes(2);
});
it.each([
  'target',
  'v1',
  'extra',
  'query',
  'method',
  'missing-cancel',
  'null-cancel',
  'large',
  'direct-upload',
  'suffix',
])('blocks %s before network dispatch', (kind) => {
  const body: any = { p_command: c };
  let name = 'save_family_trip_cover_v2',
    method = 'POST';
  if (kind === 'target') name = 'get_family_trip_cover_upload_target_v2';
  if (kind === 'v1') body.p_command = { ...c, format: 'family.trip-cover-command.v1' };
  if (kind === 'extra') body.extra = true;
  if (kind === 'query') name += '?extra=1';
  if (kind === 'method') method = 'GET';
  if (kind === 'missing-cancel') name = 'get_family_trip_cover_outcome_v2';
  if (kind === 'null-cancel') {
    name = 'get_family_trip_cover_outcome_v2';
    body.p_cancel = null;
  }
  if (kind === 'direct-upload')
    body.p_command = {
      ...c,
      desired: { kind: 'upload', sha256: 'c'.repeat(64), mime_type: 'image/png', byte_size: 8 },
    };
  if (kind === 'suffix') name += '_other';
  const next = vi.fn(),
    call = coreHttpsPlannerPackingFetch(next);
  expect(() =>
    call(s.source + '/rest/v1/rpc/' + name, {
      method,
      body: kind === 'large' ? ' '.repeat(65537) : JSON.stringify(body),
    })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
