import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { _resetNetworkMode } from '../../sync/networkMode';
import { downloadFamilyTripIdentityExport, requestFamilyTripIdentityExport } from './familyRemovalExport';
import { readFamilyTripIdentityExportDocument } from './tripIdentityExport';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
const configPath = process.env.FAMILY_TRIP_IDENTITY_EXPORT_LIVE_CONFIG;
it.skipIf(!configPath)(
  'downloads real export19 bytes and refuses a server-revoked session before delivery',
  async () => {
    if (typeof configPath !== 'string') throw Error('Missing owned live configuration');
    expect(configPath.startsWith('/private/tmp/family-identity-export322-')).toBe(true);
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
      later_owner_family: string;
      later_owner_job: FamilyExportJob;
      later_owner_session: { access_token: string; refresh_token: string };
      later_owner_artifact: string;
    };
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let sdk: SupabaseClient,
      revokeAfterArtifact = false,
      dropRequest = false;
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
      if (u.pathname.endsWith('/request_family_trip_identity_export_v1') && dropRequest) {
        dropRequest = false;
        expect(r.status).toBe(200);
        throw Error('Synthetic lost reply after real export request committed');
      }
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: r.headers,
      });
    };
    const mount = async (session: { access_token: string; refresh_token: string }) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'reader322-' + randomUUID(),
        },
        global: { fetch: bridge },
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
    vi.stubGlobal('fetch', bridge);
    _resetNetworkMode();
    for (const [k, v] of Object.entries({
      VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
      VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_IDENTITY_EXPORT_QUALIFICATION: 'local-preserve-v19',
    }))
      vi.stubEnv(k, v);
    try {
      await mount(c.owner_session);
      await downloadFamilyTripIdentityExport(c.family, c.owner_job, () => true);
      expect(Buffer.from(await deliveries[0].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
      const doc = readFamilyTripIdentityExportDocument(await deliveries[0].text());
      expect(doc.snapshot.schema_version).toBe(19);
      expect(doc.identityEvidence.replayAllowed).toBe(false);
      expect(doc.retentionEvidence.retainedFxFacts).toBeGreaterThan(0);
      expect(doc.snapshot.tables.trip_copy_identity_batches_v3.length).toBe(2);
      expect(click).toHaveBeenCalledOnce();
      vi.stubEnv('VITE_FAMILY_TRIP_IDENTITY_EXPORT_QUALIFICATION', '');
      await downloadFamilyTripIdentityExport(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(2);
      const identity = await stayAuthIdentity();
      revokeAfterArtifact = true;
      const before = calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length;
      await expect(downloadFamilyTripIdentityExport(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(await stayAuthIdentity()).toEqual(identity);
      expect(calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length).toBe(before + 1);
      expect(click).toHaveBeenCalledTimes(2);
      expect(url).toHaveBeenCalledTimes(2);
      await mount(c.successor_session);
      await downloadFamilyTripIdentityExport(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(3);
      expect(Buffer.from(await deliveries[2].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
      await mount(c.peer_session);
      const storageCount = calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length;
      await expect(downloadFamilyTripIdentityExport(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length).toBe(storageCount);
      await downloadFamilyTripIdentityExport(c.family, c.peer_job, () => true);
      expect(click).toHaveBeenCalledTimes(4);
      expect(Buffer.from(await deliveries[3].arrayBuffer())).toEqual(readFileSync(c.peer_artifact));
      await mount(c.later_owner_session);
      await downloadFamilyTripIdentityExport(c.later_owner_family, c.later_owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(5);
      expect(Buffer.from(await deliveries[4].arrayBuffer())).toEqual(readFileSync(c.later_owner_artifact));
      const later = readFamilyTripIdentityExportDocument(await deliveries[4].text());
      expect(later.snapshot.tables.trip_copy_identity_batches_v3).toHaveLength(1);
      expect(
        later.snapshot.tables.trip_owner_operations_v1.length +
          later.snapshot.tables.trip_owner_operation_references_v1.length
      ).toBe(1);
      await mount(c.successor_session);
      vi.stubEnv('VITE_FAMILY_TRIP_IDENTITY_EXPORT_QUALIFICATION', 'local-preserve-v19');
      dropRequest = true;
      const requests = calls.filter((n) => n.endsWith('/request_family_trip_identity_export_v1')).length;
      await expect(requestFamilyTripIdentityExport(c.family, () => true)).rejects.toBeDefined();
      expect(calls.filter((n) => n.endsWith('/request_family_trip_identity_export_v1')).length).toBe(requests + 1);
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            source_test: 'familyTripIdentityExport.live.test.ts',
            real_HTTP_calls: calls.length,
            delivered_files: click.mock.calls.length,
            checks: [
              'owner_exact_original_bytes_and_full19_graph',
              'Trash_retained_FX',
              'requests_off_download_allowed',
              'server_revocation_blocks_after_Storage',
              'fresh_session_recovers_same_artifact',
              'peer_cannot_download_owner_originals',
              'peer_exact_original_bytes',
              'lost_reply_queues_once_without_fallback',
              'later_owner_does_not_rewrite_frozen_source_roles',
            ],
            exact_compiled_artifact: false,
            ordinary_settings_UI_qualified: false,
            hosted_calls: false,
            signer_topology_mapping:
              'Docker proxy origin to owned loopback only; token, path, query, digest and artifact bytes unchanged',
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      await new Promise((r) => setTimeout(r, 120));
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      document.querySelectorAll('a[download]').forEach((a) => a.remove());
    }
  },
  60000
);
