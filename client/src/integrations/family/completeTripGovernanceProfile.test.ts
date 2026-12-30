import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import credited from '../../../../supabase/functions/public-trip/test-fixtures/credited.json';
import policy from '../../../corePrimaryProfiles.json';
import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { completeBookingProfileEnabled } from './completeBookingProfile';
import { completeCostsProfileEnabled } from './completeCostsProfile';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import {
  completeTripGovernanceProfileEnabled,
  tripGovernanceHostedProfileSelected,
} from './completeTripGovernanceProfile';
import { completeTripLifecycleProfileEnabled } from './completeTripLifecycleProfile';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { primaryCoreMode } from './corePrimaryProfile';
import {
  familyTripExternalCoverExportSelected,
  familyTripIdentityExportRequestEnabled,
  familyTripIdentityExportSelected,
  familyTripLinkExportSelected,
  familyTripMetadataExportRequestEnabled,
  familyTripMetadataExportSelected,
} from './familyRemovalExport';
import { guestCopyQualified, guestCopySelected } from './guestCopyQualification';
import {
  newTripCommandsQualified,
  newTripDialogQualified,
  newTripDialogSelected,
  newTripPhotosQualified,
  newTripUploadsQualified,
} from './newTripCommandQualification';
import { photoTrackingExportRequestQualified, photoTrackingExportSelected } from './photoTrackingExportQualification';
import { createPublicTripReader } from './publicTripReader';
import { createFamilyFetch } from './transport';
import {
  tripCoverCommandsV2Qualified,
  tripCoverEditorV2Qualified,
  tripCoverEditorV2Selected,
  tripCoverPhotoSelectionQualified,
  tripCoverUploadsV2Qualified,
} from './tripCoverCommandQualification';
import { tripExternalCoverExportRequestQualified } from './tripExternalCoverExportQualification';
import { tripLifecycleCommandsQualified } from './tripLifecycleQualification';
import { tripLinkExportReadQualified, tripLinkExportRequestQualified } from './tripLinkExportQualification';
import { tripLinkExportFetch } from './tripLinkExportSdkBoundary';
import {
  tripMetadataCommandsQualified,
  tripMetadataEditorQualified,
  tripMetadataEditorSelected,
} from './tripMetadataCommandQualification';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import { tripPeopleReadQualified, tripPeopleReadSelected } from './tripPeopleReadQualification';
import { tripPeopleSavedQualified } from './tripPeopleSavedQualification';
import { tripPlaceSearchQualified } from './tripPlaceSearchQualification';
import {
  tripInvitationExportRequestQualified,
  tripInvitationExportSelected,
  tripSharingCommandsQualified,
  tripSharingEditorSelected,
} from './tripSharingQualification';

const platform = vi.hoisted(() => ({ native: false, offline: false }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => platform.native }));
vi.mock('../../sync/networkMode', async (original) => ({
  ...(await original<typeof import('../../sync/networkMode')>()),
  isEffectivelyOffline: () => platform.offline,
  isEffectivelyOnline: () => !platform.offline,
}));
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
const enabled = [
  completeTripGovernanceProfileEnabled,
  tripPeopleReadQualified,
  tripPeopleCommandsQualified,
  tripPeopleSavedQualified,
  tripPlaceSearchQualified,
  guestCopyQualified,
  newTripCommandsQualified,
  newTripUploadsQualified,
  newTripPhotosQualified,
  newTripDialogQualified,
  tripCoverCommandsV2Qualified,
  tripCoverUploadsV2Qualified,
  tripCoverPhotoSelectionQualified,
  tripCoverEditorV2Qualified,
  tripMetadataCommandsQualified,
  tripMetadataEditorQualified,
  tripLinkExportReadQualified,
  tripLinkExportRequestQualified,
  tripExternalCoverExportRequestQualified,
  photoTrackingExportRequestQualified,
  tripSharingCommandsQualified,
  tripInvitationExportRequestQualified,
  familyTripIdentityExportRequestEnabled,
  familyTripMetadataExportRequestEnabled,
];
const selected = [
  tripGovernanceHostedProfileSelected,
  tripPeopleReadSelected,
  guestCopySelected,
  newTripDialogSelected,
  tripCoverEditorV2Selected,
  tripMetadataEditorSelected,
  photoTrackingExportSelected,
  tripSharingEditorSelected,
  tripInvitationExportSelected,
  familyTripIdentityExportSelected,
  familyTripMetadataExportSelected,
  familyTripLinkExportSelected,
  familyTripExternalCoverExportSelected,
];
const inherited = [
  completeCostsProfileEnabled,
  completePlannerProfileEnabled,
  completeBookingProfileEnabled,
  bookingLifecycleProfileEnabled,
  completeFilesProfileEnabled,
  completeTripLifecycleProfileEnabled,
];
const requests: Array<[string, Record<string, unknown>]> = [
  ['get_family_trip_people_view_v1', { p_trip_id: id(1) }],
  ['list_family_permission_policies', { p_family_id: id(2) }],
  ['get_family_complete_planner_view_v8', { p_trip_id: id(1) }],
  ['get_family_trip_header_context_v1', { p_trip_id: id(1) }],
  ['get_family_trip_cover_context_v2', { p_trip_id: id(1) }],
  ['get_family_trip_guest_context_v1', { p_trip_id: id(1), p_guest_person_id: null }],
  ['get_family_trip_guest_copy_write_context_v3', { p_trip_id: id(1) }],
  ['get_family_new_trip_cover_context_v1', { p_family_id: id(2) }],
  ['get_family_trip_link_context_v1', { p_trip_id: id(1), p_purpose: 'public_read' }],
  ['get_family_trip_invitation_context_v1', { p_token_sha256: 'a'.repeat(64) }],
  ...['identity', 'metadata', 'link', 'external_cover', 'invitation'].map((part): [string, Record<string, unknown>] => [
    `request_family_trip_${part}_export_v1`,
    { p_family_id: id(2) },
  ]),
  ['request_family_photo_tracking_export_v1', { p_family_id: id(2) }],
  ['list_family_export_jobs', { p_family_id: id(2) }],
  ['authorize_family_export_download', { p_family_id: id(2), p_job_id: id(3) }],
];

describe.each([
  [policy.tripGovernanceCandidate, 'https://costs-profile.example.invalid', 'https://costs-production.example.invalid'],
  [
    policy.tripGovernanceProduction,
    'https://costs-production.example.invalid',
    'https://costs-profile.example.invalid',
  ],
])('%s', (profile, site, otherSite) => {
  const configure = (extra: Record<string, string> = {}, origin = site) => {
    for (const [k, v] of Object.entries({
      VITE_DATA_PLANE: 'supabase',
      VITE_SUPABASE_URL: source,
      [policy.field]: profile,
      ...extra,
    }))
      vi.stubEnv(k, v);
    vi.stubGlobal('location', { origin });
  };
  beforeEach(() => {
    platform.native = platform.offline = false;
    configure();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('selects every reviewed trip surface and inherited complete flow without local flags', () => {
    expect(primaryCoreMode()).toBe('write');
    for (const gate of [...enabled, ...selected, ...inherited, tripLifecycleCommandsQualified])
      expect(gate(), gate.name).toBe(true);
  });
  it.each([
    { VITE_SUPABASE_URL: 'http://127.0.0.1:58071' },
    { VITE_SUPABASE_URL: source + '/' },
    { VITE_SUPABASE_URL: source.replace('costs-profile', 'foreign-profile') },
    { VITE_DATA_PLANE: 'nest' },
    { VITE_FAMILY_LOCAL_APP_PROFILE: 'trip-sharing343-v1' },
    { VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1' },
    { VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION: 'local-credited-v2' },
    { VITE_FAMILY_NEW_TRIP_DIALOG_QUALIFICATION: 'local-retained-v1' },
    { VITE_FAMILY_UNREVIEWED_QUALIFICATION: 'anything' },
  ])('refuses mixed/changed configuration before the SDK sends %j', (extra) => {
    configure(extra);
    expect(primaryCoreMode()).toBe('blocked');
    for (const gate of enabled) expect(gate(), gate.name).toBe(false);
    for (const gate of selected) expect(gate(), gate.name).toBe(true);
    const next = vi.fn();
    expect(() =>
      coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/get_family_trip_people_view_v1', {
        method: 'POST',
        body: JSON.stringify({ p_trip_id: id(1) }),
      })
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
  it.each([otherSite, site.replace('https:', 'http:'), site + '/path'])('refuses changed site %s', (origin) => {
    configure({}, origin);
    for (const gate of enabled) expect(gate(), gate.name).toBe(false);
  });
  it('rejects the native app even for inherited complete capabilities', () => {
    platform.native = true;
    expect(primaryCoreMode()).toBe('blocked');
    for (const gate of [...enabled, ...inherited]) expect(gate(), gate.name).toBe(false);
  });
  it.each(requests)('admits only the typed SDK request %s', async (name, body) => {
    const next = vi.fn<typeof fetch>(async () => new Response('{}'));
    await coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/' + name, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    expect(next).toHaveBeenCalledOnce();
  });
  it.each(requests)('blocks malformed SDK arguments for %s before network', (name) => {
    const next = vi.fn();
    expect(() =>
      coreHttpsPlannerPackingFetch(next)(source + '/rest/v1/rpc/' + name, {
        method: 'POST',
        body: JSON.stringify({ unexpected: id(1) }),
      })
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
  it('admits exact export signing and rejects changed signer arguments', async () => {
    const next = vi.fn<typeof fetch>(async () => new Response('{}'));
    const fetcher = coreHttpsPlannerPackingFetch(tripLinkExportFetch(next));
    const url = source + '/functions/v1/get-family-export-download';
    await fetcher(url, { method: 'POST', body: JSON.stringify({ family_id: id(2), job_id: id(3) }) });
    expect(next).toHaveBeenCalledOnce();
    next.mockClear();
    expect(() =>
      fetcher(url, { method: 'POST', body: JSON.stringify({ family_id: id(2), job_id: id(3), extra: true }) })
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
  it('reads only the credited public format without account credentials', async () => {
    const transport = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(credited), {
          headers: {
            'content-type': 'application/json',
            'cache-control': 'private, no-store',
            'x-family-public-response': 'trip',
          },
        })
    );
    const reader = createPublicTripReader('pr1_' + 'A'.repeat(43), () => true, transport);
    expect(await reader.read()).toEqual(credited);
    expect(transport.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    expect(transport.mock.calls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json' });
    reader.retire();
    await expect(reader.read()).rejects.toThrow();
    expect(transport).toHaveBeenCalledOnce();
  });
  it('reads a guest document through the installed frontend and private fetch fences without account credentials', async () => {
    const next = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(credited), {
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
            'x-family-public-response': 'trip',
          },
        })
    );
    const handle = vi.fn();
    const frontend = createFamilyFetch(handle, tripLinkExportFetch(coreHttpsPlannerPackingFetch(next)), site);
    expect(await createPublicTripReader('pr1_' + 'A'.repeat(43), () => true, frontend).read()).toEqual(credited);
    expect(handle).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
    expect(next.mock.calls[0][1]).toMatchObject({
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    expect(next.mock.calls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json' });
  });
  it.each(['cover', 'location'])('admits only the anonymous %s image read contract', async (kind) => {
    const next = vi.fn<typeof fetch>(async () => new Response('{}'));
    await coreHttpsPlannerPackingFetch(next)(source + '/functions/v1/public-trip', {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'media', kind, id: id(1), token: 'pr1_' + 'A'.repeat(43) }),
    });
    expect(next).toHaveBeenCalledOnce();
  });
  it.each([
    'authorization',
    'cookie',
    'apikey',
    'credentials',
    'cache',
    'redirect',
    'referrer',
    'mode',
    'extra',
    'cancel',
    'action',
    'invite',
    'invalid',
    'oversize',
    'query',
    'fragment',
    'foreign',
    'method',
    'request',
    'other-site',
    'changed-profile',
  ])('refuses a public reader %s change before transport', (kind) => {
    const next = vi.fn<typeof fetch>(async () => new Response('{}'));
    let url = source + '/functions/v1/public-trip';
    const init: RequestInit = {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'read', token: 'pr1_' + 'A'.repeat(43) }),
    };
    if (['authorization', 'cookie', 'apikey'].includes(kind))
      init.headers = { 'Content-Type': 'application/json', [kind]: 'retained-private-credential' };
    if (kind === 'credentials') init.credentials = 'include';
    if (kind === 'cache') init.cache = 'force-cache';
    if (kind === 'redirect') init.redirect = 'follow';
    if (kind === 'referrer') init.referrerPolicy = 'unsafe-url';
    if (kind === 'mode') init.mode = 'same-origin';
    if (kind === 'extra')
      init.body = JSON.stringify({ action: 'read', token: 'pr1_' + 'A'.repeat(43), user_id: id(1) });
    if (kind === 'cancel')
      init.body = JSON.stringify({ action: 'read', token: 'pr1_' + 'A'.repeat(43), p_cancel: true });
    if (kind === 'action') init.body = JSON.stringify({ action: 'write', token: 'pr1_' + 'A'.repeat(43) });
    if (kind === 'invite') init.body = JSON.stringify({ action: 'read', token: 'ti1_' + 'A'.repeat(43) });
    if (kind === 'invalid') init.body = '{';
    if (kind === 'oversize') init.body = ' '.repeat(1025);
    if (kind === 'query') url += '?private=1';
    if (kind === 'fragment') url += '#private';
    if (kind === 'foreign') url = 'https://foreign.invalid/functions/v1/public-trip';
    if (kind === 'method') init.method = 'GET';
    if (kind === 'other-site') vi.stubGlobal('location', { origin: otherSite });
    if (kind === 'changed-profile') vi.stubEnv(policy.field, policy.costsProduction);
    expect(() =>
      coreHttpsPlannerPackingFetch(next)(
        kind === 'request' ? new Request(url, { method: 'POST', headers: { authorization: 'private' } }) : url,
        init
      )
    ).toThrow();
    expect(next).not.toHaveBeenCalled();
  });
  it('retires a public response when the hosted profile changes in flight', async () => {
    let deliver!: (r: Response) => void;
    const transport = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          deliver = resolve;
        })
    );
    const reader = createPublicTripReader('pr1_' + 'A'.repeat(43), () => true, transport);
    const pending = reader.read();
    vi.stubEnv(policy.field, policy.costsProduction);
    deliver(
      new Response(JSON.stringify(credited), {
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-family-public-response': 'trip',
        },
      })
    );
    await expect(pending).rejects.toThrow();
    expect(transport).toHaveBeenCalledOnce();
  });
  it.each([
    policy.costsProduction,
    policy.costsCandidate,
    policy.tripLifecycleProduction,
    policy.tripLifecycleCandidate,
    policy.fallback,
  ])('keeps older profile %s from enabling new protocols', (older) => {
    const olderSite =
      older === policy.costsCandidate || older === policy.tripLifecycleCandidate
        ? 'https://costs-profile.example.invalid'
        : 'https://costs-production.example.invalid';
    configure({ [policy.field]: older }, olderSite);
    for (const gate of [...enabled, ...selected]) expect(gate(), gate.name).toBe(false);
    const transport = vi.fn();
    expect(() => createPublicTripReader('pr1_' + 'A'.repeat(43), () => true, transport)).toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
});
