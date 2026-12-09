import { assertRemovalCopyDraftCurrent, prepareRemovalCopyDraft } from '@family/backend/lib/costs/removalCopyContext';
import { createRemovalCopyContextRpc } from '@family/backend/supabase/removalCopyContextRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_REMOVAL_COPY_CONTEXT_LIVE_CONFIG;
it.skipIf(!path)(
  'reads actual context v2 and rejects stale originals, successor identity and revoked sessions',
  async () => {
    if (!path) throw Error('Owned local configuration required');
    expect(path.startsWith('/private/tmp/family-removal-copy-context298-')).toBe(true);
    const c = JSON.parse(readFileSync(path, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    const calls: string[] = [];
    const http = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const suppliedBody = opts.body;
      if (suppliedBody != null && typeof suppliedBody !== 'string') throw Error('Only string SDK bodies are admitted');
      const body = typeof suppliedBody === 'string' ? suppliedBody : undefined;
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/auth/v1/')).toBe(true);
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
            const b: Buffer[] = [];
            res.on('data', (v) => b.push(v));
            res.on('end', () => resolve({ status, body: Buffer.concat(b) }));
          }
        );
        q.on('error', reject);
        if (body) q.write(body);
        q.end();
      });
      calls.push(u.pathname);
      return new Response(r.body.length ? new Uint8Array(r.body).buffer : null, {
        status: r.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const sdk = createClient(c.api, c.anon, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'removal-copy-context298',
      },
      global: { fetch: http },
    });
    provider.client = sdk;
    expect((await sdk.auth.setSession(c.owner_session)).error).toBeNull();
    const read = createRemovalCopyContextRpc();
    const before = await read(c.trip),
      draft = prepareRemovalCopyDraft({
        source_url: c.api,
        operation_id: 'fc298000-0000-4000-8000-000000000021',
        title: 'Observed copy',
        context: before,
      });
    const context = await sdk.rpc('get_family_expense_fx_delete_context_v2', {
      p_trip_id: c.trip,
      p_expense_id: c.expense,
    });
    expect(context.error).toBeNull();
    const command = {
      format: 'family.expense-fx-delete.v2',
      operation_id: 'fc298000-0000-4000-8000-000000000022',
      expense_id: c.expense,
      scope: context.data.money.scope,
      action: 'delete',
      publication: 'direct',
      context: context.data,
    };
    const cancel = await sdk.rpc('get_family_expense_fx_delete_outcome_v2', {
      p_command: command,
      p_cancel_unknown: true,
    });
    expect(cancel.error).toBeNull();
    expect(cancel.data.status).toBe('cancelled');
    const after = await read(c.trip);
    expect(after.financial).toEqual(before.financial);
    expect(after.planning).toEqual(before.planning);
    expect(after.observation.removal_history_sha256).not.toBe(before.observation.removal_history_sha256);
    expect(() => assertRemovalCopyDraftCurrent(draft, after)).toThrow();
    expect((await sdk.auth.setSession(c.successor_session)).error).toBeNull();
    const successor = await read(c.trip);
    expect(successor.scope.session_id).not.toBe(before.scope.session_id);
    expect(() => assertRemovalCopyDraftCurrent(draft, successor)).toThrow();
    expect((await sdk.auth.signOut({ scope: 'local' })).error).toBeNull();
    const requests = calls.length;
    await expect(read(c.trip)).rejects.toThrow();
    expect(calls.length).toBe(requests);
  },
  60000
);
