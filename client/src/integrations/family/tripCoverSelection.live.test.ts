import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { prepareTripCoverCommandV2, type TripCoverCommandV2 } from './tripCoverCommandContract';
import { createTripCoverPortV2 } from './tripCoverRpc';
import { tripCoverPhotoSelectionDesired } from './tripCoverSelectionContract';
import { createTripCoverPhotoSelectionPort } from './tripCoverSelectionRpc';
import { metadataValueDigest, parseTripMetadataScope } from './tripMetadataCommandContract';
const s = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null, mode: 'write' }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
const config = process.env.FAMILY_COVER_SELECTION335_CONFIG;
it.skipIf(!config)(
  'binds the installed SDK to real335 Auth, compiled verification Edge and owned provider TLS',
  async () => {
    if (!config?.startsWith('/private/tmp/family-cover-selection335-')) throw Error('Owned configuration required');
    const c = JSON.parse(readFileSync(config, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    s.source = c.api;
    const checks: string[] = [],
      calls: string[] = [],
      originals: { command: TripCoverCommandV2; sha256: string; ack: unknown }[] = [];
    let corrupt = false,
      expire = false,
      live = true;
    let sdk: SupabaseClient;
    const raw = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      const edge = u.pathname === '/functions/v1/verify-trip-cover-photo';
      expect(edge || u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/')).toBe(true);
      if (opts.body != null && typeof opts.body !== 'string') throw Error('Only exact JSON accepted');
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      const result = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
        const q = request(
          edge ? new URL('http://127.0.0.1:' + c.edge_port + u.pathname) : u,
          {
            method: opts.method || 'GET',
            headers: {
              ...Object.fromEntries(new Headers(opts.headers).entries()),
              ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (b) => chunks.push(b));
            res.on('end', () => resolve({ status: res.statusCode!, body: Buffer.concat(chunks) }));
          }
        );
        q.on('error', reject);
        q.setTimeout(25000, () => q.destroy(Error('Owned HTTP deadline')));
        if (body) q.write(body);
        q.end();
      });
      calls.push(u.pathname);
      if (edge && result.status === 200 && expire) {
        expire = false;
        live = false;
      }
      if (edge && result.status === 200 && corrupt) {
        corrupt = false;
        const value = JSON.parse(result.body.toString('utf8'));
        value.trip_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        result.body = Buffer.from(JSON.stringify(value));
      }
      return new Response(result.status === 204 ? null : new Uint8Array(result.body), {
        status: result.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const mount = async (session: any, user: string, person: string, family = c.family) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'selection335-' + crypto.randomUUID(),
        },
        global: { fetch: coreHttpsPlannerPackingFetch(raw) },
      });
      s.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
      const identity = await stayAuthIdentity();
      expect(identity.user_id).toBe(user);
      const scope = parseTripMetadataScope({
        version: 1,
        layer: 'published',
        trip_id: c.trip,
        family_id: family,
        user_id: user,
        person_id: person,
        session_id: identity.session_id,
      });
      return { scope, select: createTripCoverPhotoSelectionPort(scope), covers: createTripCoverPortV2(scope) };
    };
    const check = (n: string) => checks.push(n),
      edgeCalls = () => calls.filter((p) => p.endsWith('/verify-trip-cover-photo')).length;
    for (const [k, v] of Object.entries({
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION: 'local-original-v2',
      VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
      VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION: 'local-verified-v1',
    }))
      vi.stubEnv(k, v);
    try {
      let actor = await mount(c.owner_session, c.user, c.person);
      vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', 'wrong');
      let n = calls.length;
      await expect(actor.select.select('SyntheticPhoto1')).rejects.toThrow();
      expect(calls).toHaveLength(n);
      vi.stubEnv('VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION', 'local-verified-v1');
      n = calls.length;
      await expect(actor.select.select('../download')).rejects.toThrow();
      expect(calls).toHaveLength(n);
      check('unqualified_profile_and_invalid_selector_refuse_before_authenticated_HTTP');
      const selected = await actor.select.select('SyntheticPhoto1');
      expect(selected.author.name).toBe('Synthetic Créatrice 東京');
      expect(Object.isFrozen(selected)).toBe(true);
      expect(Object.isFrozen(selected.author)).toBe(true);
      expect(selected).not.toHaveProperty('download_location');
      check('genuine_SDK_compiled_Edge_provider_TLS_and_current_scope_return_exact_verified_credit');
      expect(await actor.select.select('SyntheticPhoto1')).toEqual(selected);
      check('exact_reselection_keeps_one_immutable_fact_and_identity');
      const save = async (photo: typeof selected) => {
        const current = await actor.covers.context(),
          command = await prepareTripCoverCommandV2(
            current,
            tripCoverPhotoSelectionDesired(photo, { trip_id: c.trip, photo_id: 'SyntheticPhoto1' }),
            crypto.randomUUID(),
            actor.scope
          ),
          ack = await actor.covers.save(command);
        originals.push({ command, sha256: await metadataValueDigest(command), ack });
        return ack;
      };
      expect((await save(selected)).changed).toBe(true);
      expect((await save(selected)).changed).toBe(false);
      check('verified_fact_selection_saves_and_exact_same_fact_is_a_noop');
      expect(c.provider_revision_file.startsWith('/private/tmp/family-cover-selection335-')).toBe(true);
      writeFileSync(c.provider_revision_file, 'Updated verified credit');
      const changed = await actor.select.select('SyntheticPhoto1');
      expect(changed.image_url).toBe(selected.image_url);
      expect(changed.fact_id).not.toBe(selected.fact_id);
      expect(changed.fact_sha256).not.toBe(selected.fact_sha256);
      expect(changed.author.name).toBe('Updated verified credit');
      expect((await save(changed)).changed).toBe(true);
      check('same_photo_URL_changed_credit_creates_and_saves_a_distinct_fact');
      corrupt = true;
      await expect(actor.select.select('SyntheticPhoto1')).rejects.toThrow();
      expect(corrupt).toBe(false);
      check('foreign_response_identity_is_withheld_after_real_verification_without_save');
      expire = true;
      await expect(
        withFamilyOperationContext(
          {
            assertCurrent() {
              if (!live) throw Error('Owner ended');
            },
          },
          () => actor.select.select('SyntheticPhoto1')
        )
      ).rejects.toThrow();
      expect(expire).toBe(false);
      live = true;
      check('captured_owner_disposal_withholds_late_verified_reply');
      const beforeRead = edgeCalls();
      s.mode = 'read';
      await expect(actor.select.select('SyntheticPhoto1')).rejects.toBeDefined();
      expect(edgeCalls()).toBe(beforeRead);
      s.mode = 'write';
      check('primary_read_mode_never_dispatches_metadata_registration');
      const rejected = await actor.select.select('Missing').then(
        () => false,
        () => true
      );
      expect(rejected).toBe(true);
      check('provider_refusal_is_not_retried_or_replaced_with_raw_search_URL');
      const old = actor.scope;
      actor = await mount(c.successor_session, c.user, c.person);
      expect(actor.scope.session_id).not.toBe(old.session_id);
      expect(await actor.select.select('SyntheticPhoto1')).toEqual(changed);
      const prior = originals[0],
        count = calls.length;
      await expect(actor.covers.save(prior.command)).rejects.toThrow();
      expect(calls).toHaveLength(count);
      expect((await actor.covers.outcome(prior.command, false)).acknowledgement).toEqual(prior.ack);
      check('successor_can_reverify_and_discover_prior_cover_without_rebinding_its_original');
      const readActor = await mount(c.reader_session, c.reader_user, c.reader_person);
      let before = edgeCalls();
      await expect(readActor.select.select('SyntheticPhoto1')).rejects.toBeDefined();
      expect(edgeCalls()).toBe(before);
      const foreign = await mount(c.foreign_session, c.foreign_user, c.foreign_person, c.foreign_family);
      before = edgeCalls();
      await expect(foreign.select.select('SyntheticPhoto1')).rejects.toBeDefined();
      expect(edgeCalls()).toBe(before);
      check('real_readonly_and_foreign_actors_refuse_before_provider_dispatch');
      actor = await mount(c.successor_session, c.user, c.person);
      expect((await sdk!.auth.getSession()).data.session).not.toBeNull();
      const logout = await raw(c.api + '/auth/v1/logout?scope=global', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + c.successor_session.access_token,
          apikey: c.anon,
          'content-type': 'application/json',
        },
        body: '{}',
      });
      expect(logout.status).toBe(204);
      expect((await sdk!.auth.getSession()).data.session).not.toBeNull();
      before = edgeCalls();
      await expect(actor.select.select('SyntheticPhoto1')).rejects.toBeDefined();
      expect(edgeCalls()).toBe(before);
      check('server_revoked_session_refuses_despite_intact_cached_SDK_identity');
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            checks,
            originals,
            verified: [selected, changed],
            real_HTTP_calls: calls.length,
            verification_HTTP_calls: edgeCalls(),
            website_controls_enabled: false,
            compiled_product: false,
            provider_tracking: false,
            hosted_calls: false,
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      s.client = null;
      s.mode = 'write';
    }
  },
  120000
);
