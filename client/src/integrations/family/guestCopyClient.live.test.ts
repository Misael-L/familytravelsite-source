import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { createGuestCopyClient } from './guestCopyClient';
import { parseGuestCopyWriteContext, prepareGuestCopyOriginal } from './guestCopyContract';
import { createGuestCopyRpc } from './guestCopyRpc';
import { isGuestCopyRpc } from './guestCopyRpcContract';
import { allowsGuestCopyRpc } from './guestCopySdkBoundary';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_GUEST_COPY_CLIENT_CONFIG;
it.skipIf(!path)(
  'qualifies exact guest Copy through genuine local Auth/MFA and RPC, without a website journal or UI admission',
  async () => {
    if (!path || !path.startsWith('/private/tmp/family-guest-copy-client322-'))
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
      durable_website_journal_qualified: false,
    };
    const check = (name: string, ok: boolean) => {
      expect(ok, name).toBe(true);
      proof.checks.push(name);
    };
    let loseReply = false,
      lostAfterCommit = false;
    const http = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(url.origin).toBe(c.api);
      expect(url.pathname.startsWith('/rest/v1/rpc/') || url.pathname.startsWith('/auth/v1/')).toBe(true);
      const body = typeof init.body === 'string' ? init.body : undefined,
        parts = url.pathname.split('/'),
        name = parts[parts.length - 1];
      if (isGuestCopyRpc(name)) expect(allowsGuestCopyRpc(name, body)).toBe(true);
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
        if (response.status === 200) {
          lostAfterCommit = true;
          throw Error('Controlled loss after genuine server commit');
        }
        writeFileSync(
          c.proof + '.rpc-error-private.json',
          JSON.stringify({ status: response.status, value: JSON.parse(response.body.toString('utf8')) })
        );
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
    const frame = (w: ReturnType<typeof parseGuestCopyWriteContext>) =>
      prepareGuestCopyOriginal({
        source_url: c.api,
        operation_id: randomUUID(),
        title: ' Guest-aware independent proposal ',
        write_context: w,
      });
    try {
      const sdk = await mount(c.owner_session),
        identity = await stayAuthIdentity(),
        call = createGuestCopyRpc(identity);
      let scope = {
        version: 1 as const,
        layer: 'published' as const,
        trip_id: c.trip,
        family_id: c.family,
        user_id: c.user,
        person_id: c.person,
        session_id: identity.session_id,
      };
      const owner = {
        source: () => c.api,
        scope: () => scope,
        surface: 'web' as const,
        assertCurrent: () => {
          if (provider.client !== sdk) throw Error('Original SDK owner ended');
        },
      };
      const client = createGuestCopyClient(call, owner),
        w = await client.writeContext(c.trip),
        original = frame(w),
        bytes = JSON.stringify(original);
      check(
        'real_complete_context_is_admitted_for_fixture_only',
        w.admission.commands && w.context.admission.commands === false
      );
      check(
        'same_name_unlinked_child_and_guests_stay_explicit',
        w.context.people.roster.filter((row) => row.display_name === 'Same name').length === 3 &&
          w.context.people.roster.find((row) => row.person_id === c.child)?.identity_kind === 'family_person'
      );
      check(
        'nonattending_author_and_retired_guest_are_observed',
        w.context.people.roster.find((row) => row.person_id === c.person)?.is_active === false &&
          w.context.people.roster.find((row) => row.person_id === c.guests[0])?.is_active === false
      );
      const unknown = await client.inspect(original);
      check('read_and_prepare_do_not_send_a_copy', unknown.status === 'unknown' && proof.save_requests === 0);
      loseReply = true;
      await expect(client.save(original)).rejects.toBeDefined();
      check('lost_reply_occurs_after_real_save', proof.save_requests === 1 && lostAfterCommit);
      const committed = await client.inspect(original),
        ack = committed.acknowledgement;
      if (!ack) throw Error('Missing committed acknowledgement');
      check('original_outcome_recovers_the_real_commit', committed.status === 'committed');
      const mappings = ack.receipt.identities.person_mappings,
        row = (id: string) => mappings.find((m) => m.source_person_id === id);
      check(
        'guest_people_are_fresh_and_distinct',
        c.guests.every((id) => row(id)?.destination_person_id !== id) &&
          new Set(mappings.map((m) => m.destination_person_id)).size === mappings.length
      );
      check(
        'ordinary_child_keeps_canonical_person',
        row(c.child)?.destination_person_id === c.child && row(c.child)?.identity_kind === 'family_person'
      );
      check(
        'retirement_is_not_reactivated_by_copy',
        row(c.guests[0])?.is_active === false && row(c.person)?.is_active === false
      );
      check(
        'booking_traveler_maps_to_destination_guest',
        ack.receipt.identities.booking_people.some(
          (m) =>
            m.source_reservation_id === c.booking &&
            m.source_person_id === c.guests[0] &&
            m.destination_person_id === row(c.guests[0])?.destination_person_id
        )
      );
      check('new_proposal_responsibility_is_the_caller', ack.receipt.proposed_by_person_id === c.person);
      const retry = await client.save(original);
      check(
        'explicit_exact_retry_returns_same_destination',
        retry.destination_trip_id === ack.destination_trip_id && JSON.stringify(original) === bytes
      );
      const cancelledOriginal = frame(await client.writeContext(c.trip)),
        cancelled = await client.cancel(cancelledOriginal);
      check(
        'unknown_request_cancels_without_copy',
        cancelled.status === 'cancelled' && cancelled.acknowledgement === null
      );
      await expect(client.save(cancelledOriginal)).rejects.toBeDefined();
      check('cancelled_operation_cannot_later_copy', (await client.inspect(cancelledOriginal)).status === 'cancelled');
      const stale = frame(await client.writeContext(c.trip));
      const guestContext = await sdk.rpc('get_family_trip_guest_context_v1', {
        p_trip_id: c.trip,
        p_guest_person_id: c.guests[1],
      });
      expect(guestContext.error).toBeNull();
      const g = guestContext.data;
      const changed = await sdk.rpc('save_family_trip_guest_v1', {
        p_command: {
          format: 'family.trip-guest-command.v1',
          operation_id: randomUUID(),
          scope: g.scope,
          expected_revision: g.expected_revision,
          action: 'rename',
          guest_person_id: c.guests[1],
          subject_sha256: g.subject_sha256,
          name: 'Changed source guest',
        },
      });
      expect(changed.error).toBeNull();
      await expect(client.save(stale)).rejects.toBeDefined();
      check('changed_source_refuses_original_without_rebase', (await client.inspect(stale)).status === 'unknown');
      await client.cancel(stale);
      check(
        'stale_original_can_be_cancelled_without_replacement',
        (await client.inspect(stale)).status === 'cancelled'
      );
      const pending = frame(await client.writeContext(c.trip)),
        beforeSwitch = proof.real_HTTP_calls;
      const nextSDK = await mount(c.successor_session),
        nextIdentity = await stayAuthIdentity();
      scope = { ...scope, session_id: nextIdentity.session_id };
      const next = createGuestCopyClient(createGuestCopyRpc(nextIdentity), {
        ...owner,
        assertCurrent: () => {
          if (provider.client !== nextSDK) throw Error('Successor SDK ended');
        },
      });
      const beforeWrite = proof.save_requests;
      await expect(next.save(pending)).rejects.toBeDefined();
      check('successor_cannot_send_old_session_original', proof.save_requests === beforeWrite);
      const recovered = await next.inspect(original);
      check(
        'successor_can_inspect_original_commit',
        recovered.status === 'committed' && recovered.acknowledgement?.destination_trip_id === ack.destination_trip_id
      );
      check('successor_can_cancel_old_unknown_original', (await next.cancel(pending)).status === 'cancelled');
      const calls = proof.real_HTTP_calls;
      await expect(client.inspect(original)).rejects.toBeDefined();
      check('ended_sdk_owner_cannot_dispatch', proof.real_HTTP_calls === calls && beforeSwitch < proof.real_HTTP_calls);
      check('original_bytes_and_dialect_survive_all_recovery', JSON.stringify(original) === bytes);
      const records = {
        write_context: w,
        original,
        unknown_outcome: unknown,
        ack,
        committed_outcome: committed,
        cancelled_original: cancelledOriginal,
        cancelled_outcome: cancelled,
        successor_outcome: recovered,
      };
      writeFileSync(
        c.fixture,
        JSON.stringify(
          { format: 'family.guest-copy-client322-wire.v1', complete: true, synthetic_only: true, records },
          null,
          2
        ) + '\n'
      );
      proof.complete = true;
      writeFileSync(c.proof, JSON.stringify(proof, null, 2) + '\n');
    } finally {
      for (const sdk of clients) await sdk.auth.stopAutoRefresh();
      provider.client = null;
      vi.unstubAllEnvs();
    }
  },
  120000
);
