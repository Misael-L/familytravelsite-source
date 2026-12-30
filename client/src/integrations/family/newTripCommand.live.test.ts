import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { parseNewTripCommand, parseNewTripScope, type NewTripAck, type NewTripCommand } from './newTripCommandContract';
import { createNewTripPort } from './newTripRpc';
import { parseNewTripUploadFrame } from './newTripUploadFrame';
import { metadataBytesDigest } from './tripMetadataCommandContract';
const s = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null, mode: 'write' }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
const config = process.env.FAMILY_NEW_TRIP_TRANSPORT338_CONFIG;
it.skipIf(!config)(
  'uses the installed SDK/boundary and compiled New Trip upload with genuine Auth338',
  async () => {
    if (!config?.startsWith('/private/tmp/family-new-trip-transport338-')) throw Error('Owned config required');
    const c = JSON.parse(readFileSync(config, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    s.source = c.api;
    const checks: string[] = [],
      calls: string[] = [],
      originals: any[] = [];
    let drop = '',
      before = '',
      disposed = false;
    let sdk: SupabaseClient;
    const raw = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const u = new URL(input instanceof Request ? input.url : String(input));
      expect(u.origin).toBe(c.api);
      const edge = u.pathname === '/functions/v1/save-new-trip-cover';
      expect(edge || u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/')).toBe(true);
      const name = u.pathname.split('/').pop(),
        body =
          typeof init.body === 'string'
            ? Buffer.from(init.body)
            : init.body instanceof ArrayBuffer
              ? Buffer.from(init.body)
              : undefined;
      if (edge) expect(parseNewTripUploadFrame(init.body).command.cover.kind).toBe('upload');
      if (before === name) {
        before = '';
        throw Error('Owned interruption before send');
      }
      const result = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
        const q = request(
          edge ? new URL('http://127.0.0.1:' + c.edge_port + u.pathname) : u,
          {
            method: init.method || 'GET',
            headers: {
              ...Object.fromEntries(new Headers(init.headers).entries()),
              ...(body ? { 'content-length': String(body.length) } : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (b) => chunks.push(b));
            res.on('end', () => resolve({ status: res.statusCode!, body: Buffer.concat(chunks) }));
          }
        );
        q.on('error', reject);
        q.setTimeout(45000, () => q.destroy(Error('Owned HTTP timeout')));
        if (body) q.write(body);
        q.end();
      });
      calls.push(u.pathname);
      if (drop === name && result.status === 200) {
        drop = '';
        throw Error('Owned lost acknowledgement');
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
          storageKey: 'new-trip338-' + randomUUID(),
        },
        global: { fetch: coreHttpsPlannerPackingFetch(raw) },
      });
      s.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
      const who = await stayAuthIdentity();
      expect(who.user_id).toBe(c.user);
      const scope = parseNewTripScope({
        version: 1,
        layer: 'proposal',
        family_id: c.family,
        user_id: c.user,
        person_id: c.person,
        session_id: who.session_id,
      });
      return { scope, port: createNewTripPort(scope) };
    };
    const make = (scope: any, cover: any = { kind: 'none' }) =>
      parseNewTripCommand({
        format: 'family.new-trip-command.v1',
        operation_id: randomUUID(),
        scope,
        fields: {
          name: 'SDK exact creation 東京',
          notes: 'Exact\nnotes',
          start_date: null,
          end_date: null,
          day_count: 7,
          country_ids: [c.country],
          place_ids: [c.place],
          traveler_person_ids: [c.person],
          primary_country_id: c.country,
          occasion: 'trip',
          reminder_days: 3,
          currency_code: 'EUR',
        },
        cover,
      });
    const check = (name: string) => checks.push(name);
    const remember = (command: NewTripCommand, acknowledgement: NewTripAck, coverAcknowledgement: any = null) => {
      const row = { command, acknowledgement, coverAcknowledgement };
      originals.push(row);
      return row;
    };
    for (const [k, v] of Object.entries({
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_NEW_TRIP_UPLOAD_QUALIFICATION: 'local-inspected-v1',
      VITE_FAMILY_NEW_TRIP_EXPORT_QUALIFICATION: 'local-preserve-v23',
    }))
      vi.stubEnv(k, v);
    try {
      const first = await mount(c.owner_session);
      expect((await first.port.context()).scope).toEqual(first.scope);
      const none = make(first.scope);
      let n = calls.filter((x) => x.endsWith('/create_family_new_trip_v1')).length;
      drop = 'create_family_new_trip_v1';
      await expect(first.port.create(none)).rejects.toBeDefined();
      expect(calls.filter((x) => x.endsWith('/create_family_new_trip_v1'))).toHaveLength(n + 1);
      const recovered = await first.port.outcome(none, false);
      expect(recovered.status).toBe('committed');
      remember(none, recovered.acknowledgement as NewTripAck);
      check('lost_creation_reply_recovers_one_exact_original_without_resend');
      const remote = make(first.scope, { kind: 'external', fact_id: c.fact.id, fact_sha256: c.fact.sha256 });
      remember(remote, await first.port.create(remote));
      check('verified_provider_selection_uses_exact_typed_creation');
      const b = Uint8Array.from(Buffer.from(c.image, 'base64')),
        manifest = {
          kind: 'upload',
          sha256: await metadataBytesDigest(b.buffer),
          mime_type: 'image/png',
          byte_size: b.length,
        };
      const binary = make(first.scope, manifest),
        parent = await first.port.create(binary);
      const stored = remember(binary, parent);
      n = calls.filter((x) => x.endsWith('/save-new-trip-cover')).length;
      drop = 'save-new-trip-cover';
      await expect(first.port.upload(binary, parent, b.buffer)).rejects.toBeDefined();
      expect(calls.filter((x) => x.endsWith('/save-new-trip-cover'))).toHaveLength(n + 1);
      const imageOutcome = await first.port.coverOutcome(binary, parent, false);
      expect(imageOutcome.status).toBe('applied');
      stored.coverAcknowledgement = imageOutcome.acknowledgement;
      expect((await first.port.outcome(binary, false)).acknowledgement).toEqual(parent);
      check('lost_binary_reply_recovers_image_without_changing_creation_receipt');
      const unknown = make(first.scope);
      before = 'create_family_new_trip_v1';
      await expect(first.port.create(unknown)).rejects.toBeDefined();
      expect((await first.port.outcome(unknown, false)).status).toBe('unknown');
      const pending = make(first.scope, manifest),
        pendingAck = await first.port.create(pending),
        pendingRow = remember(pending, pendingAck);
      const later = await mount(c.successor_session);
      expect(later.scope.session_id).not.toBe(first.scope.session_id);
      n = calls.length;
      await expect(later.port.create(unknown)).rejects.toThrow();
      await expect(async () => later.port.upload(pending, pendingAck, b.buffer)).rejects.toThrow();
      expect(calls).toHaveLength(n);
      expect((await later.port.outcome(none, false)).acknowledgement).toEqual(recovered.acknowledgement);
      const stopped = await later.port.outcome(unknown, true);
      expect(stopped.status).toBe('cancelled');
      remember(unknown, stopped.acknowledgement as NewTripAck);
      pendingRow.coverAcknowledgement = (await later.port.coverOutcome(pending, pendingAck, true)).acknowledgement;
      expect(pendingRow.coverAcknowledgement.status).toBe('cancelled');
      check('later_session_inspects_and_stops_without_old_session_creation_or_upload');
      const ended = make(later.scope);
      await expect(
        withFamilyOperationContext(
          {
            assertCurrent() {
              if (disposed) throw Error('Ended owner');
            },
          },
          () => {
            disposed = true;
            return later.port.create(ended);
          }
        )
      ).rejects.toThrow();
      disposed = false;
      check('ended_lifecycle_owner_cannot_dispatch_creation');
      const stop = make(later.scope);
      const denied = await sdk!.rpc('complete_family_new_trip_cover_v2', { p_command: stop });
      expect(denied.error).toBeTruthy();
      check('installed_SDK_boundary_refuses_raw_cover_completion');
      writeFileSync(
        c.proof,
        JSON.stringify({
          complete: true,
          checks,
          originals,
          calls,
          auth_is_real: true,
          compiled_Edge_uploads: calls.filter((x) => x.endsWith('/save-new-trip-cover')).length,
          automatic_retries: 0,
        }) + '\n'
      );
    } finally {
      s.client = null;
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  },
  120000
);
