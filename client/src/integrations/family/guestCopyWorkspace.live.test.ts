import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { currentOfflineDatabase, detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY } from '../../db/originalCommandArchive';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedGuestCopyWorkspace } from './authenticatedGuestCopyWorkspace';
import { checkedGuestCopyEntry, readGuestCopyJournal } from './guestCopyJournal';
import { isGuestCopyRpc } from './guestCopyRpcContract';
import { allowsGuestCopyRpc } from './guestCopySdkBoundary';
import { packingDependencyHash } from './packingBagDependencyContract';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_GUEST_COPY_WORKSPACE_CONFIG;
it.skipIf(!path)(
  'qualifies exact guest Copy through genuine local Auth/MFA and RPC, with cold website journal recovery and fresh destination readback',
  async () => {
    if (!path || !path.startsWith('/private/tmp/family-guest-copy-workspace322-'))
      throw Error('Owned local input required');
    const c = JSON.parse(readFileSync(path, 'utf8')) as {
      api: string;
      anon: string;
      family: string;
      trip: string;
      person: string;
      user: string;
      child: string;
      guests: string[];
      booking: string;
      owner_session: { access_token: string; refresh_token: string };
      successor_session: { access_token: string; refresh_token: string };
      proof: string;
      fixture: string;
    };
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    for (const [key, value] of Object.entries({
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_GUEST_COPY_QUALIFICATION: 'local-original-v3',
      VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
      VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_PLANNING_COPY_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION: 'local-journal-v2',
      VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION: 'local-workspace-v2',
    }))
      vi.stubEnv(key, value);
    const proof = {
      complete: false,
      checks: [] as string[],
      real_HTTP_calls: 0,
      save_requests: 0,
      hosted_calls: false,
      exact_compiled_artifact: false,
      durable_website_journal_qualified: true,
    };
    const check = (name: string, ok: boolean) => {
      expect(ok, name).toBe(true);
      proof.checks.push(name);
    };
    let loseReply = false,
      lostAfterCommit = false,
      loseBeforeSave = false,
      loseCancel = false,
      endDuringSave = false;
    const http = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(url.origin).toBe(c.api);
      expect(
        url.pathname.startsWith('/rest/v1/rpc/') ||
          url.pathname.startsWith('/auth/v1/') ||
          (url.pathname === '/rest/v1/trips' && (init.method ?? 'GET') === 'GET')
      ).toBe(true);
      const body = typeof init.body === 'string' ? init.body : undefined,
        parts = url.pathname.split('/'),
        name = parts[parts.length - 1];
      if (isGuestCopyRpc(name)) expect(allowsGuestCopyRpc(name, body)).toBe(true);
      if (name === 'copy_family_trip_with_guest_identities_v3') {
        expect(checkedGuestCopyEntry(await journalEntry(JSON.parse(body!).p_command.operation_id)).phase).toBe(
          'attempted'
        );
        if (loseBeforeSave) {
          loseBeforeSave = false;
          throw Error('Controlled loss before transport');
        }
      }
      if (name === 'get_family_trip_guest_copy_outcome_v3' && JSON.parse(body!).p_cancel)
        expect(checkedGuestCopyEntry(await journalEntry(JSON.parse(body!).p_command.operation_id)).phase).toBe(
          'cancellation_pending'
        );
      const response = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
        const q = request(
          url,
          {
            method: init.method ?? 'GET',
            headers: {
              ...Object.fromEntries(new Headers(init.headers).entries()),
              ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (b) => chunks.push(b));
            res.on('end', () => resolve({ status: res.statusCode ?? 500, body: Buffer.concat(chunks) }));
          }
        );
        q.on('error', reject);
        if (body) q.write(body);
        q.end();
      });
      proof.real_HTTP_calls++;
      if (name === 'copy_family_trip_with_guest_identities_v3') proof.save_requests++;
      if (loseReply && name === 'copy_family_trip_with_guest_identities_v3') {
        loseReply = false;
        expect(response.status).toBe(200);
        lostAfterCommit = true;
        throw Error('Controlled loss after genuine server commit');
      }
      if (loseCancel && name === 'get_family_trip_guest_copy_outcome_v3' && JSON.parse(body!).p_cancel) {
        loseCancel = false;
        expect(response.status).toBe(200);
        throw Error('Controlled loss after genuine cancellation');
      }
      if (endDuringSave && name === 'copy_family_trip_with_guest_identities_v3') {
        endDuringSave = false;
        expect(response.status).toBe(200);
        disposed = true;
      }
      return new Response(response.body.length ? new Uint8Array(response.body).buffer : null, {
        status: response.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const clients: SupabaseClient[] = [];
    const mount = async (tokens: typeof c.owner_session) => {
      const sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'guest-copy322-' + randomUUID(),
        },
        global: { fetch: http },
      });
      provider.client = sdk;
      clients.push(sdk);
      expect((await sdk.auth.setSession(tokens)).error).toBeNull();
      return sdk;
    };
    installTestLocks();
    _resetNetworkMode();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    const journalEntry = async (id: string) => {
      const e = (await readGuestCopyJournal(captureWriteSession())).entries.find((e) => e.id === id);
      if (!e) throw Error('Missing saved original');
      return e;
    };
    const state = async () => ({
      rows: await offlineDb.mutationQueue.toArray(),
      meta: await offlineDb.syncMeta.get(KEY),
    });
    let disposed = false;
    const open = () =>
      createAuthenticatedGuestCopyWorkspace(
        fixture!.repo,
        { source: () => provider.source, disposed: () => disposed, canDispatch: () => true },
        c.trip
      );
    const prepare = async (w: Awaited<ReturnType<typeof open>>, title: string) =>
      w.prepare({ operation_id: randomUUID(), title });
    const exportIntact = async () => {
      const before = await state(),
        out = await prepareOriginalWorkExport();
      expect(out.blob.size).toBeGreaterThan(0);
      out.assertCurrent();
      out.dispose();
      expect(await state()).toEqual(before);
    };
    try {
      await mount(c.owner_session);
      const identity = await stayAuthIdentity();
      fixture = await familyImportFixture({
        format: 'family.native-owner.v1',
        source: c.api,
        native_user: 294322,
        user_id: c.user,
        person_id: c.person,
        family_id: c.family,
      });
      await fixture.repo.session();
      // Only header/list projections are replaced: both use genuine authenticated RLS GETs.
      // This test qualifies workspace orchestration, not the complete enriched repository or compiled UI.
      vi.spyOn(fixture.repo, 'tripHeader').mockImplementation(async (selector) => {
        const id = await fixture!.repo.tripUuid(selector);
        const r = await provider.client!.from('trips').select('id,family_id').eq('id', id);
        if (r.error) throw r.error;
        expect(r.data).toHaveLength(1);
        expect(r.data[0]).toMatchObject({ id, family_id: c.family });
        return r.data[0] as never;
      });
      vi.spyOn(fixture.repo, 'listTrips').mockImplementation(async () => {
        const r = await provider.client!.from('trips').select('id,family_id,name').eq('family_id', c.family);
        if (r.error) throw r.error;
        const ids = (await fixture!.repo.views()).ids;
        return { trips: r.data.map((row) => ({ id: ids.register('trip', row.id), name: row.name })) } as never;
      });
      const w = await open();
      check(
        'opening_does_not_dispatch_context_save_or_outcome',
        proof.real_HTTP_calls >= 1 && proof.save_requests === 0 && (await w.entries()).length === 0
      );
      const e = await prepare(w, 'Durable guest Copy');
      check(
        'exact_original_and_digest_are_retained_before_network_mutation',
        checkedGuestCopyEntry(e).phase === 'prepared' &&
          e.row_sha256 === (await packingDependencyHash(e.row, true)) &&
          (await state()).rows.length === 1
      );
      await exportIntact();
      check('pending_export_preserves_original', true);
      loseReply = true;
      await expect(w.submit(e)).rejects.toBeDefined();
      check(
        'attempt_is_durable_before_lost_real_commit',
        lostAfterCommit &&
          proof.save_requests === 1 &&
          checkedGuestCopyEntry(await journalEntry(e.id)).phase === 'attempted'
      );
      const before = await state(),
        db = currentOfflineDatabase(),
        name = db.name;
      db.close();
      detachOfflineDatabase();
      await reopenForUser(294322);
      fixture.repo.clear();
      await fixture.repo.session();
      const calls = proof.real_HTTP_calls,
        cold = await open();
      check(
        'cold_reopen_preserves_database_and_never_replays',
        currentOfflineDatabase().name === name &&
          JSON.stringify(await state()) === JSON.stringify(before) &&
          proof.save_requests === 1 &&
          proof.real_HTTP_calls >= calls
      );
      const done = await cold.inspect((await cold.entries()).find((x) => x.id === e.id)!);
      check(
        'inspection_recovers_real_commit_without_second_save',
        checkedGuestCopyEntry(done).phase === 'committed' &&
          proof.save_requests === 1 &&
          JSON.stringify(done.row) === JSON.stringify(e.row) &&
          (await state()).rows.length === 0
      );
      let published = false;
      await cold.confirm(done, (r) => {
        published = r.trips.length > 0;
      });
      check('success_requires_fresh_RLS_header_list_and_complete_people_mapping', published);
      const ack = checkedGuestCopyEntry(done).outcome!.acknowledgement!;
      check(
        'current_mapping_preserves_child_and_creates_two_fresh_guests',
        ack.receipt.identities.person_mappings.some(
          (m) =>
            m.source_person_id === c.child && m.destination_person_id === c.child && m.identity_kind === 'family_person'
        ) &&
          c.guests.every((id) =>
            ack.receipt.identities.person_mappings.some(
              (m) => m.source_person_id === id && m.destination_person_id !== id
            )
          )
      );
      await exportIntact();
      check('terminal_export_preserves_original_and_proof', true);
      const a = await prepare(cold, 'Unknown then explicit retry');
      loseBeforeSave = true;
      await expect(cold.submit(a)).rejects.toBeDefined();
      const attempted = await journalEntry(a.id),
        unknown = await cold.inspect(attempted);
      check(
        'unknown_inspection_preserves_exact_attempt',
        checkedGuestCopyEntry(unknown).phase === 'attempted' && JSON.stringify(unknown) === JSON.stringify(attempted)
      );
      const retried = await cold.retry(unknown);
      check(
        'explicit_retry_inspects_then_sends_exact_original',
        checkedGuestCopyEntry(retried).phase === 'committed' &&
          JSON.stringify(retried.row) === JSON.stringify(a.row) &&
          proof.save_requests === 2
      );
      const b = await prepare(cold, 'Durable cancellation');
      loseCancel = true;
      await expect(cold.cancel(b)).rejects.toBeDefined();
      const cancellationPending = await journalEntry(b.id);
      check(
        'cancellation_pending_survives_lost_server_reply',
        checkedGuestCopyEntry(cancellationPending).phase === 'cancellation_pending'
      );
      const cancelRecovered = await cold.inspect(cancellationPending);
      check(
        'inspection_recovers_cancel_without_save',
        checkedGuestCopyEntry(cancelRecovered).phase === 'cancelled' && proof.save_requests === 2
      );
      const d = await prepare(cold, 'Withdraw without transport');
      const saves = proof.save_requests,
        httpCalls = proof.real_HTTP_calls;
      setForcedOffline(true);
      const withdrawn = await cold.withdraw(d);
      setForcedOffline(false);
      check(
        'prepared_original_withdraws_offline_without_network',
        checkedGuestCopyEntry(withdrawn).phase === 'withdrawn' && proof.real_HTTP_calls === httpCalls
      );
      const late = await prepare(cold, 'Late successful reply');
      endDuringSave = true;
      await expect(cold.submit(late)).rejects.toBeDefined();
      disposed = false;
      check(
        'late_commit_never_publishes_and_preserves_attempt',
        checkedGuestCopyEntry(await journalEntry(late.id)).phase === 'attempted' && proof.save_requests === saves + 1
      );
      const successorOriginal = await prepareAfterRecovery();
      async function prepareAfterRecovery() {
        const reopened = await open();
        const recovered = await reopened.inspect(await journalEntry(late.id));
        expect(checkedGuestCopyEntry(recovered).phase).toBe('committed');
        return prepare(reopened, 'Successor session recovery');
      }
      loseBeforeSave = true;
      await expect((await open()).submit(successorOriginal)).rejects.toBeDefined();
      await mount(c.successor_session);
      expect((await stayAuthIdentity()).session_id).not.toBe(identity.session_id);
      const successor = await open(),
        stale = await journalEntry(successorOriginal.id),
        saveCount = proof.save_requests;
      await expect(successor.submit(stale)).rejects.toBeDefined();
      await expect(successor.retry(stale)).rejects.toBeDefined();
      const unknownSuccessor = await successor.inspect(stale);
      check(
        'successor_inspects_without_rebinding_or_resending_old_session',
        checkedGuestCopyEntry(unknownSuccessor).phase === 'attempted' &&
          JSON.stringify(unknownSuccessor.row) === JSON.stringify(successorOriginal.row) &&
          proof.save_requests === saveCount
      );
      const cancelledSuccessor = await successor.cancel(unknownSuccessor);
      check(
        'successor_cancels_original_without_rewriting_it',
        checkedGuestCopyEntry(cancelledSuccessor).phase === 'cancelled' &&
          JSON.stringify(cancelledSuccessor.row) === JSON.stringify(successorOriginal.row)
      );
      check('all_terminal_requests_have_no_generic_queue_rows', (await state()).rows.length === 0);
      proof.complete = true;
    } finally {
      await fixture?.close();
      for (const sdk of clients) await sdk.auth.stopAutoRefresh();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      writeFileSync(c.proof, JSON.stringify(proof, null, 2) + '\n');
    }
  },
  120000
);
