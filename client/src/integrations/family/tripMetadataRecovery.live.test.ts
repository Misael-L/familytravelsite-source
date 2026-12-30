import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripMetadataWorkspace } from './authenticatedTripMetadataWorkspace';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { metadataBytesDigest } from './tripMetadataCommandContract';
import { checkedTripMetadataEntry, readTripMetadataImage, readTripMetadataJournal } from './tripMetadataJournal';
import { parseTripMetadataUploadFrame } from './tripMetadataUploadFrame';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => 'write' }));
const path = process.env.FAMILY_TRIP_METADATA_RECOVERY_CONFIG;
it.skipIf(!path)(
  'retains header/cover originals and bytes across genuine commit loss, DB reopening, session changes and held-planner recovery',
  async () => {
    if (!path?.startsWith('/private/tmp/family-metadata-recovery327-')) throw Error('Owned local input required');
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
      disposed = false,
      dropAfter = '',
      dropBefore = '',
      disposeAfter = '';
    const calls: string[] = [],
      checks: string[] = [],
      journalBeforeSend: string[] = [];
    const raw = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      const edge = u.pathname === '/functions/v1/save-existing-trip-cover',
        name = u.pathname.split('/').pop()!;
      expect(edge || u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/auth/v1/')).toBe(true);
      const body =
        typeof opts.body === 'string'
          ? Buffer.from(opts.body)
          : opts.body instanceof ArrayBuffer
            ? Buffer.from(opts.body)
            : undefined;
      const args = typeof opts.body === 'string' && u.pathname.startsWith('/rest/v1/') ? JSON.parse(opts.body) : null;
      const command = edge ? parseTripMetadataUploadFrame(opts.body) : args?.p_command;
      if (
        edge ||
        name === 'save_family_trip_header_v1' ||
        name === 'save_family_trip_cover_v1' ||
        args?.p_cancel === true
      ) {
        const e = (await readTripMetadataJournal(captureWriteSession())).entries.find(
          (e) => e.id === command.operation_id
        );
        expect(e).toBeDefined();
        const phase = (await checkedTripMetadataEntry(e!)).phase;
        expect(phase).toBe(args?.p_cancel === true ? 'cancellation_pending' : 'attempted');
        journalBeforeSend.push(phase);
      }
      if (dropBefore === name) {
        dropBefore = '';
        throw Error('Controlled interruption before actual send');
      }
      const destination = edge ? new URL('http://127.0.0.1:' + c.edge_port + u.pathname) : u;
      const response = await new Promise<{ status: number; headers: Record<string, string>; body: Buffer }>(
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
      if (dropAfter === name && response.status === 200) {
        dropAfter = '';
        throw Error('Controlled loss after real server decision');
      }
      if (disposeAfter === name && response.status === 200) {
        disposeAfter = '';
        disposed = true;
      }
      return new Response(response.status === 204 ? null : new Uint8Array(response.body), {
        status: response.status,
        headers: response.headers,
      });
    };
    const mount = async (tokens: typeof c.owner_session) => {
      sdk = createClient(c.api, c.anon, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: coreHttpsPlannerPackingFetch(raw) },
      });
      provider.client = sdk;
      expect((await sdk.auth.setSession(tokens)).error).toBeNull();
    };
    const check = (n: string) => checks.push(n);
    for (const [k, v] of Object.entries({
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION: 'local-preserve-v20',
    }))
      vi.stubEnv(k, v);
    installTestLocks();
    _resetNetworkMode();
    let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    try {
      await mount(c.owner_session);
      const f = await familyImportFixture({
        ...importOwner,
        native_user: 193327,
        source: c.api,
        user_id: c.user,
        family_id: c.family,
        person_id: c.person,
      });
      fixture = f;
      await f.repo.session();
      (await f.repo.views()).ids.register('trip', c.trip);
      vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('No active-only parent read for recovery'));
      const env = { source: () => provider.source, disposed: () => disposed, canDispatch: () => true },
        open = () => createAuthenticatedTripMetadataWorkspace(f.repo, env, c.trip);
      const reopen = async () => {
        detachOfflineDatabase();
        await reopenForUser(193327);
        return open();
      };
      const makeHeader = async (w: Awaited<ReturnType<typeof open>>, notes: string) =>
        w.prepare({
          operation_id: crypto.randomUUID(),
          context: await w.observe('header'),
          desired: {
            kind: 'header',
            fields: { name: 'Durable reviewed Trip', notes, occasion: 'vacation', reminder_days: 3 },
          },
        });
      let w = await open();
      const header = await makeHeader(w, 'Header survives an uncertain response');
      dropAfter = 'save_family_trip_header_v1';
      await expect(w.submit(header)).rejects.toBeDefined();
      const attempted = (await w.entries()).find((e) => e.id === header.id)!;
      expect((await checkedTripMetadataEntry(attempted)).phase).toBe('attempted');
      const originalBytes = JSON.stringify(attempted);
      w = await reopen();
      const recovered = (await w.entries()).find((e) => e.id === header.id)!;
      expect(JSON.stringify(recovered)).toBe(originalBytes);
      const sends = calls.filter((p) => p.endsWith('/save_family_trip_header_v1')).length;
      const committed = await w.inspect(recovered);
      expect((await checkedTripMetadataEntry(committed)).phase).toBe('committed');
      expect(calls.filter((p) => p.endsWith('/save_family_trip_header_v1'))).toHaveLength(sends);
      expect(await w.readCurrent(committed)).toMatchObject({
        header: { notes: 'Header survives an uncertain response' },
      });
      check('closed_DB_reopens_exact_header_original_and_inspects_lost_commit_without_send');
      const image = Uint8Array.from(Buffer.from(c.image, 'base64')),
        hash = await metadataBytesDigest(image.buffer);
      const cover = await w.prepare({
        operation_id: crypto.randomUUID(),
        context: await w.observe('cover'),
        desired: {
          kind: 'cover',
          desired: { kind: 'upload', sha256: hash, mime_type: 'image/png', byte_size: image.length },
        },
        image: image.buffer,
      });
      expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
      dropAfter = 'save-existing-trip-cover';
      await expect(w.submit(cover)).rejects.toBeDefined();
      const uploadAttempt = (await w.entries()).find((e) => e.id === cover.id)!;
      expect((await checkedTripMetadataEntry(uploadAttempt)).phase).toBe('attempted');
      expect(new Uint8Array(await readTripMetadataImage(captureWriteSession(), uploadAttempt))).toEqual(image);
      await mount(c.successor_session);
      w = await reopen();
      const old = (await w.entries()).find((e) => e.id === cover.id)!,
        before = calls.length;
      await expect(w.retry(old)).rejects.toThrow();
      expect(calls).toHaveLength(before);
      const covered = await w.inspect(old);
      expect((await checkedTripMetadataEntry(covered)).phase).toBe('committed');
      expect(await w.readCurrent(covered)).toMatchObject({ cover: { kind: 'private', sha256: hash } });
      expect(new Uint8Array(await readTripMetadataImage(captureWriteSession(), covered))).toEqual(image);
      check('successor_session_recovers_exact_image_and_inspects_old_upload_without_retry');
      const neverSent = await makeHeader(w, 'Unsent request stopped locally');
      const recovery = createPlannerCommandRecovery(f.repo, c.trip, {
        source: () => provider.source,
        current: () => !disposed,
      });
      const n = calls.length,
        task = await recovery.inspect();
      expect(task).not.toBeNull();
      expect(calls).toHaveLength(n);
      expect(await task!.retry()).toBe('cancelled');
      expect(calls).toHaveLength(n);
      expect((await checkedTripMetadataEntry((await w.entries()).find((e) => e.id === neverSent.id)!)).phase).toBe(
        'withdrawn'
      );
      check('actual_held_planner_discovers_and_withdraws_prepared_original_without_HTTP');
      const uncertain = await makeHeader(w, 'Cancellation remains durable');
      dropBefore = 'save_family_trip_header_v1';
      await expect(w.submit(uncertain)).rejects.toBeDefined();
      const failed = (await w.entries()).find((e) => e.id === uncertain.id)!;
      expect((await checkedTripMetadataEntry(failed)).phase).toBe('attempted');
      dropAfter = 'get_family_trip_header_outcome_v1';
      await expect(w.cancel(failed)).rejects.toBeDefined();
      const stopping = (await w.entries()).find((e) => e.id === failed.id)!;
      expect((await checkedTripMetadataEntry(stopping)).phase).toBe('cancellation_pending');
      w = await reopen();
      const coldStop = (await w.entries()).find((e) => e.id === stopping.id)!;
      await expect(w.retry(coldStop)).rejects.toThrow();
      expect((await checkedTripMetadataEntry(await w.inspect(coldStop))).phase).toBe('cancelled');
      check('lost_cancellation_reply_survives_reopen_and_never_rearms_a_send');
      const late = await makeHeader(w, 'Committed while the editor closed');
      disposeAfter = 'save_family_trip_header_v1';
      await expect(w.submit(late)).rejects.toBeDefined();
      disposed = false;
      w = await open();
      const savedLate = (await w.entries()).find((e) => e.id === late.id)!;
      expect((await checkedTripMetadataEntry(savedLate)).phase).toBe('attempted');
      expect((await checkedTripMetadataEntry(await w.inspect(savedLate))).phase).toBe('committed');
      check('disposed_UI_cannot_publish_or_settle_late_success_and_new_owner_can_inspect');
      const clear = await w.prepare({
        operation_id: crypto.randomUUID(),
        context: await w.observe('cover'),
        desired: { kind: 'cover', desired: { kind: 'clear' } },
      });
      const cleared = await w.submit(clear);
      expect((await checkedTripMetadataEntry(cleared)).phase).toBe('committed');
      expect(await w.readCurrent(cleared)).toMatchObject({ cover: { kind: 'none' } });
      expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
      expect(new Uint8Array(await readTripMetadataImage(captureWriteSession(), covered))).toEqual(image);
      check('clear_keeps_registered_and_local_original_image_bytes');
      const count = calls.length,
        result = await prepareOriginalWorkExport();
      try {
        const exportFile = JSON.parse(await result.blob.text());
        expect(exportFile.format).toBe('family.original-work.v9');
        const payload = JSON.parse(exportFile.payload);
        expect(payload.native_version).toBe(19);
        expect(payload.automatic_replay).toBe(false);
        expect(payload.counts.trip_metadata_images).toBe(1);
        const binary = payload.graph.nodes.find((n: { kind: string }) => n.kind === 'array-buffer');
        expect(binary.sha256).toBe(hash);
        expect(Buffer.from(binary.bytes, 'base64')).toEqual(Buffer.from(image));
        expect(exportFile.payload).toContain('family.original-command-archive.v28');
      } finally {
        result.dispose();
      }
      expect(calls).toHaveLength(count);
      check('version9_local_export_preserves_complete_originals_and_binary_without_network_or_replay');
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      expect(f.repo.tripHeader).not.toHaveBeenCalled();
      expect(journalBeforeSend.length).toBeGreaterThan(0);
      expect(journalBeforeSend).toContain('cancellation_pending');
      check('every_send_follows_durable_attempt_or_cancellation_marker_and_no_active_parent_read');
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            checks,
            real_HTTP_calls: calls.length,
            durable_pre_send_checks: journalBeforeSend.length,
            local_images: await offlineDb.familyTripMetadataImages.count(),
            native_version: 19,
            archive_version: 28,
            export_version: 9,
            hosted_calls: false,
            exact_compiled_website: false,
            actual_editor_UI_qualified: false,
            real_browser_IDB_qualified: false,
            topology_mapping:
              'Fixed function path to owned loopback Edge port; exact original command and bytes unchanged',
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      if (fixture) await fixture.close();
      provider.client = null;
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      _resetNetworkMode();
    }
  },
  180000
);
