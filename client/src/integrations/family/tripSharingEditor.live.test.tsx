import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyTripSharingEditor } from './FamilyTripSharingEditor';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { activateFamilyFrontend } from './runtime';
import { checkedTripSharingEntry, readTripSharingJournal } from './tripSharingJournal';
const remote = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => remote.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => remote.source }));
const path = process.env.FAMILY_SHARING_CONTROLS343_CONFIG;
it.skipIf(!path)(
  'reviewed desktop and phone link controls use genuine schema343 with durable cold recovery',
  async () => {
    if (!path?.startsWith('/private/tmp/family-sharing-controls343-')) throw Error('Owned local input required');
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
    let saves = 0,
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
        (u.pathname.endsWith('/get_family_trip_link_outcome_v1') && body && JSON.parse(body).p_cancel)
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
    const sdk = createClient(c.api, c.anon, {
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
    const f = await familyImportFixture({
      format: 'family.native-owner.v1',
      source: c.api,
      native_user: 343521,
      user_id: c.owner.id,
      family_id: c.family,
      person_id: c.owner.person,
    });
    try {
      await f.repo.session();
      const native = (await f.repo.views()).ids.register('trip', c.trip);
      const mount = (phone = false) => render(<FamilyTripSharingEditor tripId={native} phone={phone} repo={f.repo} />);
      const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
      const ready = (name: string) => waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
      const review = async (name: string) => {
        await ready(name);
        click(name);
        click('Review change');
        await screen.findByText('Check this change before saving it.');
        await ready('Save change');
      };
      let r = mount();
      await ready('Create public link');
      expect(saves).toBe(0);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Costs' }));
      await review('Create public link');
      expect(saves).toBe(0);
      check('visibility_and_review_perform_no_mutation');
      click('Save change');
      click('Save change');
      const first = ((await screen.findByLabelText('Public link URL')) as HTMLInputElement).value;
      expect(first).toContain('/shared/pr1_');
      await ready('Replace public link');
      expect(saves).toBe(1);
      check('desktop_review_saves_once_with_exact_durable_attempt');
      const original = (await readTripSharingJournal(captureWriteSession())).entries[0];
      expect(JSON.stringify(original)).not.toContain(first.split('/').pop()!);
      expect(checkedTripSharingEntry(original).phase).toBe('committed');
      check('retained_original_and_proof_contain_no_raw_bearer');
      r.unmount();
      r = mount(true);
      await ready('Replace public link');
      expect(screen.queryByLabelText('Public link URL')).not.toBeInTheDocument();
      expect(screen.getByText(/URL is no longer available/)).toBeInTheDocument();
      expect(saves).toBe(1);
      check('phone_reopen_explains_missing_URL_without_reissuing');
      await review('Replace public link');
      lost = true;
      click('Save change');
      await screen.findByRole('alert');
      expect(saves).toBe(2);
      let e = (await readTripSharingJournal(captureWriteSession())).entries.find((e) => e.state === 'pending')!;
      expect(checkedTripSharingEntry(e).phase).toBe('attempted');
      const row = structuredClone(e.row);
      check('lost_reply_preserves_exact_attempted_original');
      r.unmount();
      detachOfflineDatabase();
      await reopenForUser(343521);
      r = mount(true);
      await ready('Check outcome');
      click('Check outcome');
      await screen.findByText('Saved. Current sharing has been refreshed.');
      await ready('Replace public link');
      e = (await readTripSharingJournal(captureWriteSession())).entries.find((x) => x.id === e.id)!;
      expect(e.row).toEqual(row);
      expect(checkedTripSharingEntry(e).phase).toBe('committed');
      expect(saves).toBe(2);
      expect(screen.queryByLabelText('Public link URL')).not.toBeInTheDocument();
      check('cold_browser_recovery_confirms_without_resend_or_token_invention');
      await review('Disable public link');
      click('Save change');
      await screen.findByText('Public link disabled');
      expect(saves).toBe(3);
      expect(screen.queryByLabelText('Public link URL')).not.toBeInTheDocument();
      expect((await readTripSharingJournal(captureWriteSession())).entries).toHaveLength(3);
      check('phone_explicit_revocation_retains_three_exact_terminal_originals');
      expect(markers).toEqual(['attempted', 'attempted', 'attempted']);
      check('every_actual_mutation_followed_its_retained_marker');
      expect((await sdk.auth.signOut({ scope: 'global' })).error).toBeNull();
      writeFileSync(
        c.proof,
        JSON.stringify({
          complete: true,
          checks,
          actual_mutations: saves,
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
      await f.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      _resetNetworkMode();
    }
  },
  180000
);
