import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { command as newTripCommand } from '../../../../supabase/tests/new_trip_protocol338_corpus.mjs';
import policy from '../../../corePrimaryProfiles.json';
import guest from '../../../tests/fixtures/familyGuestCopy322.json';
import { metadataGolden } from '../../../tests/helpers/tripMetadataCommand';
import { assertWritableSession, hasReadOnlyBuild } from '../../db/readOnlySession';
import { captureWriteSession } from '../../sync/writeSession';
import { completeCostsProfileEnabled } from './completeCostsProfile';
import { completeTripGovernanceProfileEnabled } from './completeTripGovernanceProfile';
import { assertCoreHttpsPlannerPackingRequest, coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { primaryCoreMode } from './corePrimaryProfile';
import { newTripCommandsQualified, newTripDialogQualified } from './newTripCommandQualification';
import { tripGovernanceFallbackQualified, tripGovernanceFallbackSelected } from './tripGovernanceFallbackProfile';
import { tripLinkExportReadQualified, tripLinkExportRequestQualified } from './tripLinkExportQualification';
import { tripLinkExportFetch } from './tripLinkExportSdkBoundary';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { tripInvitationExportRequestQualified, tripSharingCommandsQualified } from './tripSharingQualification';
const platform = vi.hoisted(() => ({ native: false }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => platform.native }));
vi.mock('../../../corePrimaryProfiles.json', async (original) => {
  const { default: actual } = await original<{ default: Record<string, string> }>();
  return {
    default: {
      ...actual,
      originSha256: 'a1540b191966ecfda795d4b45fb8b14bb01b2129ca977afdc8062d365b07c4ad',
      previewSiteSha256: '981b6ce1fae9c1e3cc462f8c90a080651f4368f050473bbf4256685d63329fde',
      productionSiteSha256: 'b9c77cb813ca8d1ea1fa06a1fdfa3c55e1dee40349089d413bb0c0a1572988d6',
    },
  };
});
const source = ['https://costs-profile-fixture', '.supabase', '.co'].join('');
const id = (n: number) => `fc343000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const writerGates = [
  completeCostsProfileEnabled,
  completeTripGovernanceProfileEnabled,
  newTripCommandsQualified,
  newTripDialogQualified,
  tripPeopleCommandsQualified,
  tripSharingCommandsQualified,
  tripLinkExportRequestQualified,
  tripInvitationExportRequestQualified,
];
const coverOriginal = metadataGolden.find((x) => x.command.format === 'family.trip-cover-command.v1');
if (!coverOriginal) throw Error('Reviewed cover fixture required');
const readRequests: Array<[string, unknown]> = [
  ['get_my_auth_bootstrap', {}],
  ['get_my_effective_preferences', { p_family_id: id(2) }],
  ['get_family_complete_planner_view_v8', { p_trip_id: id(1) }],
  ['get_family_trip_people_view_v1', { p_trip_id: id(1) }],
  ['list_family_permission_policies', { p_family_id: id(2) }],
  ['list_family_export_jobs', { p_family_id: id(2) }],
  ['authorize_family_export_download', { p_family_id: id(2), p_job_id: id(3) }],
  ...metadataGolden.map((x): [string, unknown] => [
    x.command.format === 'family.trip-header-command.v1'
      ? 'get_family_trip_header_outcome_v1'
      : 'get_family_trip_cover_outcome_v1',
    { p_command: x.command, p_cancel: false },
  ]),
  ['get_family_trip_guest_copy_outcome_v3', { p_command: guest.records.original.command, p_cancel: false }],
  ['get_family_new_trip_outcome_v1', { p_command: newTripCommand(), p_cancel: false }],
  [
    'get_family_new_trip_cover_outcome_v2',
    {
      p_command: newTripCommand({ kind: 'upload', sha256: 'a'.repeat(64), mime_type: 'image/png', byte_size: 8 }),
      p_cancel: false,
    },
  ],
  [
    'get_family_trip_cover_outcome_v2',
    {
      p_command: {
        ...coverOriginal.command,
        format: 'family.trip-cover-command.v2',
        desired: { kind: 'clear' },
      },
      p_cancel: false,
    },
  ],
  [
    'get_family_trip_guest_outcome_v1',
    {
      p_command: {
        format: 'family.trip-guest-command.v1',
        operation_id: id(6),
        scope: {
          version: 1,
          layer: 'published',
          trip_id: id(1),
          family_id: id(2),
          user_id: id(3),
          person_id: id(4),
          session_id: id(5),
        },
        expected_revision: 1,
        action: 'create',
        guest_person_id: null,
        name: 'Original guest',
        subject_sha256: null,
      },
      p_cancel: false,
    },
  ],
  [
    'get_family_trip_invitation_outcome_v1',
    {
      p_command: {
        format: 'family.trip-invitation-command.v1',
        operation_id: id(6),
        scope: {
          version: 1,
          layer: 'published',
          trip_id: id(1),
          family_id: id(2),
          user_id: id(3),
          person_id: id(4),
          session_id: id(5),
        },
        link_id: id(7),
        token_sha256: 'a'.repeat(64),
        expected_revision: 1,
        subject_sha256: 'b'.repeat(64),
      },
      p_cancel: false,
    },
  ],
];
function configure(site = 'https://costs-production.example.invalid', extra: Record<string, string> = {}) {
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: source,
    [policy.field]: policy.tripGovernanceFallback,
    ...extra,
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal('location', { origin: site });
}
beforeEach(() => {
  platform.native = false;
  configure();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const fetcher = (next: typeof fetch) => tripLinkExportFetch(coreHttpsPlannerPackingFetch(next));
it.each(['https://costs-production.example.invalid', 'https://costs-profile.example.invalid'])(
  'admits a separate recovery reader on %s while all writer capabilities stay closed',
  (site) => {
    configure(site);
    expect(primaryCoreMode()).toBe('read');
    expect(tripGovernanceFallbackSelected()).toBe(true);
    expect(tripGovernanceFallbackQualified()).toBe(true);
    expect(tripLinkExportReadQualified()).toBe(true);
    expect(hasReadOnlyBuild()).toBe(true);
    expect(() => assertWritableSession()).toThrow('paused');
    expect(() => captureWriteSession()).toThrow('paused');
    for (const gate of writerGates) expect(gate(), gate.name).toBe(false);
  }
);
it.each(readRequests)('forwards exact read bytes for %s', async (name, args) => {
  const next = vi.fn<typeof fetch>(async () => new Response('{}'));
  const url = source + '/rest/v1/rpc/' + name,
    init = { method: 'POST', body: JSON.stringify(args) };
  await fetcher(next)(url, init);
  expect(next).toHaveBeenCalledExactlyOnceWith(url, init);
});
it.each(readRequests)('refuses malformed, widened, GET and alternate-route requests for %s', (name, args) => {
  for (const [path, init] of [
    [name, { method: 'POST', body: JSON.stringify({ ...(args as object), unexpected: true }) }],
    [name, { method: 'GET' }],
    [name + '?x=1', { method: 'POST', body: JSON.stringify(args) }],
    [name + '/', { method: 'POST', body: JSON.stringify(args) }],
    [name, { method: 'POST', body: JSON.stringify(args) + ' '.repeat(270337) }],
  ] as const) {
    const next = vi.fn();
    expect(() => fetcher(next)(source + '/rest/v1/rpc/' + path, init)).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
});
it.each(readRequests.filter(([, p]) => p && typeof p === 'object' && 'p_cancel' in p))(
  'refuses cancellation and ambiguous cancel modes for %s',
  (name, args) => {
    for (const p_cancel of [true, null, 'false', 0, undefined]) {
      const next = vi.fn();
      expect(() =>
        fetcher(next)(source + '/rest/v1/rpc/' + name, {
          method: 'POST',
          body: JSON.stringify({ ...(args as object), p_cancel }),
        })
      ).toThrow();
      expect(next).not.toHaveBeenCalled();
    }
  }
);
it.each([
  'create_family_new_trip_v1',
  'save_family_trip_cover_v2',
  'save_family_trip_header_v1',
  'save_family_trip_guest_v1',
  'save_family_trip_owner_v1',
  'accept_family_trip_invitation_v1',
  'copy_family_trip_with_guest_identities_v3',
  'get_family_new_trip_cover_target_v2',
  'get_family_trip_file_selection_current_v1',
  'complete_family_new_trip_cover_v2',
  'request_family_trip_invitation_export_v1',
  'request_family_trip_link_export_v1',
  'request_family_export',
  'execute_family_trip_task_v1',
  'execute_family_trip_file_command_v2',
  'get_unreviewed_outcome_v1',
])('refuses %s through the real installed SDK before dispatch', async (name) => {
  const next = vi.fn();
  const client = createClient(source, 'sb_publishable_fixture_supported_recovery', {
    global: { fetch: fetcher(next) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  expect((await client.rpc(name, { p_command: newTripCommand() })).error).not.toBeNull();
  expect(next).not.toHaveBeenCalled();
});
it.each([
  '/functions/v1/save-new-trip-cover',
  '/functions/v1/save-existing-trip-cover',
  '/functions/v1/verify-trip-cover-photo',
  '/functions/v1/search-unsplash',
  '/storage/v1/object/private/new',
  '/rest/v1/trips',
  '/auth/v1/admin/users',
])('refuses upload/command and GET shortcuts at %s', (path) => {
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const next = vi.fn();
    expect(() => fetcher(next)(source + path, { method, body: '{}' })).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
  if (path.startsWith('/functions/')) {
    const next = vi.fn();
    expect(() => fetcher(next)(source + path)).toThrow();
    expect(next).not.toHaveBeenCalled();
  }
});
it('allows only bounded existing-export signing without requesting a new job', async () => {
  const next = vi.fn<typeof fetch>(async () => new Response('{}'));
  const url = source + '/functions/v1/get-family-export-download';
  await fetcher(next)(url, { method: 'POST', body: JSON.stringify({ family_id: id(2), job_id: id(3) }) });
  expect(next).toHaveBeenCalledOnce();
  next.mockClear();
  for (const body of [{ family_id: id(2), job_id: id(3), extra: true }, { family_id: id(2) }]) {
    expect(() => fetcher(next)(url, { method: 'POST', body: JSON.stringify(body) })).toThrow();
  }
  expect(next).not.toHaveBeenCalled();
});
it.each([
  '/trips/1/family/booking-create',
  '/trips/1/family/booking-create/outcome',
  '/trips/1/family/stay-management/commands',
  '/trips/1/family/packing/commands',
  '/trips/1/family/tasks/commands',
  '/trips/1/copy',
  '/family/collections/1/commands',
])('refuses ordinary application POST %s', (pathname) => {
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).toThrow('paused');
});
it.each([
  '/auth/login',
  '/auth/logout',
  '/auth/mfa/setup',
  '/auth/mfa/enable',
  '/auth/mfa/verify-login',
  '/auth/forgot-password',
  '/auth/reset-password',
])('keeps authentication continuation %s available', (pathname) => {
  expect(() => assertCoreHttpsPlannerPackingRequest({ method: 'POST', pathname })).not.toThrow();
});
describe('profile retirement', () => {
  it.each([
    { VITE_SUPABASE_URL: source + '/' },
    { VITE_SUPABASE_URL: 'http://127.0.0.1:58071' },
    { VITE_FAMILY_LOCAL_APP_PROFILE: 'trip-sharing343-v1' },
    { VITE_FAMILY_ANY_QUALIFICATION: 'yes' },
    { VITE_DATA_PLANE: 'nest' },
  ])('refuses mixed source or qualification %j', (extra) => {
    configure(undefined, extra);
    expect(primaryCoreMode()).toBe('blocked');
    expect(tripGovernanceFallbackQualified()).toBe(false);
    expect(tripLinkExportReadQualified()).toBe(false);
    const next = vi.fn();
    expect(() =>
      fetcher(next)(source + '/rest/v1/rpc/get_my_auth_bootstrap', { method: 'POST', body: '{}' })
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
  it('rejects native and changed website origins', () => {
    platform.native = true;
    expect(tripGovernanceFallbackQualified()).toBe(false);
    platform.native = false;
    configure('https://unreviewed.example.invalid');
    expect(primaryCoreMode()).toBe('blocked');
    expect(tripGovernanceFallbackQualified()).toBe(false);
  });
  it.each([policy.fallback, policy.tripGovernanceCandidate, policy.tripGovernanceProduction, 'unknown'])(
    'does not reinterpret profile %s as recovery admission',
    (value) => {
      configure(undefined, { [policy.field]: value });
      expect(tripGovernanceFallbackQualified()).toBe(false);
      expect(tripGovernanceFallbackSelected()).toBe(false);
    }
  );
});
