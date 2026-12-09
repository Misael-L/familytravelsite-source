import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { createRemovalCopyClient, prepareRemovalCopyOriginal } from '@family/backend/lib/costs/removalCopy';
import { createRemovalCopyCancellationClient } from '@family/backend/lib/costs/removalCopyCancellation';
import {
  createRemovalCopyCancellationRpc,
  removalCopyCancellationPort,
} from '@family/backend/supabase/removalCopyCancellationRpc';
import { createRemovalCopyRpc, removalCopyPort } from '@family/backend/supabase/removalCopyRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
type Tokens = { access_token: string; refresh_token: string };
type Config = {
  api: string;
  anon: string;
  trip: string;
  family: string;
  person: string;
  owner_session: Tokens;
  successor_session: Tokens;
};
const configPath = process.env.FAMILY_REMOVAL_COPY_CANCELLATION_LIVE_CONFIG;
it.skipIf(!configPath)(
  'recovers an actual committed v2 copy after reply loss without repeating the copy',
  async () => {
    if (!configPath) throw Error('Owned local configuration required');
    expect(configPath.startsWith('/private/tmp/family-removal-copy-cancellation301-')).toBe(true);
    const c = JSON.parse(readFileSync(configPath, 'utf8')) as Config;
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let scope: ExpenseScope,
      drop = false,
      dropCancel = false;
    const calls: string[] = [];
    const http = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/auth/v1/')).toBe(true);
      if (opts.body != null && typeof opts.body !== 'string') throw Error('Only string SDK bodies admitted');
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      const r = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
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
            const status = res.statusCode;
            if (typeof status !== 'number') return reject(Error('HTTP status required'));
            const chunks: Buffer[] = [];
            res.on('data', (b) => chunks.push(b));
            res.on('end', () => resolve({ status, body: Buffer.concat(chunks) }));
          }
        );
        q.on('error', reject);
        if (body) q.write(body);
        q.end();
      });
      calls.push(u.pathname);
      if (drop && u.pathname.endsWith('/copy_family_trip_with_removal_history_v2')) {
        drop = false;
        expect(r.status).toBe(200);
        throw Error('Synthetic reply loss after actual copy commit');
      }
      if (
        dropCancel &&
        u.pathname.endsWith('/get_family_trip_removal_copy_outcome_v3') &&
        body &&
        JSON.parse(body).p_cancel === true
      ) {
        dropCancel = false;
        expect(r.status).toBe(200);
        expect(JSON.parse(r.body.toString()).status).toBe('cancelled');
        throw Error('Lost actual cancellation reply');
      }
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const mount = async (tokens: Tokens) => {
      const sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'removal-copy301-' + randomUUID(),
        },
        global: { fetch: http },
      });
      provider.client = sdk;
      expect((await sdk.auth.setSession(tokens)).error).toBeNull();
      const auth = await stayAuthIdentity();
      scope = {
        version: 1,
        layer: 'published',
        trip_id: c.trip,
        family_id: c.family,
        user_id: auth.user_id,
        person_id: c.person,
        session_id: auth.session_id,
      };
      return sdk;
    };
    await mount(c.owner_session);
    const owner = {
      surface: 'web' as const,
      source: () => provider.source,
      scope: () => scope,
      assertCurrent() {
        expect(provider.source).toBe(c.api);
      },
    };
    const client = createRemovalCopyClient(removalCopyPort(createRemovalCopyRpc()), owner),
      recovery = createRemovalCopyCancellationClient(
        removalCopyCancellationPort(createRemovalCopyCancellationRpc()),
        owner
      );
    const context = await client.writeContext(c.trip),
      original = prepareRemovalCopyOriginal({
        source_url: c.api,
        operation_id: randomUUID(),
        title: 'Actual lost-reply capture',
        write_context: context,
      }),
      before = JSON.stringify(original);
    drop = true;
    await expect(client.save(original)).rejects.toBeDefined();
    const savedCalls = () => calls.filter((n) => n.endsWith('/copy_family_trip_with_removal_history_v2')).length;
    expect(savedCalls()).toBe(1);
    const recovered = await recovery.cancel(original);
    expect(recovered.status).toBe('committed');
    expect(savedCalls()).toBe(1);
    const unsent = prepareRemovalCopyOriginal({
      source_url: c.api,
      operation_id: randomUUID(),
      title: 'Unsent real cancellation',
      write_context: await client.writeContext(c.trip),
    });
    const beforeCancel = JSON.stringify(unsent);
    expect((await recovery.inspect(unsent)).status).toBe('unknown');
    dropCancel = true;
    const cancellations = () => calls.filter((n) => n.endsWith('/get_family_trip_removal_copy_outcome_v3')).length;
    const first = cancellations();
    await expect(recovery.cancel(unsent)).rejects.toBeDefined();
    expect(cancellations()).toBe(first + 1);
    const cancelled = await recovery.inspect(unsent);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancellation?.original_session_id).toBe(unsent.command.scope.session_id);
    expect(savedCalls()).toBe(1);
    expect(JSON.stringify(unsent)).toBe(beforeCancel);
    const pending = prepareRemovalCopyOriginal({
      source_url: c.api,
      operation_id: randomUUID(),
      title: 'Successor cancels unseen',
      write_context: await client.writeContext(c.trip),
    });
    await mount(c.successor_session);
    expect(scope.session_id).not.toBe(unsent.command.scope.session_id);
    expect((await recovery.inspect(unsent)).cancellation).toEqual(cancelled.cancellation);
    expect((await recovery.cancel(pending)).status).toBe('cancelled');
    const count = savedCalls();
    await expect(client.save(unsent)).rejects.toBeDefined();
    expect(savedCalls()).toBe(count);
    expect(JSON.stringify(original)).toBe(before);
  },
  60000
);
