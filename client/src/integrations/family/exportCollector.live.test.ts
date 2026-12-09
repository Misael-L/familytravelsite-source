import { readFamilyRemovalCopyCancellationExportDocument as read } from '@family/backend/lib/exports/removalCopyCancellationExport';
import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { _resetNetworkMode } from '../../sync/networkMode';
import { downloadFamilyRemovalCopyCancellationExport as download } from './familyRemovalExport';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
const configPath = process.env.FAMILY_EXPORT_COLLECTOR_LIVE_CONFIG;
const CAP = 8388608;
it.skipIf(!configPath)(
  'downloads the actual schema302 large-field artifact and preserves byte bounds',
  async () => {
    if (typeof configPath !== 'string') throw Error('Owned capacity configuration required');
    expect(configPath.startsWith('/private/tmp/family-export-collector302-')).toBe(true);
    const c = JSON.parse(readFileSync(configPath, 'utf8')) as {
      api: string;
      anon: string;
      family: string;
      owner_session: { access_token: string; refresh_token: string };
      owner_job: FamilyExportJob;
      artifact: string;
      copy_count: number;
    };
    expect(c.api).toBe('http://127.0.0.1:58071');
    const original = readFileSync(c.artifact),
      deliveries: Blob[] = [];
    expect(original.length).toBeGreaterThan(CAP - 524288);
    expect(original.length).toBeLessThanOrEqual(CAP);
    let fault: '' | 'extra' | 'short' = '',
      cancelled = 0,
      storageReads = 0;
    const bridge = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(
        ['/auth/v1/', '/rest/v1/rpc/', '/functions/v1/', '/storage/v1/object/sign/'].some((p) =>
          u.pathname.startsWith(p)
        )
      ).toBe(true);
      if (opts.body != null && typeof opts.body !== 'string') throw Error('String body required');
      const body = opts.body as string | undefined;
      const r = await new Promise<{ status: number; body: Buffer; headers: Record<string, string> }>(
        (resolve, reject) => {
          const q = request(
            u,
            {
              method: opts.method || 'GET',
              headers: {
                ...Object.fromEntries(new Headers(opts.headers).entries()),
                ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
              },
            },
            (res) => {
              const parts: Buffer[] = [];
              res.on('data', (b) => parts.push(b));
              res.on('end', () => {
                if (!res.statusCode) return reject(Error('Missing actual HTTP status'));
                resolve({
                  status: res.statusCode,
                  body: Buffer.concat(parts),
                  headers: Object.fromEntries(
                    Object.entries(res.headers).filter(([, v]) => typeof v === 'string')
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
      if (u.pathname === '/functions/v1/get-family-export-download' && r.status === 200) {
        const manifest = JSON.parse(r.body.toString()),
          signed = new URL(manifest.signed_url);
        expect(signed.origin).toBe('http://proxy:9000');
        // Only the owned Docker topology is bridged; signer path/query/token,
        // manifest length/hash and all original Storage bytes remain unchanged.
        manifest.signed_url = c.api + signed.pathname + signed.search;
        r.body = Buffer.from(JSON.stringify(manifest));
        r.headers['content-length'] = String(r.body.length);
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/') && r.status === 200) {
        expect(opts.credentials).toBe('omit');
        expect(new Headers(opts.headers).has('authorization')).toBe(false);
        storageReads++;
        expect(r.body.equals(original)).toBe(true);
        const mode = fault;
        fault = '';
        let offset = 0;
        const bytes =
          mode === 'extra'
            ? Buffer.concat([r.body, Buffer.from(' ')])
            : mode === 'short'
              ? r.body.subarray(0, r.body.length - 1)
              : r.body;
        const stream = new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              if (offset === bytes.length) {
                controller.close();
                return;
              }
              const end = Math.min(offset + 65536, bytes.length);
              controller.enqueue(new Uint8Array(bytes.subarray(offset, end)));
              offset = end;
            },
            cancel() {
              cancelled++;
            },
          },
          { highWaterMark: 0 }
        );
        return new Response(stream, { status: r.status, headers: r.headers });
      }
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: r.headers,
      });
    };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      deliveries.push(blob as Blob);
      return 'blob:owned-capacity-export';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('fetch', bridge);
    _resetNetworkMode();
    provider.source = c.api;
    provider.client = createClient(c.api, c.anon, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'capacity301-' + randomUUID(),
      },
      global: { fetch: bridge },
    });
    try {
      expect((await provider.client.auth.setSession(c.owner_session)).error).toBeNull();
      await download(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledOnce();
      expect(Buffer.from(await deliveries[0].arrayBuffer()).equals(original)).toBe(true);
      expect(createHash('sha256').update(original).digest('hex')).toBe(c.owner_job.sha256);
      const text = original.toString('utf8'),
        padded = text + ' '.repeat(CAP - original.length);
      expect(Buffer.byteLength(padded)).toBe(CAP);
      expect(padded.length).toBeLessThan(CAP);
      const parsed = read(padded);
      expect(parsed.snapshot.row_counts).toEqual(c.owner_job.rowCounts);
      expect(parsed.snapshot.tables.removal_copy_operations_v2).toHaveLength(c.copy_count);
      expect(
        parsed.snapshot.tables.trip_days.filter((day: { title?: string }) => day.title?.length === 6600000)
      ).toHaveLength(1);
      expect(parsed.removalCopyCancellationEvidence.cancellations).toBe(1);
      expect(Object.isFrozen(parsed.snapshot.tables)).toBe(true);
      expect(parsed).not.toHaveProperty('restore');
      expect(parsed).not.toHaveProperty('replay');
      expect(Buffer.byteLength(padded + ' ')).toBe(CAP + 1);
      expect((padded + ' ').length).toBeLessThan(CAP);
      expect(() => read(padded + ' ')).toThrow();
      fault = 'extra';
      await expect(download(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(cancelled).toBe(1);
      expect(click).toHaveBeenCalledOnce();
      fault = 'short';
      await expect(download(c.family, c.owner_job, () => true)).rejects.toBeDefined();
      expect(click).toHaveBeenCalledOnce();
      await download(c.family, c.owner_job, () => true);
      expect(click).toHaveBeenCalledTimes(2);
      expect(storageReads).toBe(4);
      expect(Buffer.from(await deliveries[1].arrayBuffer()).equals(original)).toBe(true);
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 120));
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      document.querySelectorAll('a[download]').forEach((a) => a.remove());
    }
  },
  180000
);
