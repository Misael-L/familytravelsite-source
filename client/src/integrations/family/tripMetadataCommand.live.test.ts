import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { _resetNetworkMode } from '../../sync/networkMode';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { metadataBytesDigest, parseTripMetadataScope, prepareTripMetadataCommand } from './tripMetadataCommandContract';
import { createTripMetadataPort } from './tripMetadataRpc';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
// Local request policy only; the exact compiled website profile is a later gate.
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => 'write' }));
const path = process.env.FAMILY_TRIP_METADATA_COMMAND_CONFIG;
it.skipIf(!path)(
  'runs reviewed header/cover commands and original outcomes on genuine schema327 services',
  async () => {
    if (!path?.startsWith('/private/tmp/family-metadata-command327-'))
      throw Error('Owned local configuration required');
    const c = JSON.parse(readFileSync(path, 'utf8')) as {
      api: string;
      anon: string;
      family: string;
      trip: string;
      user: string;
      person: string;
      edge_port: number;
      image: string;
      owner_session: { access_token: string; refresh_token: string };
      successor_session: { access_token: string; refresh_token: string };
      proof: string;
    };
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    let sdk: SupabaseClient,
      drop = '';
    const calls: string[] = [],
      checks: string[] = [];
    const raw = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      const edge = u.pathname === '/functions/v1/save-existing-trip-cover';
      expect(edge || u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/auth/v1/')).toBe(true);
      const body =
        typeof opts.body === 'string'
          ? Buffer.from(opts.body)
          : opts.body instanceof ArrayBuffer
            ? Buffer.from(opts.body)
            : undefined;
      if (opts.body !== undefined && opts.body !== null) expect(body).toBeDefined();
      const destination = edge ? new URL('http://127.0.0.1:' + c.edge_port + u.pathname) : u;
      const r = await new Promise<{ status: number; headers: Record<string, string>; body: Buffer }>(
        (resolve, reject) => {
          const q = request(
            destination,
            {
              method: opts.method || 'GET',
              headers: {
                ...Object.fromEntries(new Headers(opts.headers).entries()),
                ...(body ? { 'content-length': String(body.length) } : {}),
              },
            },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (b) => chunks.push(b));
              res.on('end', () =>
                resolve({
                  status: res.statusCode!,
                  headers: { 'content-type': String(res.headers['content-type'] || 'application/json') },
                  body: Buffer.concat(chunks),
                })
              );
            }
          );
          q.on('error', reject);
          q.setTimeout(60000, () => q.destroy(Error('Owned HTTP deadline')));
          if (body) q.write(body);
          q.end();
        }
      );
      calls.push(u.pathname);
      if (drop && u.pathname.endsWith('/' + drop) && r.status === 200) {
        drop = '';
        throw Error('Owned interruption after server completion');
      }
      return new Response(r.status === 204 ? null : new Uint8Array(r.body), { status: r.status, headers: r.headers });
    };
    const check = (name: string) => checks.push(name);
    const mount = async (session: typeof c.owner_session) => {
      sdk = createClient(c.api, c.anon, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: coreHttpsPlannerPackingFetch(raw) },
      });
      provider.client = sdk;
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
      return { scope, port: createTripMetadataPort(scope) };
    };
    const flags = {
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION: 'local-preserve-v20',
    };
    for (const [k, v] of Object.entries(flags)) vi.stubEnv(k, v);
    _resetNetworkMode();
    try {
      let current = await mount(c.owner_session);
      const makeHeader = async (notes: string | null) =>
        prepareTripMetadataCommand(
          await current.port.context('header'),
          { kind: 'header', fields: { name: 'Reviewed café trip', notes, occasion: 'vacation', reminder_days: 3 } },
          randomUUID(),
          current.scope
        );
      const original = await makeHeader('Original reviewed note');
      expect(await current.port.save(original)).toMatchObject({ status: 'committed', changed: true });
      expect(await current.port.context('header')).toMatchObject({
        header: { name: 'Reviewed café trip', notes: 'Original reviewed note' },
      });
      check('exact_reviewed_header_commit_and_current_read');
      const same = await makeHeader('Original reviewed note');
      expect(await current.port.save(same)).toMatchObject({ changed: false });
      check('header_noop_retains_original_without_revision_bump');
      for (const notes of [null, '']) {
        const command = await makeHeader(notes);
        await current.port.save(command);
        expect(await current.port.context('header')).toMatchObject({ header: { notes } });
      }
      check('null_and_empty_notes_remain_distinct');
      const lost = await makeHeader('Committed despite lost reply'),
        before = calls.filter((p) => p.endsWith('/save_family_trip_header_v1')).length;
      drop = 'save_family_trip_header_v1';
      await expect(current.port.save(lost)).rejects.toBeDefined();
      expect(calls.filter((p) => p.endsWith('/save_family_trip_header_v1'))).toHaveLength(before + 1);
      expect(await current.port.outcome(lost, false)).toMatchObject({ status: 'committed' });
      expect(calls.filter((p) => p.endsWith('/save_family_trip_header_v1'))).toHaveLength(before + 1);
      check('lost_header_reply_recovers_original_without_resending');
      const makeCover = async (
        desired:
          | { kind: 'clear' }
          | { kind: 'remote'; url: string }
          | { kind: 'upload'; sha256: string; mime_type: 'image/png'; byte_size: number }
      ) =>
        prepareTripMetadataCommand(
          await current.port.context('cover'),
          { kind: 'cover', desired },
          randomUUID(),
          current.scope
        );
      const remote = await makeCover({ kind: 'remote', url: 'https://images.example.invalid/reviewed.png' });
      expect(await current.port.save(remote)).toMatchObject({ changed: true });
      check('remote_cover_uses_exact_reviewed_reference');
      const image = Uint8Array.from(Buffer.from(c.image, 'base64')),
        hash = await metadataBytesDigest(image.buffer);
      const upload = await makeCover({ kind: 'upload', sha256: hash, mime_type: 'image/png', byte_size: image.length });
      await expect(current.port.save(upload)).rejects.toThrow();
      const sent = await current.port.upload(upload, image.buffer);
      expect(sent).toMatchObject({ status: 'committed', changed: true });
      expect(sent.format).toBe('family.trip-cover-ack.v1');
      if (sent.format !== 'family.trip-cover-ack.v1') throw Error('Cover required');
      expect(await current.port.context('cover')).toMatchObject({
        cover: { kind: 'private', file_id: sent.file_id, sha256: hash },
      });
      check('binary_upload_passes_real_inspector_and_selects_registered_file');
      const again = await makeCover({ kind: 'upload', sha256: hash, mime_type: 'image/png', byte_size: image.length });
      expect(await current.port.upload(again, image.buffer)).toMatchObject({ changed: false, file_id: sent.file_id });
      check('same_bytes_reselection_preserves_file_identity');
      const clear = await makeCover({ kind: 'clear' });
      drop = 'save_family_trip_cover_v1';
      await expect(current.port.save(clear)).rejects.toBeDefined();
      expect(await current.port.outcome(clear, false)).toMatchObject({ status: 'committed' });
      expect(await current.port.context('cover')).toMatchObject({ cover: { kind: 'none' } });
      check('lost_clear_reply_inspects_without_reupload_or_resend');
      const stopped = await makeCover({
        kind: 'upload',
        sha256: hash,
        mime_type: 'image/png',
        byte_size: image.length,
      });
      expect(await current.port.outcome(stopped, true)).toMatchObject({ status: 'cancelled' });
      await expect(current.port.upload(stopped, image.buffer)).rejects.toBeDefined();
      check('cancelled_upload_stays_cancelled_at_real_Edge_preflight');
      const pending = await makeHeader('Abandoned exact original');
      const previous = pending.scope.session_id;
      current = await mount(c.successor_session);
      expect(current.scope.session_id).not.toBe(previous);
      const n = calls.length;
      await expect(current.port.save(pending)).rejects.toThrow();
      expect(calls).toHaveLength(n);
      expect(await current.port.outcome(pending, false)).toMatchObject({ status: 'unknown' });
      expect(await current.port.outcome(pending, true)).toMatchObject({
        status: 'cancelled',
        acknowledgement: { original_session_id: previous },
      });
      check('successor_session_inspects_and_cancels_without_rebasing_or_sending');
      const n2 = calls.length;
      vi.stubEnv('VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION', '');
      await expect(current.port.context('header')).rejects.toThrow();
      expect(calls).toHaveLength(n2);
      vi.stubEnv('VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION', 'local-original-v1');
      check('profile_loss_prevents_authenticated_I_O');
      expect((await sdk!.auth.signOut({ scope: 'local' })).error).toBeNull();
      await expect(current.port.context('header')).rejects.toThrow();
      check('signed_out_session_cannot_read_or_save');
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            checks,
            real_HTTP_calls: calls.length,
            header_save_HTTP_calls: calls.filter((p) => p.endsWith('/save_family_trip_header_v1')).length,
            cover_save_HTTP_calls: calls.filter((p) => p.endsWith('/save_family_trip_cover_v1')).length,
            cover_Edge_HTTP_calls: calls.filter((p) => p === '/functions/v1/save-existing-trip-cover').length,
            hosted_calls: false,
            exact_compiled_website: false,
            ordinary_editor_UI_qualified: false,
            SDK_boundary_qualified: true,
            topology_mapping:
              'Fixed function path to nonce-owned Edge loopback port; exact request method/headers/body and actual Auth/REST/Storage unchanged',
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      provider.client = null;
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      _resetNetworkMode();
    }
  },
  150000
);
