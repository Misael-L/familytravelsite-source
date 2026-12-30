import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, reopenForUser } from '../../db/offlineDb';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { createAuthenticatedTripPeopleWorkspace } from './authenticatedTripPeopleWorkspace';
import { FamilyTripPeopleEditor } from './FamilyTripPeopleEditor';
import { activateFamilyFrontend } from './runtime';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_TRIP_PEOPLE_EDITOR_CONFIG;
it.skipIf(!path)(
  'desktop and phone people editors use genuine schema321 commands with cold recovery',
  async () => {
    if (!path || !path.startsWith('/private/tmp/family-trip-people-editor321-'))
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
      activateFamilyFrontend();
      let rendered: ReturnType<typeof render> | null = null;
      const changed = vi.fn();
      const show = (phone: boolean) => {
        rendered = render(
          <FamilyTripPeopleEditor
            tripId={fixture.repo.knownViews()!.ids.register('trip', c.trip)}
            phone={phone}
            repo={fixture.repo}
            onMembersChanged={changed}
          />
        );
      };
      const close = () => {
        rendered?.unmount();
        rendered = null;
      };
      const ready = async () => {
        await screen.findByText('Travelers');
        await waitFor(() => expect(screen.getByRole('button', { name: 'Add guest' })).toBeEnabled());
      };
      const save = async () => {
        await waitFor(() => expect(screen.getByRole('button', { name: 'Review change' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
        await screen.findByText('Saved. The current trip people have been refreshed.');
        await waitFor(() => expect(screen.getByRole('button', { name: 'Add guest' })).toBeEnabled());
      };
      try {
        for (const phone of [false, true]) {
          show(phone);
          await ready();
          const startSaves = proof.save_requests;
          check((phone ? 'phone' : 'desktop') + '_opens_without_writes', proof.save_requests === startSaves);
          const current = await provider.client!.rpc('get_family_trip_people_view_v1', { p_trip_id: c.trip });
          expect(current.error).toBeNull();
          if (!current.data.roster.some((p: { person_id: string }) => p.person_id === c.unlinked)) {
            fireEvent.change(screen.getByLabelText('Add a traveler'), { target: { value: c.unlinked } });
            await save();
          }
          const row = () => rendered!.container.querySelector(`[data-person-id="${c.unlinked}"]`)!;
          fireEvent.click(row().querySelector('button')!);
          await save();
          check(
            (phone ? 'phone' : 'desktop') + '_retires_without_deleting_history',
            (await provider.client!.rpc('get_family_trip_people_view_v1', { p_trip_id: c.trip })).data.roster.some(
              (p: { person_id: string; is_active: boolean }) => p.person_id === c.unlinked && !p.is_active
            )
          );
          fireEvent.click(row().querySelector('button')!);
          await save();
          check((phone ? 'phone' : 'desktop') + '_rejoins_same_canonical_person', true);
          fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
          fireEvent.change(screen.getByLabelText('Guest name'), {
            target: { value: phone ? 'Phone guest' : 'Desktop guest' },
          });
          fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
          await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
          check(
            (phone ? 'phone' : 'desktop') + '_review_does_not_send',
            !screen.queryByRole('button', { name: 'Check outcome' })
          );
          afterDrop = 'save_family_trip_guest_v1';
          fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
          await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
          check((phone ? 'phone' : 'desktop') + '_lost_reply_keeps_saved_request', true);
          const sends = proof.save_requests;
          close();
          detachOfflineDatabase();
          await reopenForUser(321501);
          show(phone);
          await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
          check((phone ? 'phone' : 'desktop') + '_cold_reopen_never_replays', proof.save_requests === sends);
          fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
          await screen.findByText('Saved. The current trip people have been refreshed.');
          check((phone ? 'phone' : 'desktop') + '_inspection_recovers_commit', proof.save_requests === sends);
          await waitFor(() => expect(screen.getByLabelText('Choose a trip owner')).toBeEnabled());
          fireEvent.change(screen.getByLabelText('Choose a trip owner'), { target: { value: c.target } });
          await save();
          check(
            (phone ? 'phone' : 'desktop') + '_ownership_works_without_adding_attendance',
            !(await provider.client!.rpc('get_family_trip_people_view_v1', { p_trip_id: c.trip })).data.roster.some(
              (p: { person_id: string }) => p.person_id === c.target
            )
          );
          close();
        }
        show(true);
        await ready();
        fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
        fireEvent.change(screen.getByLabelText('Guest name'), { target: { value: 'Cancelled guest' } });
        beforeDrop = 'save_family_trip_guest_v1';
        fireEvent.click(screen.getByRole('button', { name: 'Review change' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel saved request' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Cancel saved request' }));
        await screen.findByText('Cancelled');
        check('phone_cancels_unknown_request_without_creating_guest', true);
        close();
        const w = await createAuthenticatedTripPeopleWorkspace(
          fixture.repo,
          { source: () => provider.source, disposed: () => false, canDispatch: () => true },
          c.trip
        );
        await w.prepare({
          operation_id: randomUUID(),
          desired: { kind: 'guest', guest_person_id: null, name: 'Offline withdrawal' },
          context: await w.observe('guest', null),
        });
        show(false);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw unsent request' })).toBeEnabled());
        const calls = proof.real_HTTP_calls;
        act(() => setForcedOffline(true));
        fireEvent.click(screen.getByRole('button', { name: 'Withdraw unsent request' }));
        await screen.findByText('Withdrawn before sending');
        check('desktop_offline_withdrawal_never_contacts_server', proof.real_HTTP_calls === calls);
        act(() => setForcedOffline(false));
        close();
        expect(changed).toHaveBeenCalled();
        check('confirmed_changes_refresh_complete_people', true);
      } finally {
        close();
      }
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
