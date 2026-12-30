import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyTripInvitationPage } from './FamilyTripInvitationPage';
import { FamilyTripSharingEditor } from './FamilyTripSharingEditor';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { activateFamilyFrontend } from './runtime';
import { checkedTripSharingEntry, readTripSharingJournal } from './tripSharingJournal';
const remote = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => remote.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
const path = process.env.FAMILY_INVITATION_CONTROLS343_CONFIG;
it.skipIf(!path)(
  'same-Family invitation UI retains exact acceptance and successor recovery against genuine schema343',
  async () => {
    if (!path?.startsWith('/private/tmp/family-invitation-controls343-')) throw Error('Owned local input required');
    const c = JSON.parse(readFileSync(path, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    remote.source = c.api;
    activateFamilyFrontend();
    _resetNetworkMode();
    installTestLocks();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    useTripStore.setState({ trip: null });
    for (const [k, v] of Object.entries({
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_SHARING_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION: 'local-preserve-v25',
    }))
      vi.stubEnv(k, v);
    const checks: string[] = [],
      markers: string[] = [];
    let accepts = 0,
      saves = 0,
      lost = false,
      calls = 0;
    const check = (name: string) => {
      checks.push(name);
    };
    const http = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/')).toBe(true);
      const body = typeof opts.body === 'string' ? opts.body : undefined;
      if (
        u.pathname.endsWith('/save_family_trip_link_v1') ||
        u.pathname.endsWith('/accept_family_trip_invitation_v1') ||
        (['/get_family_trip_link_outcome_v1', '/get_family_trip_invitation_outcome_v1'].some((n) =>
          u.pathname.endsWith(n)
        ) &&
          body &&
          JSON.parse(body).p_cancel)
      ) {
        const command = JSON.parse(body!).p_command;
        const e = (await readTripSharingJournal(captureWriteSession())).entries.find(
          (e) => e.id === command.operation_id
        )!;
        const p = checkedTripSharingEntry(e);
        expect(p.original.command).toEqual(command);
        expect(['attempted', 'cancellation_pending']).toContain(p.phase);
        markers.push(p.phase);
      }
      const r = await new Promise<{ status: number; bytes: Buffer; headers: Record<string, string> }>(
        (resolve, reject) => {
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
              res.on('end', () =>
                resolve({
                  status: res.statusCode ?? 500,
                  bytes: Buffer.concat(chunks),
                  headers: Object.fromEntries(
                    Object.entries(res.headers).filter((x): x is [string, string] => typeof x[1] === 'string')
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
      calls++;
      if (u.pathname.endsWith('/accept_family_trip_invitation_v1')) {
        accepts++;
        if (lost) {
          lost = false;
          expect(r.status).toBe(200);
          throw Error('Controlled acceptance reply loss');
        }
      }
      if (u.pathname.endsWith('/save_family_trip_link_v1')) {
        saves++;
        if (lost) {
          lost = false;
          expect(r.status).toBe(200);
          throw Error('Controlled lost successful reply');
        }
      }
      return new Response(r.status === 204 ? null : new Uint8Array(r.bytes), { status: r.status, headers: r.headers });
    };
    let sdk = createClient(c.api, c.anon, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'sharing-controls-' + randomUUID(),
      },
      global: { fetch: coreHttpsPlannerPackingFetch(http) },
    });
    remote.client = sdk;
    expect((await sdk.auth.setSession(c.owner_session)).error).toBeNull();
    let f: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    const select = async (
      actor: { id: string; person: string },
      family: string,
      native: number,
      session: { access_token: string; refresh_token: string }
    ) => {
      cleanup();
      if (f) await f.close();
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'invitation-ui-' + randomUUID(),
        },
        global: { fetch: coreHttpsPlannerPackingFetch(http) },
      });
      remote.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
      f = await familyImportFixture({
        format: 'family.native-owner.v1',
        source: c.api,
        native_user: native,
        user_id: actor.id,
        family_id: family,
        person_id: actor.person,
      });
      await f.repo.session();
      return f.repo;
    };
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const ready = (name: string) => waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
    const reviewLink = async (name: string) => {
      await ready(name);
      click(name);
      click('Review change');
      await screen.findByText('Check this change before saving it.');
      await ready('Save change');
    };
    try {
      let repo = await select(c.owner, c.family, 343531, c.owner_session);
      let native = (await repo.views()).ids.register('trip', c.trip);
      let rendered = render(<FamilyTripSharingEditor tripId={native} purpose="trip_invite" repo={repo} />);
      await reviewLink('Create invitation link');
      expect(saves).toBe(0);
      click('Save change');
      const url = ((await screen.findByLabelText('Invitation link URL')) as HTMLInputElement).value;
      await ready('Replace invitation link');
      expect(saves).toBe(1);
      const token = url.split('/').pop()!;
      expect(token).toMatch(/^ti1_/);
      const issued = (await readTripSharingJournal(captureWriteSession())).entries[0];
      expect(JSON.stringify(issued)).not.toContain(token);
      expect(checkedTripSharingEntry(issued).original.command).toMatchObject({
        purpose: 'trip_invite',
        desired: { permissions: null },
      });
      check('reviewed_owner_issues_purpose_separated_invitation_without_retaining_raw_bearer');
      rendered.unmount();
      repo = await select(c.child, c.family, 343532, c.child_session);
      const join = () =>
        render(
          <Routes>
            <Route path="/join/:token" element={<FamilyTripInvitationPage repo={repo} />} />
            <Route path="/trips/:id" element={<p>Qualified destination route</p>} />
          </Routes>,
          { initialEntries: ['/join/' + token] }
        );
      rendered = join();
      await ready('Review joining this trip');
      expect(accepts).toBe(0);
      expect(repo.core).not.toHaveBeenCalled();
      check('child_preview_discloses_minimal_self_state_without_private_trip_read_or_auto_accept');
      click('Review joining this trip');
      await screen.findByText('Join this trip as yourself? Confirm to save your attendance request.');
      await ready('Confirm joining');
      expect(accepts).toBe(0);
      lost = true;
      click('Confirm joining');
      click('Confirm joining');
      await screen.findByRole('alert');
      await ready('Check outcome');
      expect(accepts).toBe(1);
      let original = (await readTripSharingJournal(captureWriteSession())).entries[0];
      const exact = structuredClone(original.row);
      expect(checkedTripSharingEntry(original).phase).toBe('attempted');
      expect(JSON.stringify(original)).not.toContain(token);
      check('explicit_confirmation_retains_exact_self_only_attempt_before_lost_commit_reply');
      rendered.unmount();
      detachOfflineDatabase();
      await reopenForUser(343532);
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'invitation-successor-' + randomUUID(),
        },
        global: { fetch: coreHttpsPlannerPackingFetch(http) },
      });
      remote.client = sdk;
      expect((await sdk.auth.setSession(c.child_successor_session)).error).toBeNull();
      rendered = join();
      await ready('Check outcome');
      await screen.findByText('You are already attending this trip.');
      expect(screen.getByRole('button', { name: 'Retry exact saved request' })).toBeDisabled();
      click('Check outcome');
      await screen.findByText('Your saved attendance request is confirmed. Open the trip to load the current plan.');
      await ready('Open trip');
      original = (await readTripSharingJournal(captureWriteSession())).entries[0];
      expect(original.row).toEqual(exact);
      expect(checkedTripSharingEntry(original).phase).toBe('committed');
      expect(accepts).toBe(1);
      expect(screen.queryByText('Qualified destination route')).not.toBeInTheDocument();
      check('cold_successor_inspects_committed_original_without_rebind_resend_or_automatic_navigation');
      click('Open trip');
      await screen.findByText('Qualified destination route');
      check('opening_the_current_plan_is_explicit_and_uses_destination_authorization');
      rendered.unmount();
      expect((await sdk.auth.signOut({ scope: 'global' })).error).toBeNull();
      repo = await select(c.foreign, c.foreign_family, 343533, c.foreign_session);
      rendered = render(
        <Routes>
          <Route path="/join/:token" element={<FamilyTripInvitationPage repo={repo} />} />
        </Routes>,
        { initialEntries: ['/join/' + token] }
      );
      await screen.findByRole('alert');
      expect(screen.queryByRole('button', { name: 'Review joining this trip' })).not.toBeInTheDocument();
      expect(accepts).toBe(1);
      check('real_other_Family_identity_cannot_preview_or_accept_the_valid_invitation');
      rendered.unmount();
      expect((await sdk.auth.signOut({ scope: 'global' })).error).toBeNull();
      repo = await select(c.owner, c.family, 343531, c.owner_successor_session);
      native = (await repo.views()).ids.register('trip', c.trip);
      rendered = render(<FamilyTripSharingEditor tripId={native} purpose="trip_invite" phone repo={repo} />);
      await ready('Replace invitation link');
      expect(screen.queryByLabelText('Invitation link URL')).not.toBeInTheDocument();
      await reviewLink('Replace invitation link');
      click('Save change');
      const replacement = ((await screen.findByLabelText('Invitation link URL')) as HTMLInputElement).value;
      expect(replacement).not.toBe(url);
      await ready('Disable invitation link');
      await reviewLink('Disable invitation link');
      click('Save change');
      await screen.findByText('Invitation link disabled');
      expect(saves).toBe(3);
      expect(accepts).toBe(1);
      check('phone_owner_explicitly_replaces_and_revokes_without_changing_existing_attendance');
      expect(markers).toEqual(['attempted', 'attempted', 'attempted', 'attempted']);
      check('all_four_real_mutations_follow_their_exact_durable_marker');
      expect((await sdk.auth.signOut({ scope: 'global' })).error).toBeNull();
      writeFileSync(
        c.proof,
        JSON.stringify({
          complete: true,
          checks,
          link_mutations: saves,
          acceptance_mutations: accepts,
          server_calls: calls,
          mutation_markers: markers.length,
          ordinary_App_qualified: false,
          real_browser: false,
          IndexedDB_model: 'fake-indexeddb',
          Web_Locks_model: 'controlled_test_implementation',
        })
      );
    } finally {
      cleanup();
      if (f) await f.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      _resetNetworkMode();
    }
  },
  180000
);
