import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { createAuthenticatedTripLifecycleWorkspace } from './authenticatedTripLifecycleWorkspace';
import { checkedTripLifecycleEntry } from './tripLifecycleJournal';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_TRIP_LIFECYCLE_CLIENT_CONFIG;
it.skipIf(!path)(
  'retains exact lifecycle originals against genuine schema308 Auth/MFA/REST with cold recovery and cancellation',
  async () => {
    if (!path || !path.startsWith('/private/tmp/family-trip-lifecycle-client308-'))
      throw Error('Owned local input required');
    const c = JSON.parse(readFileSync(path, 'utf8')) as {
      api: string;
      anon: string;
      family: string;
      trip: string;
      user: string;
      person: string;
      owner_session: { access_token: string; refresh_token: string };
      successor_session: { access_token: string; refresh_token: string };
      proof: string;
    };
    expect(c.api).toBe('http://127.0.0.1:58071');
    provider.source = c.api;
    const proof = {
      complete: false,
      checks: [] as string[],
      real_HTTP_calls: 0,
      save_requests: 0,
      hosted_calls: false,
      exact_compiled_artifact: false,
    };
    const check = (name: string, value: boolean) => {
      expect(value, name).toBe(true);
      proof.checks.push(name);
    };
    let afterDrop = '',
      beforeDrop = '',
      dropCancel = false;
    const http = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/rest/v1/rpc/') || u.pathname.startsWith('/auth/v1/')).toBe(true);
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      if (beforeDrop && u.pathname.endsWith('/' + beforeDrop)) {
        beforeDrop = '';
        throw Error('Controlled interruption before real HTTP send');
      }
      const response = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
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
      if (u.pathname.endsWith('/save_family_trip_lifecycle_v1')) proof.save_requests++;
      if (
        afterDrop &&
        u.pathname.endsWith('/' + afterDrop) &&
        (!dropCancel || (body && JSON.parse(body).p_cancel === true))
      ) {
        afterDrop = '';
        dropCancel = false;
        expect(response.status).toBe(200);
        throw Error('Controlled reply loss after genuine server commit');
      }
      return new Response(response.body.length ? new Uint8Array(response.body).buffer : null, {
        status: response.status,
        headers: { 'content-type': 'application/json' },
      });
    };
    const mount = async (tokens: typeof c.owner_session) => {
      const sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'trip-lifecycle308-' + randomUUID(),
        },
        global: { fetch: http },
      });
      provider.client = sdk;
      expect((await sdk.auth.setSession(tokens)).error).toBeNull();
      return sdk;
    };
    let f: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    try {
      _resetNetworkMode();
      installTestLocks();
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      for (const [k, v] of Object.entries({
        VITE_SUPABASE_URL: c.api,
        VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
        VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION: 'local-preserve-v18',
        VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION: 'local-original-v1',
      }))
        vi.stubEnv(k, v);
      const first = await mount(c.owner_session);
      const fixture = await familyImportFixture({
        format: 'family.native-owner.v1',
        source: c.api,
        native_user: 308501,
        user_id: c.user,
        family_id: c.family,
        person_id: c.person,
      });
      f = fixture;
      await f.repo.session();
      (await f.repo.views()).ids.register('trip', c.trip);
      vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Recovery must not use the active-only parent reader'));
      const env = { source: () => provider.source, disposed: () => false, canDispatch: () => true };
      const open = () => createAuthenticatedTripLifecycleWorkspace(fixture.repo, env, c.trip);
      const prepare = async (
        w: Awaited<ReturnType<typeof open>>,
        action: 'archive' | 'unarchive' | 'trash' | 'restore'
      ) => w.prepare({ operation_id: randomUUID(), action, context: await w.observe() });
      const w = await open();
      const initialCalls = proof.real_HTTP_calls;
      expect(await w.entries()).toEqual([]);
      check('cold_open_and_listing_do_not_dispatch', proof.real_HTTP_calls === initialCalls);
      const e = await prepare(w, 'archive');
      afterDrop = 'save_family_trip_lifecycle_v1';
      await expect(w.submit(e)).rejects.toThrow();
      const pending = (await w.entries())[0];
      check(
        'genuine_committed_reply_loss_retains_attempted_original',
        checkedTripLifecycleEntry(pending).phase === 'attempted'
      );
      detachOfflineDatabase();
      await reopenForUser(308501);
      const fresh = await open();
      const saves = proof.save_requests;
      const done = await fresh.inspect((await fresh.entries())[0]);
      check(
        'cold_reopen_recovers_without_replay',
        checkedTripLifecycleEntry(done).phase === 'committed' && proof.save_requests === saves
      );
      const trashed = await fresh.submit(await prepare(fresh, 'trash'));
      check(
        'Trash_roundtrip_preserves_terminal_original',
        checkedTripLifecycleEntry(trashed).phase === 'committed' &&
          (await fresh.readCurrent(trashed)).trip.deleted_at !== null
      );
      const restored = await fresh.submit(await prepare(fresh, 'restore'));
      check(
        'restore_recovers_trashed_parent_without_active_header',
        (await fresh.readCurrent(restored)).trip.deleted_at === null &&
          vi.mocked(fixture.repo.tripHeader).mock.calls.length === 0
      );
      const unsent = await prepare(fresh, 'unarchive');
      beforeDrop = 'save_family_trip_lifecycle_v1';
      await expect(fresh.submit(unsent)).rejects.toThrow();
      const unknown = (await fresh.entries()).find((x) => x.id === unsent.id);
      if (!unknown) throw Error('Retained original required');
      expect(await fresh.inspect(unknown)).toEqual(unknown);
      check('unknown_outcome_preserves_same_original', checkedTripLifecycleEntry(unknown).phase === 'attempted');
      await mount(c.successor_session);
      const successor = await open();
      const before = proof.save_requests;
      await expect(successor.retry(unknown)).rejects.toThrow();
      expect(await successor.inspect(unknown)).toEqual(unknown);
      check('successor_signin_can_inspect_but_cannot_resend', proof.save_requests === before);
      const cancelled = await successor.cancel(unknown);
      check('successor_cancellation_is_durable', checkedTripLifecycleEntry(cancelled).phase === 'cancelled');
      const late = await first.rpc('save_family_trip_lifecycle_v1', {
        p_command: (unknown.row.body as { command: unknown }).command,
      });
      check('late_original_send_observes_server_cancellation', late.error === null && late.data.status === 'cancelled');
      const c2 = await prepare(successor, 'unarchive');
      afterDrop = 'get_family_trip_lifecycle_outcome_v1';
      dropCancel = true;
      await expect(successor.cancel(c2)).rejects.toThrow();
      const cancelling = (await successor.entries()).find((x) => x.id === c2.id);
      if (!cancelling) throw Error('Retained original required');
      check(
        'lost_cancellation_reply_remains_cancellation_pending',
        checkedTripLifecycleEntry(cancelling).phase === 'cancellation_pending'
      );
      await expect(successor.retry(cancelling)).rejects.toThrow();
      check(
        'inspection_recovers_cancel_without_resend',
        checkedTripLifecycleEntry(await successor.inspect(cancelling)).phase === 'cancelled'
      );
      const local = await prepare(successor, 'trash');
      const calls = proof.real_HTTP_calls;
      setForcedOffline(true);
      check(
        'offline_withdrawal_never_contacts_server',
        checkedTripLifecycleEntry(await successor.withdraw(local)).phase === 'withdrawn' &&
          proof.real_HTTP_calls === calls
      );
      setForcedOffline(false);
      const blocked = await prepare(successor, 'trash');
      const exported = await prepareOriginalWorkExport();
      check('source_owned_recovery_export_preserves_originals', exported.blob.size > 0);
      exported.dispose();
      const currentClient = provider.client;
      if (!currentClient) throw Error('Current SDK required');
      expect((await currentClient.auth.signOut({ scope: 'global' })).error).toBeNull();
      const refused = await first.rpc('get_family_trip_lifecycle_context_v1', { p_trip_id: c.trip });
      check('retired_actual_session_is_denied_by_SQL', refused.error?.code === '42501');
      await expect(successor.submit(blocked)).rejects.toThrow();
      check(
        'session_end_keeps_the_pending_original',
        (await offlineDb.mutationQueue.get(blocked.id))?.id === blocked.id
      );
      proof.complete = true;
    } finally {
      await provider.client?.auth.stopAutoRefresh();
      if (f) await f.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      _resetNetworkMode();
      writeFileSync(c.proof, JSON.stringify(proof, null, 2) + '\n');
    }
  },
  60000
);
