import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { createClient } from '@supabase/supabase-js';
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import metadata from '../../../tests/fixtures/familyTripMetadataExport326.json';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { downloadFamilyTripInvitationExport, requestFamilyTripInvitationExport } from './familyRemovalExport';
import { NEW_TRIP_EXPORT_POLICY, NEW_TRIP_EXPORT_TABLES } from './newTripExportLayer';
import { PHOTO_TRACKING_EXPORT_POLICY, PHOTO_TRACKING_EXPORT_TABLES } from './photoTrackingExportLayer';
import { EXTERNAL_COVER_EXPORT_POLICY, EXTERNAL_COVER_EXPORT_TABLES } from './tripExternalCoverExportLayer';
import { tripGovernanceFallbackQualified } from './tripGovernanceFallbackProfile';
import { TRIP_INVITATION_EXPORT_POLICY, TRIP_INVITATION_EXPORT_TABLES } from './tripInvitationExport';
import { TRIP_LINK_EXPORT_POLICY, TRIP_LINK_EXPORT_TABLES } from './tripLinkExport';
import { tripLinkExportFetch } from './tripLinkExportSdkBoundary';
const state = vi.hoisted(() => ({ client: null as ReturnType<typeof createClient> | null, auth: vi.fn() }));
const source = ['https://costs-profile-fixture', '.supabase', '.co'].join('');
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => state.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => state.auth() }));
vi.mock('../../../corePrimaryProfiles.json', async (original) => {
  const { default: actual } = await original<{ default: Record<string, string> }>();
  return {
    default: {
      ...actual,
      originSha256: 'a1540b191966ecfda795d4b45fb8b14bb01b2129ca977afdc8062d365b07c4ad',
      productionSiteSha256: 'b9c77cb813ca8d1ea1fa06a1fdfa3c55e1dee40349089d413bb0c0a1572988d6',
    },
  };
});
const id = 'fc343000-0000-4000-8000-000000000021';
const identity = {
  user_id: metadata.documents.owner.requester_user_id,
  session_id: 'fc343000-0000-4000-8000-000000000022',
};
const digest = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
function document25() {
  const d = structuredClone(metadata.documents.owner) as Omit<
    typeof metadata.documents.owner,
    'tables' | 'row_counts'
  > & {
    tables: Record<string, unknown[]>;
    row_counts: Record<string, number>;
    [key: string]: unknown;
  };
  Object.assign(d, {
    schema_version: 25,
    financial_format: 'family.financial-export.v22',
    new_trip_restore_policy: NEW_TRIP_EXPORT_POLICY,
    trip_link_restore_policy: TRIP_LINK_EXPORT_POLICY,
    external_cover_restore_policy: EXTERNAL_COVER_EXPORT_POLICY,
    photo_tracking_restore_policy: PHOTO_TRACKING_EXPORT_POLICY,
    trip_invitation_restore_policy: TRIP_INVITATION_EXPORT_POLICY,
  });
  for (const table of [
    ...NEW_TRIP_EXPORT_TABLES,
    ...TRIP_LINK_EXPORT_TABLES,
    ...EXTERNAL_COVER_EXPORT_TABLES,
    ...PHOTO_TRACKING_EXPORT_TABLES,
    ...TRIP_INVITATION_EXPORT_TABLES,
  ]) {
    d.tables[table] = [];
    d.row_counts[table] = 0;
  }
  return d;
}
let bytes: Uint8Array, job: FamilyExportJob, authorization: unknown, manifest: unknown, active: boolean;
let duringDownload: (() => void) | undefined;
const delivered = vi.fn(),
  clicked = vi.fn(),
  network = vi.fn<typeof fetch>();
const current = () => active && tripGovernanceFallbackQualified();
beforeEach(async () => {
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: source,
    [policy.field]: policy.tripGovernanceFallback,
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal('location', { origin: 'https://costs-production.example.invalid' });
  active = true;
  duringDownload = undefined;
  state.auth.mockReset().mockResolvedValue(identity);
  delivered.mockReset();
  clicked.mockReset();
  const value = document25();
  bytes = new TextEncoder().encode(JSON.stringify(value));
  const sha256 = await digest(bytes),
    filename = `family-export-${value.family_id}-${id}.json`;
  job = {
    id,
    status: 'completed',
    schemaVersion: 25,
    requestedByPersonId: value.requester_person_id,
    byteSize: bytes.length,
    sha256,
    rowCounts: value.row_counts,
    errorCode: null,
    attemptCount: 1,
    expiresAt: '2099-01-01T00:00:00Z',
    createdAt: '2026-12-01T00:00:00Z',
    completedAt: '2026-12-01T00:01:00Z',
  };
  authorization = {
    job_id: id,
    family_id: value.family_id,
    schema_version: 25,
    byte_size: bytes.length,
    sha256,
    filename,
    expires_at: job.expiresAt,
  };
  manifest = {
    signed_url: `${source}/storage/v1/object/sign/family-exports/${value.family_id}/${id}/attempt-1.json?token=synthetic`,
    filename,
    expires_in: 120,
    sha256,
    byte_size: bytes.length,
  };
  network.mockReset().mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === '/rest/v1/rpc/authorize_family_export_download')
      return new Response(JSON.stringify(authorization), { headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/functions/v1/get-family-export-download')
      return new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/json' } });
    if (url.pathname.startsWith('/storage/v1/object/sign/family-exports/')) {
      duringDownload?.();
      return new Response(new Uint8Array(bytes).buffer, { headers: { 'content-length': String(bytes.length) } });
    }
    throw Error('Unexpected recovery network route');
  });
  const guarded = tripLinkExportFetch(coreHttpsPlannerPackingFetch(network));
  state.client = createClient(source, 'sb_publishable_fixture_supported_recovery', {
    global: { fetch: guarded },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  vi.stubGlobal('fetch', guarded);
  const RealURL = URL;
  vi.stubGlobal(
    'URL',
    class extends RealURL {
      static createObjectURL = (blob: Blob) => {
        delivered(blob);
        return 'blob:qualified-recovery-export';
      };
      static revokeObjectURL = vi.fn();
    }
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked(this.download);
  });
  vi.useFakeTimers();
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  document.querySelectorAll('a[download]').forEach((a) => a.remove());
});
it('downloads exact existing format25 bytes through the installed SDK and both network fences', async () => {
  await downloadFamilyTripInvitationExport(metadata.documents.owner.family_id, job, current);
  expect(network).toHaveBeenCalledTimes(3);
  expect(delivered).toHaveBeenCalledOnce();
  expect(clicked).toHaveBeenCalledOnce();
  expect(Buffer.from(await delivered.mock.calls[0][0].arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
});
it('refuses requesting a fresh export before authentication or dispatch', async () => {
  expect(() => requestFamilyTripInvitationExport(metadata.documents.owner.family_id, current)).toThrow();
  expect(state.auth).not.toHaveBeenCalled();
  expect(network).not.toHaveBeenCalled();
});
it.each(['checksum', 'foreign-family', 'profile', 'session', 'retired'])(
  'does not publish an existing artifact after %s changes',
  async (kind) => {
    if (kind === 'checksum') bytes = new Uint8Array(bytes.map((b, i) => (i === 0 ? b ^ 1 : b)));
    if (kind === 'foreign-family') (authorization as Record<string, unknown>).family_id = id;
    if (kind === 'profile') duringDownload = () => vi.stubEnv(policy.field, policy.tripGovernanceProduction);
    if (kind === 'session') duringDownload = () => state.auth.mockResolvedValue({ ...identity, session_id: id });
    if (kind === 'retired')
      duringDownload = () => {
        active = false;
      };
    await expect(
      downloadFamilyTripInvitationExport(metadata.documents.owner.family_id, job, current)
    ).rejects.toThrow();
    expect(delivered).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
  }
);
