import { readFamilyExpenseRemovalExportDocument } from '@family/backend/lib/exports/expenseRemovalExport';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { _resetNetworkMode } from '../../sync/networkMode';
import { downloadFamilyRemovalExport, requestFamilyRemovalExport } from './familyRemovalExport';
const provider = vi.hoisted(() => ({ source: '', client: null as any }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
const configPath = process.env.FAMILY_REMOVAL_EXPORT_READER_LIVE_CONFIG;
it.skipIf(!configPath)(
  'downloads real export14 bytes and refuses a server-revoked session before delivery',
  async () => {
    expect(configPath!.startsWith('/private/tmp/family-removal-reader297-')).toBe(true);
    const c = JSON.parse(readFileSync(configPath!, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let sdk: SupabaseClient,
      revokeAfterArtifact = false,
      dropRequest = false;
    const calls: string[] = [],
      deliveries: Blob[] = [];
    const raw = async (url: URL, opts: any = {}) => {
      expect(url.origin).toBe(c.api);
      const result = await new Promise<{ status: number; body: Buffer; headers: Record<string, string> }>(
        (resolve, reject) => {
          const q = request(
            url,
            {
              method: opts.method || 'GET',
              headers: {
                ...Object.fromEntries(new Headers(opts.headers).entries()),
                ...(opts.body ? { 'content-length': String(Buffer.byteLength(opts.body)) } : {}),
              },
            },
            (r) => {
              const chunks: Buffer[] = [];
              r.on('data', (b) => chunks.push(b));
              r.on('end', () =>
                resolve({
                  status: r.statusCode!,
                  body: Buffer.concat(chunks),
                  headers: Object.fromEntries(
                    Object.entries(r.headers).filter(([, v]) => typeof v === 'string')
                  ) as Record<string, string>,
                })
              );
            }
          );
          q.on('error', reject);
          if (opts.body) q.write(opts.body);
          q.end();
        }
      );
      return result;
    };
    const bridge = async (input: any, opts: any = {}) => {
      const u = new URL(typeof input === 'string' ? input : input.url || String(input));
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
        const local = (await sdk.auth.getSession()).data.session!;
        const revoked = await raw(new URL(c.api + '/auth/v1/logout?scope=local'), {
          method: 'POST',
          headers: { apikey: c.anon, authorization: 'Bearer ' + local.access_token },
        });
        expect(revoked.status).toBe(204);
        // Keep the SDK cache intact: only the server session was retired.
        expect((await sdk.auth.getSession()).data.session!.access_token).toBe(local.access_token);
      }
      if (u.pathname.endsWith('/request_family_expense_removal_export_v2') && dropRequest) {
        dropRequest = false;
        expect(r.status).toBe(200);
        throw Error('Synthetic lost reply after real export request committed');
      }
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: r.headers,
      });
    };
    const mount = async (session: any) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'reader297-' + randomUUID(),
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
      VITE_FAMILY_REMOVAL_EXPORT_QUALIFICATION: 'local-preserve-v14',
    }))
      vi.stubEnv(k, v);
    try {
      await mount(c.owner_session);
      await downloadFamilyRemovalExport(c.family, c.owner_job, () => true);
      expect(Buffer.from(await deliveries[0].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
      const doc = readFamilyExpenseRemovalExportDocument(await deliveries[0].text());
      expect(doc.snapshot.schema_version).toBe(14);
      expect(doc.snapshot.tables.expense_delete_business_v2.length).toBeGreaterThan(0);
      expect(doc.snapshot.tables.expense_delete_outcomes_v2.some((r: any) => r.status === 'cancelled')).toBe(true);
      expect(click).toHaveBeenCalledOnce();
      vi.stubEnv('VITE_FAMILY_REMOVAL_EXPORT_QUALIFICATION', '');
      await downloadFamilyRemovalExport(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(2);
      const identity = await stayAuthIdentity();
      revokeAfterArtifact = true;
      const before = calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length;
      await expect(downloadFamilyRemovalExport(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(await stayAuthIdentity()).toEqual(identity);
      expect(calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length).toBe(before + 1);
      expect(click).toHaveBeenCalledTimes(2);
      expect(url).toHaveBeenCalledTimes(2);
      await mount(c.successor_session);
      await downloadFamilyRemovalExport(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(3);
      expect(Buffer.from(await deliveries[2].arrayBuffer())).toEqual(readFileSync(c.owner_artifact));
      await mount(c.peer_session);
      const storageCount = calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length;
      await expect(downloadFamilyRemovalExport(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(calls.filter((n) => n.startsWith('/storage/v1/object/sign/')).length).toBe(storageCount);
      await downloadFamilyRemovalExport(c.family, c.peer_job, () => true);
      expect(click).toHaveBeenCalledTimes(4);
      expect(Buffer.from(await deliveries[3].arrayBuffer())).toEqual(readFileSync(c.peer_artifact));
      await mount(c.successor_session);
      vi.stubEnv('VITE_FAMILY_REMOVAL_EXPORT_QUALIFICATION', 'local-preserve-v14');
      dropRequest = true;
      const requests = calls.filter((n) => n.endsWith('/request_family_expense_removal_export_v2')).length;
      await expect(requestFamilyRemovalExport(c.family, () => true)).rejects.toBeDefined();
      expect(calls.filter((n) => n.endsWith('/request_family_expense_removal_export_v2')).length).toBe(requests + 1);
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
