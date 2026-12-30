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
import { createAuthenticatedTripPeopleWorkspace } from './authenticatedTripPeopleWorkspace';
import { prepareTripPeopleCommand, type TripPeopleDesired } from './tripPeopleCommandContract';
import { checkedTripPeopleEntry } from './tripPeopleJournal';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_TRIP_PEOPLE_COMMANDS_CLIENT_CONFIG;
it.skipIf(!path)(
  'retains exact Trip people originals against genuine schema321 Auth/MFA/REST with cold recovery and cancellation',
  async () => {
    if (!path || !path.startsWith('/private/tmp/family-trip-people-client321-'))
      throw Error('Owned local input required');
    const c = JSON.parse(readFileSync(path, 'utf8')) as {
      api: string;
      anon: string;
      family: string;
      trip: string;
      user: string;
      person: string;
      unlinked: string;
      target: string;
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
      if (/\/save_family_trip_(membership|guest|owner)_v1$/.test(u.pathname)) proof.save_requests++;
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
          storageKey: 'trip-people321-' + randomUUID(),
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
        VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
        VITE_FAMILY_TRIP_PEOPLE_COMMAND_QUALIFICATION: 'local-original-v1',
      }))
        vi.stubEnv(k, v);
      const first = await mount(c.owner_session);
      const fixture = await familyImportFixture({
        format: 'family.native-owner.v1',
        source: c.api,
        native_user: 321501,
        user_id: c.user,
        family_id: c.family,
        person_id: c.person,
      });
      f = fixture;
      await f.repo.session();
      (await f.repo.views()).ids.register('trip', c.trip);
      vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Recovery must not use the active-only parent reader'));
      let dispatch = true;
      const env = { source: () => provider.source, disposed: () => false, canDispatch: () => dispatch };
      const open = () => createAuthenticatedTripPeopleWorkspace(fixture.repo, env, c.trip);
      const prepare = async (w: Awaited<ReturnType<typeof open>>, desired: TripPeopleDesired) => {
        const subject =
          desired.kind === 'membership'
            ? desired.person_id
            : desired.kind === 'guest'
              ? desired.guest_person_id
              : desired.target_person_id;
        return w.prepare({ operation_id: randomUUID(), desired, context: await w.observe(desired.kind, subject) });
      };
      let w = await open();
      const initialCalls = proof.real_HTTP_calls;
      expect(await w.entries()).toEqual([]);
      check('cold_open_and_listing_do_not_dispatch', proof.real_HTTP_calls === initialCalls);
      const create = await prepare(w, { kind: 'guest', guest_person_id: null, name: 'Álex 👋' });
      afterDrop = 'save_family_trip_guest_v1';
      await expect(w.submit(create)).rejects.toThrow();
      let attempted = (await w.entries()).find((e) => e.id === create.id)!;
      check(
        'genuine_guest_commit_reply_loss_retains_original',
        checkedTripPeopleEntry(attempted).phase === 'attempted'
      );
      detachOfflineDatabase();
      await reopenForUser(321501);
      w = await open();
      let saves = proof.save_requests;
      const created = await w.inspect((await w.entries()).find((e) => e.id === create.id)!);
      const createdAck = checkedTripPeopleEntry(created).outcome?.acknowledgement;
      if (!createdAck || createdAck.format !== 'family.trip-guest-ack.v1' || !createdAck.guest_person_id)
        throw Error('Confirmed guest identity required');
      const guest = createdAck.guest_person_id;
      const currentGuest = await w.readCurrent(created);
      check(
        'fresh_guest_readback_uses_confirmed_server_person',
        currentGuest.format === 'family.trip-guest-context.v1' && currentGuest.subject?.person_id === guest
      );
      check(
        'cold_guest_recovery_uses_one_server_identity_without_replay',
        proof.save_requests === saves && checkedTripPeopleEntry(created).phase === 'committed'
      );
      const add = await prepare(w, { kind: 'membership', person_id: c.unlinked, is_active: true });
      beforeDrop = 'save_family_trip_membership_v1';
      await expect(w.submit(add)).rejects.toThrow();
      attempted = (await w.entries()).find((e) => e.id === add.id)!;
      expect(await w.inspect(attempted)).toEqual(attempted);
      check(
        'unsent_attempt_remains_unknown_without_invented_ack',
        checkedTripPeopleEntry(attempted).phase === 'attempted'
      );
      saves = proof.save_requests;
      const joined = await w.retry(attempted);
      check(
        'explicit_membership_retry_keeps_original_operation',
        joined.id === add.id &&
          checkedTripPeopleEntry(joined).phase === 'committed' &&
          proof.save_requests === saves + 1
      );
      const retire = await w.submit(await prepare(w, { kind: 'membership', person_id: c.unlinked, is_active: false }));
      check(
        'retirement_retains_canonical_roster_identity',
        checkedTripPeopleEntry(retire).outcome?.acknowledgement?.status === 'committed'
      );
      const rejoin = await w.submit(await prepare(w, { kind: 'membership', person_id: c.unlinked, is_active: true }));
      const ra = checkedTripPeopleEntry(retire).outcome?.acknowledgement,
        ja = checkedTripPeopleEntry(rejoin).outcome?.acknowledgement;
      check(
        'rejoin_uses_same_roster_id',
        !!ra && !!ja && 'roster_id' in ra && 'roster_id' in ja && ra.roster_id === ja.roster_id
      );
      const renamed = await w.submit(
        await prepare(w, { kind: 'guest', guest_person_id: guest, name: 'Different guest label' })
      );
      check(
        'guest_rename_keeps_canonical_person',
        checkedTripPeopleEntry(renamed).outcome?.acknowledgement?.format === 'family.trip-guest-ack.v1' &&
          (await w.readCurrent(renamed)).format === 'family.trip-guest-context.v1'
      );
      const assignment = await prepare(w, { kind: 'owner', target_person_id: c.target });
      beforeDrop = 'save_family_trip_owner_v1';
      await expect(w.submit(assignment)).rejects.toThrow();
      attempted = (await w.entries()).find((e) => e.id === assignment.id)!;
      await mount(c.successor_session);
      w = await open();
      saves = proof.save_requests;
      await expect(w.retry(attempted)).rejects.toThrow();
      expect(await w.inspect(attempted)).toEqual(attempted);
      check('successor_can_inspect_but_cannot_resend_original_session', proof.save_requests === saves);
      const cancelled = await w.cancel(attempted);
      check('successor_can_confirm_server_cancellation', checkedTripPeopleEntry(cancelled).phase === 'cancelled');
      const late = await first.rpc('save_family_trip_owner_v1', {
        p_command: (attempted.row.body as { command: unknown }).command,
      });
      check('late_original_send_cannot_revive_server_cancellation', late.error?.code === 'PT409' && late.data === null);
      const owned = await w.submit(await prepare(w, { kind: 'owner', target_person_id: c.target }));
      const ownership = await w.readCurrent(owned);
      check(
        'ownership_assigns_nonattending_account_without_adding_attendance',
        ownership.format === 'family.trip-owner-context.v1' && ownership.ownership.person_id === c.target
      );
      const desires: TripPeopleDesired[] = [
        { kind: 'membership', person_id: c.unlinked, is_active: false },
        { kind: 'guest', guest_person_id: null, name: 'Never materialized' },
        { kind: 'owner', target_person_id: c.person },
      ];
      for (const desired of desires) {
        const e = await prepare(w, desired);
        afterDrop = `get_family_trip_${desired.kind}_outcome_v1`;
        dropCancel = true;
        await expect(w.cancel(e)).rejects.toThrow();
        const pending = (await w.entries()).find((x) => x.id === e.id)!;
        check(
          desired.kind + '_lost_cancel_reply_remains_pending',
          checkedTripPeopleEntry(pending).phase === 'cancellation_pending'
        );
        saves = proof.save_requests;
        await expect(w.retry(pending)).rejects.toThrow();
        const done = await w.inspect(pending);
        check(
          desired.kind + '_inspection_recovers_cancel_without_resend',
          checkedTripPeopleEntry(done).phase === 'cancelled' && proof.save_requests === saves
        );
      }
      const stale = await prepare(w, { kind: 'membership', person_id: c.unlinked, is_active: false });
      const external = await w.observe('guest', guest);
      const externalCommand = prepareTripPeopleCommand(
        external,
        { kind: 'guest', guest_person_id: guest, name: 'Concurrent changed label' },
        randomUUID(),
        external.scope
      );
      expect(
        (await provider.client!.rpc('save_family_trip_guest_v1', { p_command: externalCommand })).error
      ).toBeNull();
      await expect(w.submit(stale)).rejects.toThrow();
      const refusedOriginal = (await w.entries()).find((e) => e.id === stale.id)!;
      const commandBefore = JSON.stringify(refusedOriginal.row.body);
      expect(await w.inspect(refusedOriginal)).toEqual(refusedOriginal);
      check(
        'stale_review_refusal_preserves_exact_original_without_rebuild',
        checkedTripPeopleEntry(refusedOriginal).phase === 'attempted' &&
          JSON.stringify(refusedOriginal.row.body) === commandBefore
      );
      await w.cancel(refusedOriginal);
      for (const desired of desires) {
        const local = await prepare(w, desired),
          calls = proof.real_HTTP_calls;
        setForcedOffline(true);
        check(
          desired.kind + '_prepared_offline_withdrawal_is_local',
          checkedTripPeopleEntry(await w.withdraw(local)).phase === 'withdrawn' && proof.real_HTTP_calls === calls
        );
        setForcedOffline(false);
      }
      const blocked = await prepare(w, { kind: 'membership', person_id: c.unlinked, is_active: false });
      const calls = proof.real_HTTP_calls;
      dispatch = false;
      await expect(w.submit(blocked)).rejects.toThrow();
      check(
        'closed_dispatch_keeps_prepared_original_and_sends_nothing',
        proof.real_HTTP_calls === calls &&
          checkedTripPeopleEntry((await w.entries()).find((e) => e.id === blocked.id)!).phase === 'prepared'
      );
      dispatch = true;
      await expect(prepare(w, { kind: 'guest', guest_person_id: null, name: 'Competing change' })).rejects.toThrow();
      check(
        'pending_people_original_blocks_competing_trip_work',
        (await w.entries()).filter((e) => checkedTripPeopleEntry(e).phase === 'prepared').length === 1
      );
      const changed = structuredClone(blocked);
      (changed.row.body as { command: { is_active: boolean } }).command.is_active = true;
      saves = proof.save_requests;
      await expect(w.submit(changed)).rejects.toThrow();
      check('altered_expected_original_cannot_be_sent', proof.save_requests === saves);
      const exported = await prepareOriginalWorkExport();
      check('source_owned_export_preserves_v26_originals', exported.blob.size > 0);
      exported.dispose();
      const currentClient = provider.client;
      if (!currentClient) throw Error('Current SDK required');
      expect((await currentClient.auth.signOut({ scope: 'global' })).error).toBeNull();
      const refused = await first.rpc('get_family_trip_membership_context_v1', {
        p_trip_id: c.trip,
        p_person_id: c.unlinked,
      });
      check('revoked_actual_session_is_denied_by_SQL', refused.error?.code === '42501');
      await expect(w.submit(blocked)).rejects.toThrow();
      check('session_end_preserves_original', (await offlineDb.mutationQueue.get(blocked.id))?.id === blocked.id);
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
  180000
);
