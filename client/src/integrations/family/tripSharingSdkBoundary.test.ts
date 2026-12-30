import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import * as primary from './corePrimaryProfile';
import { allowsTripSharingRpc } from './tripSharingSdkBoundary';
const state = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', native: false }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => state.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => state.native }));
const id = (n: number) => `af343000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = {
  version: 1,
  layer: 'published',
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const invitation = {
  format: 'family.trip-invitation-command.v1',
  operation_id: id(6),
  scope,
  link_id: id(7),
  token_sha256: 'a'.repeat(64),
  expected_revision: 1,
  subject_sha256: 'b'.repeat(64),
};
const link = {
  format: 'family.trip-link-command.v1',
  operation_id: id(6),
  scope,
  expected_trip_revision: 1,
  expected_link_revision: 0,
  purpose: 'trip_invite',
  desired: {
    kind: 'issue',
    link_id: id(7),
    token_sha256: 'a'.repeat(64),
    expires_at: '2026-12-25T00:00:00.000Z',
    permissions: null,
  },
};
const requests = [
  ['get_family_trip_link_context_v1', { p_trip_id: id(1), p_purpose: 'trip_invite' }],
  ['save_family_trip_link_v1', { p_command: link }],
  ['get_family_trip_link_outcome_v1', { p_command: link, p_cancel: false }],
  ['get_family_trip_invitation_context_v1', { p_token_sha256: 'a'.repeat(64) }],
  ['accept_family_trip_invitation_v1', { p_command: invitation }],
  ['get_family_trip_invitation_outcome_v1', { p_command: invitation, p_cancel: false }],
] as const;
beforeEach(() => {
  state.source = 'http://127.0.0.1:58071';
  state.native = false;
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: state.source,
    VITE_FAMILY_CORE_WRITER_PROFILE: '',
    VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
    VITE_FAMILY_TRIP_SHARING_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION: 'local-preserve-v25',
  }))
    vi.stubEnv(k, v);
  vi.spyOn(primary, 'primaryCoreMode').mockReturnValue('write');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it.each(requests)('admits only the exact qualified %s request', (name, body) => {
  expect(allowsTripSharingRpc(name, JSON.stringify(body), 'write')).toBe(true);
});
it.each(requests)('primary read cannot become an unauthorised %s writer', (name, body) => {
  const mutable = name.startsWith('save_') || name.startsWith('accept_');
  expect(allowsTripSharingRpc(name, JSON.stringify(body), 'read')).toBe(!mutable);
  expect(allowsTripSharingRpc(name, JSON.stringify(body), 'blocked')).toBe(false);
});
it('explicit cancellation requires writer mode for both dialects', () => {
  for (const [name, body] of requests.filter(([n]) => n.includes('outcome'))) {
    expect(allowsTripSharingRpc(name, JSON.stringify({ ...body, p_cancel: true }), 'read')).toBe(false);
    expect(allowsTripSharingRpc(name, JSON.stringify({ ...body, p_cancel: true }), 'write')).toBe(true);
  }
});
it.each([
  'flag',
  'export-flag',
  'native',
  'hosted',
  'query',
  'fragment',
  'GET',
  'extra',
  'malformed',
  'oversized',
  'bare-token',
  'cross-dialect',
])('refuses %s before any network', (kind) => {
  let name = 'accept_family_trip_invitation_v1',
    body = JSON.stringify({ p_command: invitation }),
    suffix = '',
    method = 'POST';
  if (kind === 'flag') vi.stubEnv('VITE_FAMILY_TRIP_SHARING_QUALIFICATION', 'wrong');
  if (kind === 'export-flag') vi.stubEnv('VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION', 'wrong');
  if (kind === 'native') state.native = true;
  if (kind === 'hosted') state.source = 'https://fixture.invalid';
  if (kind === 'query') suffix = '?x=1';
  if (kind === 'fragment') suffix = '#x';
  if (kind === 'GET') method = 'GET';
  if (kind === 'extra') body = JSON.stringify({ p_command: invitation, allow: true });
  if (kind === 'malformed') body = '[]';
  if (kind === 'oversized') body = ' '.repeat(16385);
  if (kind === 'bare-token') {
    name = 'get_family_trip_invitation_context_v1';
    body = JSON.stringify({ p_token_sha256: 'ti1_secret' });
  }
  if (kind === 'cross-dialect') body = JSON.stringify({ p_command: link });
  const next = vi.fn<typeof fetch>();
  expect(() =>
    coreHttpsPlannerPackingFetch(next)(state.source + '/rest/v1/rpc/' + name + suffix, { method, body })
  ).toThrow();
  expect(next).not.toHaveBeenCalled();
});
it('does not widen a sharing name prefix or allow direct private-table access', () => {
  const next = vi.fn<typeof fetch>();
  for (const path of ['/rest/v1/rpc/accept_family_trip_invitation_v1_other', '/rest/v1/trip_invitation_acceptances_v1'])
    expect(() => coreHttpsPlannerPackingFetch(next)(state.source + path, { method: 'POST', body: '{}' })).toThrow();
  expect(next).not.toHaveBeenCalled();
});
