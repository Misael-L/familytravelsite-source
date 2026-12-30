import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { clearTripData, detachOfflineDatabase, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripSharingWorkspace } from './authenticatedTripSharingWorkspace';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { downloadFamilyTripInvitationExport, requestFamilyTripInvitationExport } from './familyRemovalExport';
import { parseTripInvitationCommand } from './tripInvitationCommand';
import { tripLinkExportFetch } from './tripLinkExportSdkBoundary';
import { createTripLinkSecret, parseTripLinkCommand } from './tripLinkLifecycleContract';
import { checkedTripSharingEntry, readTripSharingJournal } from './tripSharingJournal';
const s = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null, mode: 'write' }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
const config = process.env.FAMILY_SHARING_SDK343_CONFIG;
it.skipIf(!config)(
  'qualifies genuine SDK originals, cold recovery, lock contention and export25 bytes',
  async () => {
    if (!config?.startsWith('/private/tmp/family-sharing-sdk343-')) throw Error('Owned configuration required');
    const c = JSON.parse(readFileSync(config, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    s.source = c.api;
    const checks: string[] = [],
      calls: string[] = [],
      markers: string[] = [],
      deliveries: Blob[] = [];
    let sdk: SupabaseClient,
      drop = '',
      dropBefore = '',
      disposeAfter = '',
      disposed = false,
      f: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    const check = (name: string) => {
      expect(checks).not.toContain(name);
      checks.push(name);
      writeFileSync(c.proof, JSON.stringify({ complete: false, checks, mutation_markers: markers.length }));
    };
    const raw = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const u = new URL(input instanceof Request ? input.url : String(input));
      expect(u.origin).toBe(c.api);
      const name = u.pathname.split('/').pop() ?? '',
        body = typeof init.body === 'string' ? init.body : undefined;
      const args = body && u.pathname.startsWith('/rest/v1/rpc/') ? JSON.parse(body) : null;
      if (
        name === 'save_family_trip_link_v1' ||
        name === 'accept_family_trip_invitation_v1' ||
        args?.p_cancel === true
      ) {
        const e = (await readTripSharingJournal(captureWriteSession())).entries.find(
          (e) => e.id === args.p_command.operation_id
        );
        expect(e).toBeDefined();
        if (!e) throw Error('Unretained mutation');
        const phase = checkedTripSharingEntry(e).phase;
        expect(phase).toBe(args.p_cancel === true ? 'cancellation_pending' : 'attempted');
        markers.push(phase);
      }
      if (dropBefore === name) {
        dropBefore = '';
        throw Error('Owned interruption before dispatch');
      }
      const r = await new Promise<{ status: number; bytes: Buffer; headers: Record<string, string> }>(
        (resolve, reject) => {
          const q = request(
            u,
            {
              method: init.method || 'GET',
              headers: {
                ...Object.fromEntries(new Headers(init.headers).entries()),
                ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
              },
            },
            (res) => {
              const a: Buffer[] = [];
              res.on('data', (b) => a.push(b));
              res.on('end', () =>
                resolve({
                  status: res.statusCode ?? 500,
                  bytes: Buffer.concat(a),
                  headers: Object.fromEntries(
                    Object.entries(res.headers).filter(([, v]) => typeof v === 'string') as [string, string][]
                  ),
                })
              );
            }
          );
          q.on('error', reject);
          q.setTimeout(45000, () => q.destroy(Error('Owned HTTP deadline')));
          if (body) q.write(body);
          q.end();
        }
      );
      calls.push(u.pathname);
      if (name === 'get-family-export-download' && r.status === 200) {
        const m = JSON.parse(r.bytes.toString()),
          url = new URL(m.signed_url);
        expect(url.origin).toBe('http://proxy:9000');
        m.signed_url = c.api + url.pathname + url.search;
        r.bytes = Buffer.from(JSON.stringify(m));
        delete r.headers['content-length'];
      }
      if (name === disposeAfter && r.status === 200) {
        disposeAfter = '';
        disposed = true;
      }
      if (name === drop && r.status === 200) {
        drop = '';
        throw Error('Owned lost successful reply');
      }
      return new Response(r.status === 204 ? null : new Uint8Array(r.bytes), { status: r.status, headers: r.headers });
    };
    const guarded = tripLinkExportFetch(coreHttpsPlannerPackingFetch(raw));
    const mount = async (session: any) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'sharing343-' + randomUUID(),
        },
        global: { fetch: guarded },
      });
      s.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
      return stayAuthIdentity();
    };
    const select = async (actor: any, native: number) => {
      if (f) await f.close();
      f = await familyImportFixture({
        ...importOwner,
        source: c.api,
        native_user: native,
        user_id: actor.id,
        family_id: c.family,
        person_id: actor.person,
      });
      await f.repo.session();
      installTestLocks();
      vi.stubGlobal('fetch', guarded);
      (await f.repo.views()).ids.register('trip', c.trip);
      vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('No active-header dependency'));
      return f;
    };
    const open = () => {
      if (!f) throw Error('Missing fixture');
      return createAuthenticatedTripSharingWorkspace(
        f.repo,
        { source: () => s.source, disposed: () => disposed, canDispatch: () => true },
        c.trip
      );
    };
    const count = (name: string) => calls.filter((p) => p.endsWith('/' + name)).length;
    const linkCommand = async (
      w: Awaited<ReturnType<typeof open>>,
      purpose: 'public_read' | 'trip_invite' = 'public_read'
    ) => {
      const observed = await w.observeLink(purpose),
        secret = await createTripLinkSecret(purpose);
      const command = parseTripLinkCommand({
        format: 'family.trip-link-command.v1',
        operation_id: randomUUID(),
        scope: observed.scope,
        expected_trip_revision: observed.expected_trip_revision,
        expected_link_revision: observed.state.revision,
        purpose,
        desired: {
          kind: 'issue',
          link_id: randomUUID(),
          token_sha256: secret.token_sha256,
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          permissions:
            purpose === 'trip_invite'
              ? null
              : {
                  share_map: true,
                  share_bookings: false,
                  share_packing: false,
                  share_budget: false,
                  share_collab: false,
                  share_travel_only: true,
                  share_hide_images: true,
                },
        },
      });
      return { command, secret };
    };
    for (const [k, v] of Object.entries({
      VITE_DATA_PLANE: 'supabase',
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_CORE_WRITER_PROFILE: '',
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_SHARING_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION: 'local-preserve-v25',
      VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
      VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    }))
      vi.stubEnv(k, v);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      deliveries.push(blob as Blob);
      return 'blob:owned-export25';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('fetch', guarded);
    _resetNetworkMode();
    installTestLocks();
    try {
      await mount(c.owner_session);
      await select(c.owner, 193343);
      let w = await open();
      let p = await linkCommand(w),
        e = await w.prepare({ ...p.command, scope: p.command.scope! });
      expect(count('save_family_trip_link_v1')).toBe(0);
      expect(checkedTripSharingEntry(e).phase).toBe('prepared');
      check('preparation_retains_original_without_authenticated_mutation');
      const first = w.submit(e),
        same = w.submit(e);
      expect(same).toBe(first);
      let done = await first;
      expect(done.state).toBe('committed');
      expect(count('save_family_trip_link_v1')).toBe(1);
      check('duplicate_clicks_share_one_original_and_one_mutation');
      p = await linkCommand(w);
      e = await w.prepare({ ...p.command, scope: p.command.scope! });
      drop = 'save_family_trip_link_v1';
      await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
      e = (await w.entries()).find((x) => x.id === e.id)!;
      expect(checkedTripSharingEntry(e).phase).toBe('attempted');
      const sent = count('save_family_trip_link_v1');
      detachOfflineDatabase();
      await reopenForUser(193343);
      const cold = await open();
      await expect(Promise.resolve().then(() => w.inspect(e))).rejects.toThrow();
      w = cold;
      done = await w.inspect(e);
      expect(done.state).toBe('committed');
      expect(count('save_family_trip_link_v1')).toBe(sent);
      check('cold_lost_reply_recovery_keeps_exact_original_and_never_resends');
      p = await linkCommand(w);
      e = await w.prepare({ ...p.command, scope: p.command.scope! });
      dropBefore = 'save_family_trip_link_v1';
      await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
      e = (await w.entries()).find((x) => x.id === e.id)!;
      dropBefore = 'get_family_trip_link_outcome_v1';
      await expect(Promise.resolve().then(() => w.cancel(e))).rejects.toThrow();
      e = (await w.entries()).find((x) => x.id === e.id)!;
      expect(checkedTripSharingEntry(e).phase).toBe('cancellation_pending');
      await expect(Promise.resolve().then(() => w.retry(e))).rejects.toThrow();
      done = await w.cancel(e);
      expect(done.state).toBe('cancelled');
      check('durable_cancellation_marker_refuses_retry_before_authoritative_cancellation');
      p = await linkCommand(w);
      e = await w.prepare({ ...p.command, scope: p.command.scope! });
      setForcedOffline(true);
      const net = calls.length;
      done = await w.withdraw(e);
      expect(calls).toHaveLength(net);
      expect(checkedTripSharingEntry(done).phase).toBe('withdrawn');
      setForcedOffline(false);
      check('local_withdrawal_is_offline_and_does_not_invent_server_cancellation');
      p = await linkCommand(w);
      e = await w.prepare({ ...p.command, scope: p.command.scope! });
      const other = await open(),
        before = count('save_family_trip_link_v1');
      const results = await Promise.allSettled([w.submit(e), other.submit(e)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(count('save_family_trip_link_v1')).toBe(before + 1);
      check('contending_workspaces_serialize_through_the_shared_Web_Lock');
      p = await linkCommand(w);
      e = await w.prepare({ ...p.command, scope: p.command.scope! });
      disposeAfter = 'save_family_trip_link_v1';
      await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
      disposed = false;
      w = await open();
      e = (await w.entries()).find((x) => x.id === e.id)!;
      expect(checkedTripSharingEntry(e).phase).toBe('attempted');
      done = await w.inspect(e);
      expect(done.state).toBe('committed');
      check('scope_retired_after_server_commit_preserves_pending_original_until_inspection');
      p = await linkCommand(w);
      e = await w.prepare({ ...p.command, scope: p.command.scope! });
      dropBefore = 'save_family_trip_link_v1';
      await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
      e = (await w.entries()).find((x) => x.id === e.id)!;
      const originalSession = checkedTripSharingEntry(e).original.command.scope.session_id;
      await mount(c.owner_successor_session);
      w = await open();
      const beforeRetry = count('save_family_trip_link_v1');
      await expect(Promise.resolve().then(() => w.retry(e))).rejects.toThrow();
      expect(count('save_family_trip_link_v1')).toBe(beforeRetry);
      done = await w.inspect(e);
      expect(checkedTripSharingEntry(done).phase).toBe('attempted');
      done = await w.cancel(done);
      expect(done.state).toBe('cancelled');
      expect(checkedTripSharingEntry(done).original.command.scope.session_id).toBe(originalSession);
      check('successor_signin_inspects_and_cancels_without_rebinding_or_resending');
      const invitation = await linkCommand(w, 'trip_invite');
      e = await w.prepare({ ...invitation.command, scope: invitation.command.scope! });
      await w.submit(e);
      expect(JSON.stringify(await w.entries())).not.toContain(invitation.secret.token);
      check('issued_invitation_journal_contains_only_the_digest_not_the_bearer');
      await downloadFamilyTripInvitationExport(c.family, c.export_job, () => true);
      expect(deliveries).toHaveLength(1);
      expect(Buffer.from(await deliveries[0].arrayBuffer())).toEqual(readFileSync(c.export_artifact));
      check('SDK_signer_reader_reauthorization_delivers_exact_preserve_only25_bytes');
      vi.stubEnv('VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION', 'wrong');
      const beforeRequest = count('request_family_trip_invitation_export_v1');
      await expect(
        Promise.resolve().then(() => requestFamilyTripInvitationExport(c.family, () => true))
      ).rejects.toThrow();
      expect(count('request_family_trip_invitation_export_v1')).toBe(beforeRequest);
      vi.stubEnv('VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION', 'local-preserve-v25');
      const job = await requestFamilyTripInvitationExport(c.family, () => true);
      expect(job.schemaVersion).toBe(25);
      check('exact25_request_selection_has_no_predecessor_fallback');
      await mount(c.child_session);
      await select(c.child, 193344);
      w = await open();
      const preview = await w.observeInvitation(invitation.secret.token_sha256);
      const command = parseTripInvitationCommand({
        format: 'family.trip-invitation-command.v1',
        operation_id: randomUUID(),
        scope: preview.scope,
        link_id: preview.link.link_id,
        token_sha256: preview.link.token_sha256,
        expected_revision: preview.expected_revision,
        subject_sha256: preview.subject_sha256,
      });
      e = await w.prepare(command);
      drop = 'accept_family_trip_invitation_v1';
      await expect(Promise.resolve().then(() => w.submit(e))).rejects.toThrow();
      e = (await w.entries()).find((x) => x.id === e.id)!;
      const accepts = count('accept_family_trip_invitation_v1');
      detachOfflineDatabase();
      await reopenForUser(193344);
      w = await open();
      done = await w.inspect(e);
      expect(done.state).toBe('committed');
      expect(count('accept_family_trip_invitation_v1')).toBe(accepts);
      expect(checkedTripSharingEntry(done).outcome?.acknowledgement?.format).toBe('family.trip-invitation-ack.v1');
      check('child_acceptance_lost_reply_and_cold_recovery_share_one_canonical_outcome');
      await clearTripData(done.row.tripId);
      w = await open();
      expect((await w.entries()).find((x) => x.id === done.id)).toEqual(done);
      check('ordinary_cache_eviction_keeps_terminal_original_and_historical_proof');
      expect(markers.length).toBeGreaterThanOrEqual(9);
      expect(markers.every((p) => p === 'attempted' || p === 'cancellation_pending')).toBe(true);
      check('every_authenticated_mutation_had_a_durable_exact_attempt_or_cancel_marker');
      const priorOutcome = count('get_family_trip_invitation_outcome_v1');
      expect((await sdk.auth.signOut({ scope: 'global' })).error).toBeNull();
      await expect(Promise.resolve().then(() => w.inspect(done))).rejects.toThrow();
      expect(count('get_family_trip_invitation_outcome_v1')).toBe(priorOutcome);
      check('revoked_signin_refuses_recovery_before_the_business_RPC');
      writeFileSync(
        c.proof,
        JSON.stringify({
          complete: true,
          checks,
          mutation_markers: markers.length,
          server_calls: calls.length,
          export_deliveries: deliveries.length,
          ordinary_App_qualified: false,
          real_browser: false,
          Web_Locks_model: 'controlled_test_implementation',
          IndexedDB_model: 'fake-indexeddb',
        })
      );
    } finally {
      setForcedOffline(false);
      if (f) await f.close();
      click.mockRestore();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  },
  180000
);
