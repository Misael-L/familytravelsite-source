import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { _resetNetworkMode } from '../../sync/networkMode';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { prepareTripCoverCommandV2, type TripCoverDesiredV2 } from './tripCoverCommandContract';
import { createTripCoverPortV2 } from './tripCoverRpc';
import { metadataValueDigest, parseTripMetadataScope } from './tripMetadataCommandContract';
import { createTripMetadataPort } from './tripMetadataRpc';
const s = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null, mode: 'write' }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
const config = process.env.FAMILY_COVER_COMMAND335_CONFIG;
it.skipIf(!config)(
  'uses genuine335 Auth/REST for observed provider commands, lost replies and successor recovery',
  async () => {
    if (!config?.startsWith('/private/tmp/family-cover-command335-')) throw Error('Owned configuration required');
    const c = JSON.parse(readFileSync(config, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    s.source = c.api;
    const checks: string[] = [],
      calls: string[] = [],
      originals: any[] = [];
    let sdk: SupabaseClient,
      drop = '';
    const raw = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/')).toBe(true);
      if (opts.body != null && typeof opts.body !== 'string') throw Error('String body required');
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      const result = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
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
            const bytes: Buffer[] = [];
            res.on('data', (b) => bytes.push(b));
            res.on('end', () => resolve({ status: res.statusCode!, body: Buffer.concat(bytes) }));
          }
        );
        q.on('error', reject);
        q.setTimeout(45000, () => q.destroy(Error('Owned HTTP deadline')));
        if (body) q.write(body);
        q.end();
      });
      calls.push(u.pathname);
      if (drop && u.pathname.endsWith('/' + drop) && result.status === 200) {
        drop = '';
        throw Error('Owned lost reply after exact commit');
      }
      return new Response(result.status === 204 ? null : new Uint8Array(result.body), {
        status: result.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const mount = async (session: any) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'cover-command335-' + randomUUID(),
        },
        global: { fetch: coreHttpsPlannerPackingFetch(raw) },
      });
      s.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
      const identity = await stayAuthIdentity();
      expect(identity.user_id).toBe(c.user);
      const scope = parseTripMetadataScope({
        version: 1,
        layer: 'published',
        trip_id: c.trip,
        family_id: c.family,
        user_id: c.user,
        person_id: c.person,
        session_id: identity.session_id,
      });
      return { scope, port: createTripCoverPortV2(scope) };
    };
    const check = (n: string) => checks.push(n),
      selected = (f: any): TripCoverDesiredV2 => ({ kind: 'external', fact_id: f.id, fact_sha256: f.sha256 });
    for (const [k, v] of Object.entries({
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION: 'local-original-v2',
      VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
      VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION: 'local-preserve-v20',
    }))
      vi.stubEnv(k, v);
    _resetNetworkMode();
    try {
      let current = await mount(c.owner_session);
      const make = async (d: TripCoverDesiredV2) =>
        prepareTripCoverCommandV2(await current.port.context(), d, randomUUID(), current.scope);
      const first = await make(selected(c.facts[0])),
        initial = await current.port.save(first);
      originals.push({ command: first, sha256: await metadataValueDigest(first), ack: initial });
      expect(initial).toMatchObject({ changed: true, fact_id: c.facts[0].id });
      const observed = await current.port.context();
      expect(observed.cover).toMatchObject({ kind: 'external', fact_id: c.facts[0].id });
      check('exact_provider_fact_hash_selected_and_current_context_verified');
      const noop = await make(selected(c.facts[0])),
        noack = await current.port.save(noop);
      originals.push({ command: noop, sha256: await metadataValueDigest(noop), ack: noack });
      expect(noack.changed).toBe(false);
      expect(noack.revision_after).toBe(noop.expected_revision);
      check('same_fact_noop_preserves_revision_and_original');
      const changed = await make(selected(c.facts[1])),
        newack = await current.port.save(changed);
      originals.push({ command: changed, sha256: await metadataValueDigest(changed), ack: newack });
      expect(newack.changed).toBe(true);
      const updated = await current.port.context();
      expect(updated.cover).toMatchObject({
        fact_id: c.facts[1].id,
        url: observed.cover.kind === 'external' ? observed.cover.url : '',
      });
      expect(updated.cover.kind).toBe('external');
      if (updated.cover.kind === 'external') expect(updated.cover.author.name).toBe('Updated synthetic credit');
      check('same_image_with_changed_credit_is_a_new_selection');
      expect(await createTripMetadataPort(current.scope).outcome(c.legacy_command, false)).toMatchObject({
        status: 'committed',
        acknowledgement: c.legacy_ack,
      });
      check('known_v1_receipt_recovers_after_v2_selection');
      const stale = { ...first, operation_id: randomUUID() };
      await expect(current.port.save(stale)).rejects.toBeDefined();
      expect((await current.port.context()).expected_revision).toBe(updated.expected_revision);
      check('stale_review_refuses_without_rebase');
      const bad = await make({ kind: 'external', fact_id: c.facts[0].id, fact_sha256: '0'.repeat(64) });
      await expect(current.port.save(bad)).rejects.toBeDefined();
      check('SQL_refuses_wrong_immutable_fact_hash');
      const lost = await make(selected(c.facts[0])),
        count = () => calls.filter((n) => n.endsWith('/save_family_trip_cover_v2')).length,
        before = count();
      drop = 'save_family_trip_cover_v2';
      await expect(current.port.save(lost)).rejects.toBeDefined();
      expect(count()).toBe(before + 1);
      const recovered = await current.port.outcome(lost, false);
      expect(recovered.status).toBe('committed');
      expect(count()).toBe(before + 1);
      originals.push({ command: lost, sha256: await metadataValueDigest(lost), ack: recovered.acknowledgement });
      check('lost_reply_recovers_exact_original_without_resend');
      const cancelled = await make(selected(c.facts[1]));
      expect(await current.port.outcome(cancelled, false)).toMatchObject({ status: 'unknown', acknowledgement: null });
      const stopped = await current.port.outcome(cancelled, true);
      expect(stopped).toMatchObject({
        status: 'cancelled',
        acknowledgement: { fact_id: c.facts[1].id, file_id: null, changed: null, revision_after: null },
      });
      originals.push({
        command: cancelled,
        sha256: await metadataValueDigest(cancelled),
        ack: stopped.acknowledgement,
      });
      await expect(current.port.save(cancelled)).rejects.toBeDefined();
      check('explicit_cancellation_is_terminal_and_retains_fact_identity');
      s.mode = 'read';
      expect(await current.port.outcome(lost, false)).toMatchObject({ status: 'committed' });
      const saveCount = count();
      await expect(current.port.save(await make(selected(c.facts[1])))).rejects.toBeDefined();
      await expect(current.port.outcome(cancelled, true)).rejects.toBeDefined();
      expect(count()).toBe(saveCount);
      s.mode = 'write';
      check('primary_read_mode_does_not_promote_save_or_cancellation');
      const pending = await make(selected(c.facts[1])),
        cached = (await sdk.auth.getSession()).data.session!;
      expect(
        (
          await raw(c.api + '/auth/v1/logout?scope=local', {
            method: 'POST',
            headers: { apikey: c.anon, authorization: 'Bearer ' + cached.access_token },
          })
        ).status
      ).toBe(204);
      expect((await sdk.auth.getSession()).data.session?.access_token).toBe(cached.access_token);
      await expect(current.port.save(pending)).rejects.toBeDefined();
      await expect(current.port.outcome(lost, false)).rejects.toBeDefined();
      check('server_revoked_session_refuses_despite_intact_SDK_cache');
      current = await mount(c.successor_session);
      const attempts = count();
      await expect(current.port.save(lost)).rejects.toThrow();
      expect(count()).toBe(attempts);
      expect(await current.port.outcome(lost, false)).toMatchObject({
        status: 'committed',
        acknowledgement: recovered.acknowledgement,
      });
      expect(await current.port.outcome(cancelled, false)).toMatchObject({
        status: 'cancelled',
        acknowledgement: stopped.acknowledgement,
      });
      expect(await createTripMetadataPort(current.scope).outcome(c.legacy_command, false)).toMatchObject({
        status: 'committed',
        acknowledgement: c.legacy_ack,
      });
      check('successor_recovers_v1_and_v2_without_rewriting_original_session');
      vi.stubEnv('VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION', 'wrong');
      const rpcCount = calls.filter((n) => n.startsWith('/rest/v1/rpc/')).length;
      await expect(current.port.context()).rejects.toThrow();
      expect(calls.filter((n) => n.startsWith('/rest/v1/rpc/')).length).toBe(rpcCount);
      check('unqualified_profile_refuses_before_authenticated_request');
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            checks,
            originals,
            real_HTTP_calls: calls.length,
            client_test: 'tripCoverCommand.live.test.ts',
            durable_local_journal_qualified: false,
            upload_Edge_qualified: false,
            website_controls_qualified: false,
            compiled_artifact: false,
            hosted_calls: false,
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      s.client = null;
    }
  },
  120000
);
