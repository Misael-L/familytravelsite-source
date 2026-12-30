import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { _resetNetworkMode } from '../../sync/networkMode';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { coreHttpsTaskFetch } from './coreHttpsTaskBoundary';
import { downloadFamilyTripExternalCoverExport, downloadFamilyTripLinkExport } from './familyRemovalExport';
import { useFamilyExport } from './legacy/pages/admin/useFamilyExport';
import { useAuthStore } from './legacy/store/authStore';
import { readFamilyTripExternalCoverExportDocument } from './tripLinkExport';
import { tripLinkExportFetch } from './tripLinkExportSdkBoundary';
const provider = vi.hoisted(() => {
  const errors: string[] = [];
  return {
    source: '',
    client: null as SupabaseClient | null,
    errors,
    t: (v: string) => v,
    toast: { error: (v: string) => errors.push(v), success: () => {} },
  };
});
vi.mock('./legacy/components/shared/Toast', () => ({ useToast: () => provider.toast }));
vi.mock('./legacy/i18n', () => ({ useTranslation: () => ({ t: provider.t }) }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
const configPath = process.env.FAMILY_EXTERNAL_COVER_EXPORT_READER335_CONFIG;
it.skipIf(!configPath)(
  'downloads real export22 bytes and refuses a server-revoked session before delivery',
  async () => {
    if (typeof configPath !== 'string') throw Error('Missing owned live configuration');
    expect(configPath.startsWith('/private/tmp/family-cover-sdk335-')).toBe(true);
    const c = JSON.parse(readFileSync(configPath, 'utf8')) as {
      api: string;
      anon: string;
      family: string;
      owner_session: { access_token: string; refresh_token: string };
      successor_session: { access_token: string; refresh_token: string };
      peer_session: { access_token: string; refresh_token: string };
      owner_job: FamilyExportJob;
      peer_job: FamilyExportJob;
      owner_artifact: string;
      peer_artifact: string;
      proof: string;
      legacy_job: FamilyExportJob;
      legacy_artifact: string;
      owner: { id: string; person: string };
      peer_member_id: string;
    };
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let sdk: SupabaseClient,
      revokeAfterArtifact = false,
      dropRequest = false,
      revokePermissionAfterArtifact = false;
    const calls: string[] = [],
      deliveries: Blob[] = [];
    const raw = async (url: URL, opts: RequestInit = {}) => {
      if (opts.body != null && typeof opts.body !== 'string') throw Error('String request body required');
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      expect(url.origin).toBe(c.api);
      const result = await new Promise<{ status: number; body: Buffer; headers: Record<string, string> }>(
        (resolve, reject) => {
          const q = request(
            url,
            {
              method: opts.method || 'GET',
              headers: {
                ...Object.fromEntries(new Headers(opts.headers).entries()),
                ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
              },
            },
            (r) => {
              const chunks: Buffer[] = [];
              r.on('data', (b) => chunks.push(b));
              r.on('end', () => {
                if (typeof r.statusCode !== 'number') {
                  reject(Error('Missing HTTP status'));
                  return;
                }
                resolve({
                  status: r.statusCode,
                  body: Buffer.concat(chunks),
                  headers: Object.fromEntries(
                    Object.entries(r.headers).filter(([, v]) => typeof v === 'string')
                  ) as Record<string, string>,
                });
              });
            }
          );
          q.on('error', reject);
          if (body) q.write(body);
          q.end();
        }
      );
      return result;
    };
    const bridge = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(
        ['/auth/v1/', '/rest/v1/rpc/', '/functions/v1/', '/storage/v1/object/sign/'].some((p) =>
          u.pathname.startsWith(p)
        )
      ).toBe(true);
      const r = await raw(u, opts);
      calls.push(u.pathname);
      // Owned Edge uses its private Docker proxy. This test-only topology shim
      // preserves the actual signer path/query/token and all Storage bytes.
      if (u.pathname === '/functions/v1/get-family-export-download' && r.status === 200) {
        const manifest = JSON.parse(r.body.toString()),
          signed = new URL(manifest.signed_url);
        expect(signed.origin).toBe('http://proxy:9000');
        manifest.signed_url = c.api + signed.pathname + signed.search;
        r.body = Buffer.from(JSON.stringify(manifest));
        r.headers['content-length'] = String(r.body.length);
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/') && revokeAfterArtifact) {
        revokeAfterArtifact = false;
        const local = (await sdk.auth.getSession()).data.session;
        if (!local) throw Error('Missing owned SDK session');
        const revoked = await raw(new URL(c.api + '/auth/v1/logout?scope=local'), {
          method: 'POST',
          headers: { apikey: c.anon, authorization: 'Bearer ' + local.access_token },
        });
        expect(revoked.status).toBe(204);
        // Keep the SDK cache intact: only the server session was retired.
        expect((await sdk.auth.getSession()).data.session?.access_token).toBe(local.access_token);
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/') && revokePermissionAfterArtifact) {
        revokePermissionAfterArtifact = false;
        await membership('parent');
      }
      if (u.pathname.endsWith('/request_family_trip_external_cover_export_v1') && dropRequest) {
        ((dropRequest = false), (revokePermissionAfterArtifact = false));
        expect(r.status).toBe(200);
        throw Error('Synthetic lost reply after real export request committed');
      }
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: r.headers,
      });
    };
    const guarded = tripLinkExportFetch(coreHttpsPlannerPackingFetch(coreHttpsTaskFetch(bridge)));
    const membership = async (role: 'patriarch' | 'parent') => {
      const p = await raw(new URL(c.api + '/rest/v1/rpc/update_family_membership'), {
        method: 'POST',
        headers: {
          apikey: c.anon,
          authorization: 'Bearer ' + c.successor_session.access_token,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          p_member_id: c.peer_member_id,
          p_role: role,
          p_status: null,
        }),
      });
      expect(p.status).toBe(200);
    };
    const mount = async (session: { access_token: string; refresh_token: string }) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'cover-sdk335-' + randomUUID(),
        },
        global: { fetch: guarded },
      });
      provider.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
    };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const url = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      deliveries.push(blob as Blob);
      return 'blob:actual-local-export';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('fetch', guarded);
    _resetNetworkMode();
    for (const [k, v] of Object.entries({
      VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
      VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
      VITE_DATA_PLANE: 'supabase',
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_CORE_WRITER_PROFILE: '',
    }))
      vi.stubEnv(k, v);
    try {
      await mount(c.owner_session);
      await downloadFamilyTripExternalCoverExport(c.family, c.owner_job, () => true);
      expect(Buffer.from(await deliveries[0].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
      const doc = await readFamilyTripExternalCoverExportDocument(await deliveries[0].text());
      expect(doc.schemaVersion).toBe(22);
      expect(doc.externalCoverEvidence.coverActivationAllowed).toBe(false);
      expect(doc.externalCoverEvidence.externalFetchAllowed).toBe(false);
      expect(doc.externalCoverEvidence.tables.trip_cover_operations_v2.length).toBeGreaterThan(0);
      expect(doc.externalCoverEvidence.tables.external_photo_facts_v1.length).toBeGreaterThan(1);
      vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', '');
      await downloadFamilyTripExternalCoverExport(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(2);
      const identity = await stayAuthIdentity();
      revokeAfterArtifact = true;
      const before = calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length;
      await expect(downloadFamilyTripExternalCoverExport(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(await stayAuthIdentity()).toEqual(identity);
      expect(calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length).toBe(before + 1);
      expect(click).toHaveBeenCalledTimes(2);
      expect(url).toHaveBeenCalledTimes(2);
      await mount(c.successor_session);
      await downloadFamilyTripExternalCoverExport(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(3);
      expect(Buffer.from(await deliveries[2].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
      await mount(c.peer_session);
      const storageCount = calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length;
      await expect(downloadFamilyTripExternalCoverExport(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length).toBe(storageCount);
      await downloadFamilyTripExternalCoverExport(c.family, c.peer_job, () => true);
      expect(click).toHaveBeenCalledTimes(4);
      expect(Buffer.from(await deliveries[3].arrayBuffer())).toEqual(readFileSync(c.peer_artifact));
      revokePermissionAfterArtifact = true;
      await expect(downloadFamilyTripExternalCoverExport(c.family, c.peer_job, () => true)).rejects.toBeDefined();
      expect(click).toHaveBeenCalledTimes(4);
      await membership('patriarch');
      await mount(c.successor_session);
      await downloadFamilyTripLinkExport(c.family, c.legacy_job, () => true);
      expect(click).toHaveBeenCalledTimes(5);
      expect(Buffer.from(await deliveries[4].arrayBuffer())).toEqual(readFileSync(c.legacy_artifact));
      useAuthStore.setState({
        isAuthenticated: true,
        authGate: 'ok',
        authCheckFailed: false,
        isLoading: false,
        familyId: c.family,
        authUserId: c.owner.id,
        personId: c.owner.person,
        membershipRole: 'patriarch',
        membershipStatus: 'active',
      });
      vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'local-preserve-v22');
      const h = renderHook(() => useFamilyExport());
      try {
        await waitFor(() =>
          expect(h.result.current.snapshot?.jobs.some((j) => j.id === c.owner_job.id && j.schemaVersion === 22)).toBe(
            true
          )
        );
        expect(h.result.current.fx).toBe(true);
        await act(async () => h.result.current.downloadExport(c.owner_job.id));
        if (click.mock.calls.length !== 6)
          writeFileSync(
            c.proof + '.settings-diagnostic.json',
            JSON.stringify({
              errors: provider.errors,
              canManage: h.result.current.canManage,
              busy: h.result.current.busy,
              active: h.result.current.active,
              calls,
            })
          );
        expect(click).toHaveBeenCalledTimes(6);
        expect(Buffer.from(await deliveries[5].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
        const count = () => calls.filter((n) => n.endsWith('/request_family_trip_external_cover_export_v1')).length;
        let requests = count();
        vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'wrong');
        await act(async () => h.result.current.requestExport());
        expect(count()).toBe(requests);
        expect(
          calls.some((n) => n.endsWith('/request_family_export') || n.endsWith('/request_family_trip_link_export_v1'))
        ).toBe(false);
        vi.stubEnv('VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION', 'local-preserve-v22');
        dropRequest = true;
        requests = count();
        const errorsBeforeLostReply = provider.errors.length;
        await act(async () => h.result.current.requestExport());
        expect(count()).toBe(requests + 1);
        await waitFor(() => expect(h.result.current.active).toBe(true));
        // Supabase returns a structured PostgREST network error, so Settings
        // displays its translated fallback while recovering the committed job.
        expect(provider.errors.slice(errorsBeforeLostReply)).toEqual(['admin.familyExport.requestError']);
      } finally {
        h.unmount();
      }
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            source_test: 'familyTripExternalCoverExport.live.test.ts',
            real_HTTP_calls: calls.length,
            delivered_files: click.mock.calls.length,
            checks: [
              'owner_exact22_original_bytes_and_complete_graph',
              'request_admission_off_preserves_existing_download',
              'real_session_revocation_after_Storage_blocks_delivery',
              'successor_session_reads_same_artifact',
              'peer_cannot_download_owner_originals',
              'peer_exact22_original_bytes',
              'real_permission_revocation_after_Storage_blocks_delivery',
              'legacy21_original_bytes_remain_readable',
              'real_Settings_hook_lists22_and_delivers_original_bytes',
              'invalid_selected_profile_does_not_downgrade',
              'real_Settings_lost_reply_queues_once_and_refreshes_active22_job',
              'installed_export_primary_and_task_fetch_chain',
            ],
            exact_compiled_artifact: false,
            ordinary_settings_hook_qualified: true,
            hosted_calls: false,
            signer_topology_mapping: 'Private Docker proxy to owned loopback; token/path/query/digest/bytes unchanged',
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      cleanup();
      useAuthStore.setState({ isAuthenticated: false, authGate: null });
      await new Promise((r) => setTimeout(r, 120));
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      document.querySelectorAll('a[download]').forEach((a) => a.remove());
    }
  },
  90000
);
