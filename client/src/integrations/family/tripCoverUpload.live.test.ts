import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import {
  clearTripData,
  deleteCurrentUserDb,
  detachOfflineDatabase,
  offlineDb,
  reopenForUser,
} from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripCoverWorkspaceV2 } from './authenticatedTripCoverWorkspace';
import { createAuthenticatedTripMetadataWorkspace } from './authenticatedTripMetadataWorkspace';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import { type TripCoverDesiredV2 } from './tripCoverCommandContract';
import { createTripCoverPortV2 } from './tripCoverRpc';
import { parseTripCoverUploadFrameV2 } from './tripCoverUploadFrame';
import { metadataBytesDigest, metadataValueDigest, parseTripMetadataScope } from './tripMetadataCommandContract';
import {
  checkedTripCoverEntryV2,
  checkedTripMetadataEntry,
  readTripMetadataImage,
  readTripMetadataJournal,
} from './tripMetadataJournal';
const s = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null, mode: 'write' }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
const config = process.env.FAMILY_COVER_UPLOAD335_CONFIG;
it.skipIf(!config)(
  'uses genuine335 Auth/REST for observed provider commands, lost replies and successor recovery',
  async () => {
    if (!config?.startsWith('/private/tmp/family-cover-upload335-')) throw Error('Owned configuration required');
    const c = JSON.parse(readFileSync(config, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    s.source = c.api;
    const checks: string[] = [],
      calls: string[] = [],
      originals: any[] = [];
    let sdk: SupabaseClient,
      drop = '',
      dropBefore = '',
      disposed = false,
      disposeAfter = '';
    let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    const persistedBeforeSend: string[] = [];
    const raw = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      const edge = u.pathname === '/functions/v1/save-existing-trip-cover';
      expect(edge || u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/')).toBe(true);
      const body =
        typeof opts.body === 'string'
          ? Buffer.from(opts.body)
          : opts.body instanceof ArrayBuffer
            ? Buffer.from(opts.body)
            : undefined;
      const args = body && u.pathname.startsWith('/rest/v1/') ? JSON.parse(body.toString('utf8')) : null;
      const name = u.pathname.split('/').pop();
      const command = edge ? parseTripCoverUploadFrameV2(opts.body) : args?.p_command;
      if (edge || name === 'save_family_trip_cover_v2' || args?.p_cancel === true) {
        const entry = (await readTripMetadataJournal(captureWriteSession())).entries.find(
          (e) => e.id === command.operation_id
        );
        expect(entry).toBeDefined();
        const phase = (await checkedTripCoverEntryV2(entry!)).phase;
        expect(phase).toBe(args?.p_cancel === true ? 'cancellation_pending' : 'attempted');
        persistedBeforeSend.push(phase);
      }
      if (dropBefore === name) {
        dropBefore = '';
        throw Error('Owned interruption before server send');
      }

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
      if (disposeAfter === u.pathname.split('/').pop() && result.status === 200) {
        disposeAfter = '';
        disposed = true;
      }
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
      await mount(c.owner_session);
      installTestLocks();
      const nativeUser = 193336,
        f = await familyImportFixture({
          ...importOwner,
          native_user: nativeUser,
          source: c.api,
          user_id: c.user,
          family_id: c.family,
          person_id: c.person,
        });
      fixture = f;
      await f.repo.session();
      const native = (await f.repo.views()).ids.register('trip', c.trip);
      vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('No active-only header for recovery'));
      const env = { source: () => s.source, disposed: () => disposed, canDispatch: () => true },
        open = () => createAuthenticatedTripCoverWorkspaceV2(f.repo, env, c.trip);
      const reopen = async () => {
        detachOfflineDatabase();
        await reopenForUser(nativeUser);
        return open();
      };
      const bytes = Uint8Array.from(Buffer.from(c.image, 'base64')),
        digest = await metadataBytesDigest(bytes.buffer);
      const legacy = await createAuthenticatedTripMetadataWorkspace(f.repo, env, c.trip);
      const legacyImage = await legacy.prepare({
        context: await legacy.observe('cover'),
        operation_id: randomUUID(),
        desired: {
          kind: 'cover',
          desired: { kind: 'upload', sha256: digest, mime_type: 'image/png', byte_size: bytes.length },
        },
        image: bytes.buffer,
      });
      await legacy.withdraw(legacyImage);
      const legacyWrite = await legacy.prepare({
        context: await legacy.observe('cover'),
        operation_id: randomUUID(),
        desired: { kind: 'cover', desired: { kind: 'remote', url: 'https://images.example.invalid/retained-v1.png' } },
      });
      const legacyDone = await legacy.submit(legacyWrite);
      expect((await checkedTripMetadataEntry(legacyDone)).phase).toBe('committed');
      check('v1_original_and_image_are_retained_before29_upgrade');
      let w = await open();
      const make = async (work: Awaited<ReturnType<typeof open>>, fact: any) =>
        work.prepare({ context: await work.observe(), desired: selected(fact), operation_id: randomUUID() });
      const first = await make(w, c.facts[0]);
      drop = 'save_family_trip_cover_v2';
      await expect(w.submit(first)).rejects.toBeDefined();
      const attempted = (await w.entries()).find((e) => e.id === first.id)!;
      expect((await checkedTripCoverEntryV2(attempted)).phase).toBe('attempted');
      const exact = JSON.stringify(attempted);
      w = await reopen();
      const cold = (await w.entries()).find((e) => e.id === first.id)!;
      expect(JSON.stringify(cold)).toBe(exact);
      const saves = () => calls.filter((n) => n.endsWith('/save_family_trip_cover_v2')).length;
      const sent = saves(),
        done = await w.inspect(cold);
      expect((await checkedTripCoverEntryV2(done)).phase).toBe('committed');
      expect(saves()).toBe(sent);
      expect(await w.readCurrent(done)).toMatchObject({ cover: { kind: 'external', fact_id: c.facts[0].id } });
      check('cold_reopen_preserves_exact_attempt_and_recovers_committed_v2_without_resend');
      const unsent = await make(w, c.facts[1]),
        count = calls.length,
        recovery = createPlannerCommandRecovery(f.repo, c.trip, { source: () => s.source, current: () => !disposed }),
        task = await recovery.inspect();
      expect(task?.action).toBe('family.trip-cover-command.v2');
      expect(calls).toHaveLength(count);
      setForcedOffline(true);
      expect(await task!.retry()).toBe('cancelled');
      setForcedOffline(false);
      expect(calls).toHaveLength(count);
      expect((await checkedTripCoverEntryV2((await w.entries()).find((e) => e.id === unsent.id)!)).phase).toBe(
        'withdrawn'
      );
      check('held_planner_discovers_and_withdraws_prepared_v2_without_HTTP');
      const stop = await make(w, c.facts[1]);
      dropBefore = 'save_family_trip_cover_v2';
      await expect(w.submit(stop)).rejects.toBeDefined();
      const uncertain = (await w.entries()).find((e) => e.id === stop.id)!;
      expect((await checkedTripCoverEntryV2(await w.inspect(uncertain))).phase).toBe('attempted');
      drop = 'get_family_trip_cover_outcome_v2';
      await expect(w.cancel(uncertain)).rejects.toBeDefined();
      const cancelling = (await w.entries()).find((e) => e.id === stop.id)!;
      expect((await checkedTripCoverEntryV2(cancelling)).phase).toBe('cancellation_pending');
      w = await reopen();
      const cancelled = await w.inspect((await w.entries()).find((e) => e.id === stop.id)!);
      expect((await checkedTripCoverEntryV2(cancelled)).phase).toBe('cancelled');
      check('lost_cancellation_reply_keeps_marker_and_recovers_terminal_fact_identity');
      const late = await make(w, c.facts[1]);
      disposeAfter = 'save_family_trip_cover_v2';
      await expect(w.submit(late)).rejects.toBeDefined();
      disposed = false;
      await mount(c.successor_session);
      w = await reopen();
      const pending = (await w.entries()).find((e) => e.id === late.id)!,
        beforeRetry = calls.length;
      await expect(w.retry(pending)).rejects.toThrow();
      expect(calls).toHaveLength(beforeRetry);
      const recovered = await w.inspect(pending);
      expect((await checkedTripCoverEntryV2(recovered)).phase).toBe('committed');
      check('successor_recovers_commit_after_owner_disposal_without_rebasing_or_retry');
      const old = await createAuthenticatedTripMetadataWorkspace(f.repo, env, c.trip);
      expect((await old.entries()).some((e) => e.id === legacyDone.id)).toBe(true);
      expect((await old.inspect(legacyDone)).state).toBe('committed');
      check('v1_terminal_original_stays_recoverable_inside_mixed29_journal');
      const upload = await w.prepare({
        context: await w.observe(),
        operation_id: randomUUID(),
        desired: { kind: 'upload', sha256: digest, mime_type: 'image/png', byte_size: bytes.length },
        image: bytes.buffer,
      });
      const beforeUpload = calls.length;
      await expect(w.submit(upload)).rejects.toThrow();
      expect(calls).toHaveLength(beforeUpload);
      const withdrawn = await w.withdraw(upload);
      expect((await checkedTripCoverEntryV2(withdrawn)).phase).toBe('withdrawn');
      expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
      expect(
        new Uint8Array(
          await readTripMetadataImage(
            captureWriteSession(),
            (await readTripMetadataJournal(captureWriteSession())).entries.find((e) => e.id === legacyImage.id)!
          )
        )
      ).toEqual(bytes);
      expect(new Uint8Array(await readTripMetadataImage(captureWriteSession(), withdrawn))).toEqual(bytes);
      check('v1_v2_share_exact_image_bytes_while_unqualified_upload_dispatch_is_closed');
      vi.stubEnv('VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION', 'local-inspected-v2');
      const makeUpload = async () =>
        w.prepare({
          context: await w.observe(),
          operation_id: randomUUID(),
          desired: { kind: 'upload', sha256: digest, mime_type: 'image/png', byte_size: bytes.length },
          image: bytes.buffer,
        });
      const binary = await makeUpload();
      drop = 'save-existing-trip-cover';
      let binaryError: any;
      try {
        await w.submit(binary);
      } catch (error) {
        binaryError = error;
      }
      expect(binaryError).toBeDefined();
      if (drop) {
        let detail: unknown;
        if (binaryError?.context instanceof Response) detail = await binaryError.context.clone().text();
        else if (binaryError?.context instanceof Error)
          detail = {
            name: binaryError.context.name,
            message: binaryError.context.message,
            stack: binaryError.context.stack,
          };
        throw Error(
          'Owned binary dispatch failed before injected commit loss: ' +
            JSON.stringify({ name: binaryError?.name, message: binaryError?.message, detail, calls: calls.slice(-5) })
        );
      }
      expect(drop).toBe(''); // Prove the injected loss happened after a real committed Edge response.
      const lostBinary = (await w.entries()).find((e) => e.id === binary.id)!;
      expect((await checkedTripCoverEntryV2(lostBinary)).phase).toBe('attempted');
      w = await reopen();
      const sentUploads = calls.filter((n) => n.endsWith('/save-existing-trip-cover')).length;
      const confirmed = await w.inspect((await w.entries()).find((e) => e.id === binary.id)!);
      expect((await checkedTripCoverEntryV2(confirmed)).phase).toBe('committed');
      expect(calls.filter((n) => n.endsWith('/save-existing-trip-cover'))).toHaveLength(sentUploads);
      const current = await w.readCurrent(confirmed);
      expect(current.cover).toMatchObject({
        kind: 'private',
        sha256: digest,
        mime_type: 'image/png',
        byte_size: bytes.length,
      });
      check('genuine_inspected_binary_commit_lost_reply_cold_recovers_exact_registered_bytes_without_resend');
      const sameImage = await makeUpload();
      const noOp = await w.submit(sameImage);
      expect((await checkedTripCoverEntryV2(noOp)).outcome?.acknowledgement?.changed).toBe(false);
      check('same_v1_v2_image_bytes_reuse_registered_file_without_revision');
      const interrupted = await makeUpload();
      dropBefore = 'save-existing-trip-cover';
      await expect(w.submit(interrupted)).rejects.toBeDefined();
      const unsentBinary = (await w.entries()).find((e) => e.id === interrupted.id)!;
      expect((await checkedTripCoverEntryV2(unsentBinary)).phase).toBe('attempted');
      await w.cancel(unsentBinary);
      check('interrupted_binary_request_can_cancel_exact_original_without_Storage_dispatch');
      const providerAgain = await make(w, c.facts[1]);
      await w.submit(providerAgain);
      check('provider_reselection_retains_private_image_and_full_cover_originals');
      await clearTripData(native);
      await deleteCurrentUserDb();
      await reopenForUser(nativeUser);
      const journal = await readTripMetadataJournal(captureWriteSession());
      expect(journal.entries.every((e) => e.state !== 'pending')).toBe(true);
      expect(await offlineDb.mutationQueue.count()).toBe(0);
      expect(journal.meta?.familyBookingCreationArchive).toHaveProperty(
        'format',
        'family.original-command-archive.v29'
      );
      const exported = await prepareOriginalWorkExport();
      try {
        const raw = JSON.parse(await exported.blob.text());
        expect(raw.format).toBe('family.original-work.v9');
        const payload = JSON.parse(raw.payload);
        expect(payload.automatic_replay).toBe(false);
        expect(payload.counts.trip_metadata_images).toBe(1);
        const node = payload.graph.nodes.find((n: any) => n.kind === 'array-buffer');
        expect(node.sha256).toBe(digest);
        expect(Buffer.from(node.bytes, 'base64')).toEqual(Buffer.from(bytes));
      } finally {
        exported.dispose();
      }
      check('cache_eviction_and_account_deletion_preserve29_originals_and_lossless_v9_export');
      for (const e of journal.entries) {
        const p = e.row.body as any;
        if (p.format === 'family.trip-metadata-original.v2' && ['committed', 'cancelled'].includes(e.state)) {
          const checked = await checkedTripCoverEntryV2(e);
          if (checked.outcome?.acknowledgement)
            originals.push({
              command: checked.original.command,
              sha256: await metadataValueDigest(checked.original.command),
              ack: checked.outcome?.acknowledgement,
            });
        }
      }
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            checks,
            originals,
            real_HTTP_calls: calls.length,
            persistedBeforeSend,
            client_test: 'tripCoverUpload.live.test.ts',
            durable_local_journal_qualified: true,
            archive_version: 29,
            image_rows: 1,
            original_work_format: 9,
            upload_Edge_qualified: true,
            website_controls_qualified: false,
            compiled_artifact: false,
            hosted_calls: false,
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      if (fixture) await fixture.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      s.client = null;
    }
  },
  120000
);
