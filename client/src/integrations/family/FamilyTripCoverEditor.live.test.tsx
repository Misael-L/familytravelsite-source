import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedTripCoverWorkspaceV2 } from './authenticatedTripCoverWorkspace';
import { createAuthenticatedTripMetadataWorkspace } from './authenticatedTripMetadataWorkspace';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { FamilyTripMetadataEditor } from './FamilyTripMetadataEditor';
import { activateFamilyFrontend } from './runtime';
import { parseTripCoverUploadFrameV2 } from './tripCoverUploadFrame';
import { metadataBytesDigest, metadataValueDigest } from './tripMetadataCommandContract';
import { tripMetadataEditorBinding } from './tripMetadataEditorBinding';
import { checkedRetainedTripMetadataEntry, readTripMetadataJournal } from './tripMetadataJournal';
const s = vi.hoisted(() => ({
  source: '',
  client: null as SupabaseClient | null,
  mode: 'write',
  search: vi.fn(),
  normalize: vi.fn(),
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => false }));
vi.mock('./corePrimaryProfile', () => ({ primaryCoreMode: () => s.mode }));
vi.mock('./legacy/data/supabase/unsplash', () => ({ searchUnsplash: (q: string) => s.search(q) }));
vi.mock('../../utils/convertHeic', () => ({ normalizeImageFile: (file: File) => s.normalize(file) }));
const config = process.env.FAMILY_COVER_EDITOR335_CONFIG;
it.skipIf(!config)(
  'uses genuine335 Auth/REST for observed provider commands, lost replies and successor recovery',
  async () => {
    if (!config?.startsWith('/private/tmp/family-cover-editor335-')) throw Error('Owned configuration required');
    const c = JSON.parse(readFileSync(config, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    s.source = c.api;
    const checks: string[] = [],
      calls: string[] = [],
      originals: any[] = [];
    let sdk: SupabaseClient,
      drop = '',
      dropBefore = '';
    let ui: ReturnType<typeof render> | undefined,
      closeAfterSelection = false,
      lastVerification: any;
    let fixture: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
    const persistedBeforeSend: string[] = [];
    const raw = async (input: RequestInfo | URL, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      const binary = u.pathname === '/functions/v1/save-existing-trip-cover',
        selection = u.pathname === '/functions/v1/verify-trip-cover-photo',
        edge = binary || selection;
      expect(edge || u.pathname.startsWith('/auth/v1/') || u.pathname.startsWith('/rest/v1/rpc/')).toBe(true);
      const body =
        typeof opts.body === 'string'
          ? Buffer.from(opts.body)
          : opts.body instanceof ArrayBuffer
            ? Buffer.from(opts.body)
            : undefined;
      const args = body && u.pathname.startsWith('/rest/v1/') ? JSON.parse(body.toString('utf8')) : null;
      const name = u.pathname.split('/').pop();
      const command = binary ? parseTripCoverUploadFrameV2(opts.body) : args?.p_command;
      if (binary || name?.startsWith('save_family_trip_') || args?.p_cancel === true) {
        const entry = (await readTripMetadataJournal(captureWriteSession())).entries.find(
          (e) => e.id === command.operation_id
        );
        expect(entry).toBeDefined();
        const phase = (await checkedRetainedTripMetadataEntry(entry!)).phase;
        expect(phase).toBe(args?.p_cancel === true ? 'cancellation_pending' : 'attempted');
        persistedBeforeSend.push(phase);
      }
      if (dropBefore === name) {
        dropBefore = '';
        throw Error('Owned interruption before server send');
      }

      const result = await new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
        const q = request(
          edge ? new URL('http://127.0.0.1:' + (binary ? c.upload_port : c.selection_port) + u.pathname) : u,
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
      if (selection && result.status === 200) {
        lastVerification = JSON.parse(result.body.toString('utf8'));
        if (closeAfterSelection) {
          closeAfterSelection = false;
          act(() => ui?.unmount());
        }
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
    const login = async (session: any) => {
      sdk = createClient(c.api, c.anon, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'editor335-' + randomUUID(),
        },
        global: { fetch: coreHttpsPlannerPackingFetch(raw) },
      });
      s.client = sdk;
      expect((await sdk.auth.setSession(session)).error).toBeNull();
      expect((await stayAuthIdentity()).user_id).toBe(c.user);
    };
    const check = (name: string) => {
        checks.push(name);
        writeFileSync(c.proof, JSON.stringify({ complete: false, checks }) + '\n');
      },
      confirmed = vi.fn();
    for (const [key, value] of Object.entries({
      VITE_SUPABASE_URL: c.api,
      VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
      VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION: 'local-original-v1',
      VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION: 'local-preserve-v20',
      VITE_FAMILY_TRIP_METADATA_EDITOR_QUALIFICATION: 'local-reviewed-v1',
      VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION: 'local-original-v2',
      VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION: 'local-preserve-v22',
      VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION: 'local-inspected-v2',
      VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION: 'local-verified-v1',
      VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION: 'local-reviewed-v2',
    }))
      vi.stubEnv(key, value);
    _resetNetworkMode();
    try {
      activateFamilyFrontend();
      await login(c.owner_session);
      installTestLocks();
      useTripStore.setState({ trip: null });
      const nativeUser = 193337,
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
      vi.spyOn(f.repo, 'tripHeader').mockRejectedValue(Error('Active-only read forbidden'));
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:owned-editor335');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const env = { source: () => s.source, disposed: () => false, canDispatch: () => true },
        open = () => createAuthenticatedTripCoverWorkspaceV2(f.repo, env, c.trip),
        journal = () => readTripMetadataJournal(captureWriteSession());
      const bytes = Uint8Array.from(Buffer.from(c.image, 'base64')),
        digest = await metadataBytesDigest(bytes.buffer),
        file = () => new File([bytes], 'cover.png', { type: 'image/png' });
      s.normalize.mockImplementation(async (file: File) => file);
      s.search.mockResolvedValue([
        {
          id: 'SyntheticPhoto1',
          url: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=1080',
          thumb: 'https://images.unsplash.com/photo-1700000000000-a1b2c3d4e5f6?w=200',
          photographer: 'Raw search credit',
          description: 'Synthetic sea',
        },
      ]);
      const legacy = await createAuthenticatedTripMetadataWorkspace(f.repo, env, c.trip);
      const legacyDone = await legacy.submit(
        await legacy.prepare({
          operation_id: randomUUID(),
          context: await legacy.observe('cover'),
          desired: {
            kind: 'cover',
            desired: { kind: 'remote', url: 'https://images.example.invalid/known-legacy.png' },
          },
        })
      );
      const mount = async (phone = false) => {
        ui = render(<FamilyTripMetadataEditor tripId={native} phone={phone} repo={f.repo} onConfirmed={confirmed} />);
        await screen.findByLabelText('Title');
        await waitFor(
          () =>
            expect(ui!.container.querySelector('[data-trip-metadata-editor]')).toHaveAttribute('aria-busy', 'false'),
          { timeout: 8000 }
        );
      };
      const review = async (kind = 'cover') => {
        fireEvent.click(
          screen.getByRole('button', { name: kind === 'cover' ? 'Review cover change' : 'Review trip details' })
        );
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save change' })).toBeEnabled());
      };
      const save = async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
        await screen.findByText('Saved. The current trip details have been refreshed.');
        await waitFor(() => expect(screen.getByRole('button', { name: 'Review trip details' })).toBeEnabled());
      };
      const search = async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Search Unsplash' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Use Unsplash photo by Raw search credit' }));
      };
      await mount();
      const n = (await journal()).entries.length;
      await search();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
      expect((await journal()).entries).toHaveLength(n);
      expect((await (await open()).observe()).cover.kind).toBe('remote');
      const credit = within(ui!.container.querySelector('[data-cover-credit]') as HTMLElement);
      expect(credit.getByRole('link', { name: 'Synthetic Créatrice 東京' })).toHaveAttribute(
        'href',
        lastVerification.author.profile_url
      );
      expect(credit.getByRole('link', { name: 'Unsplash' })).toHaveAttribute('href', lastVerification.photo_url);
      const verified = structuredClone(lastVerification);
      await review();
      await save();
      expect((await (await open()).observe()).cover).toMatchObject({ kind: 'external', fact_id: verified.fact_id });
      check('desktop_picker_verifies_only_photo_identity_and_reviews_credit_before_v2_save');
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Reviewed website trip' } });
      await review('header');
      await save();
      expect(ui!.container.querySelector('[data-cover-credit]')).toHaveTextContent('Synthetic Créatrice 東京');
      const modernBinding = await tripMetadataEditorBinding(f.repo, native, () => true),
        current = await modernBinding.confirm(legacyDone);
      expect(current.cover).toMatchObject({
        format: 'family.trip-cover-context.v2',
        cover: { kind: 'external', fact_id: verified.fact_id },
      });
      check('v1_header_and_original_recovery_keep_authoritative_v2_credit_without_rebasing');
      ui!.unmount();
      await mount(true);
      expect(ui!.container.querySelector('[data-trip-metadata-editor]')).toHaveAttribute(
        'data-trip-metadata-editor',
        'phone'
      );
      expect(ui!.container.querySelector('[data-cover-credit]')).toHaveTextContent('Synthetic Créatrice 東京');
      fireEvent.change(screen.getByLabelText('Add cover image (or drag & drop)'), { target: { files: [file()] } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
      await review();
      drop = 'save-existing-trip-cover';
      fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
      expect(drop).toBe('');
      const lost = (await journal()).entries.find((e) => e.state === 'pending')!;
      expect((await checkedRetainedTripMetadataEntry(lost)).phase).toBe('attempted');
      const exact = structuredClone(lost.row);
      ui!.unmount();
      detachOfflineDatabase();
      await reopenForUser(nativeUser);
      await mount(true);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
      await waitFor(() =>
        expect(
          screen.getAllByAltText('Cover Image').some((e) => e.getAttribute('src') === 'blob:owned-editor335')
        ).toBe(true)
      );
      const uploads = calls.filter((x) => x.endsWith('/save-existing-trip-cover')).length;
      fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
      await screen.findByText('Saved. The current trip details have been refreshed.');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Review trip details' })).toBeEnabled());
      expect(calls.filter((x) => x.endsWith('/save-existing-trip-cover'))).toHaveLength(uploads);
      expect((await journal()).entries.find((e) => e.id === lost.id)!.row).toEqual(exact);
      expect((await (await open()).observe()).cover).toMatchObject({ kind: 'private', sha256: digest });
      check('phone_binary_upload_real_Edge_commit_loss_cold_reopen_recovers_original_and_image_without_resend');
      fireEvent.click(screen.getByRole('button', { name: 'Remove cover image' }));
      await review();
      await save();
      expect((await (await open()).observe()).cover).toEqual({ kind: 'none' });
      expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
      check('reviewed_clear_retains_registered_image_and_request_history');
      ui!.unmount();
      for (const dialect of ['v1', 'v2']) {
        const desired = {
          kind: 'upload' as const,
          sha256: digest,
          mime_type: 'image/png' as const,
          byte_size: bytes.length,
        };
        if (dialect === 'v1') {
          const w = await createAuthenticatedTripMetadataWorkspace(f.repo, env, c.trip);
          await w.prepare({
            operation_id: randomUUID(),
            context: await w.observe('cover'),
            desired: { kind: 'cover', desired },
            image: bytes.buffer,
          });
        } else {
          const w = await open();
          await w.prepare({ operation_id: randomUUID(), context: await w.observe(), desired, image: bytes.buffer });
        }
        setForcedOffline(true);
        const before = calls.length;
        ui = render(<FamilyTripMetadataEditor tripId={native} phone repo={f.repo} />);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Withdraw unsent request' })).toBeEnabled());
        fireEvent.click(screen.getByRole('button', { name: 'Withdraw unsent request' }));
        await screen.findByText('Withdrawn before sending');
        expect(calls).toHaveLength(before);
        ui.unmount();
        setForcedOffline(false);
      }
      expect(await offlineDb.familyTripMetadataImages.count()).toBe(1);
      check('mixed_v1_v2_prepared_uploads_withdraw_offline_without_Auth_or_HTTP_and_share_bytes');
      await mount();
      fireEvent.change(screen.getByLabelText('Add cover image (or drag & drop)'), { target: { files: [file()] } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Review cover change' })).toBeEnabled());
      await review();
      dropBefore = 'save-existing-trip-cover';
      fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel saved request' })).toBeEnabled());
      expect(dropBefore).toBe('');
      drop = 'get_family_trip_cover_outcome_v2';
      fireEvent.click(screen.getByRole('button', { name: 'Cancel saved request' }));
      await screen.findByText('Cancellation not confirmed');
      expect(drop).toBe('');
      ui!.unmount();
      await login(c.successor_session);
      await mount(true);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Check outcome' })).toBeEnabled());
      expect(screen.queryByRole('button', { name: 'Retry exact saved request' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Check outcome' }));
      await screen.findByText('Cancelled');
      check('lost_cancellation_is_terminal_under_successor_and_never_retries_original_session');
      ui!.unmount();
      await mount();
      closeAfterSelection = true;
      await search();
      await waitFor(() => expect(closeAfterSelection).toBe(false));
      await waitFor(() => expect(ui!.container).toBeEmptyDOMElement());
      expect((await (await open()).observe()).cover).toEqual({ kind: 'none' });
      expect((await journal()).entries.every((e) => e.state !== 'pending')).toBe(true);
      check('closing_during_actual_verified_response_withholds_selection_and_keeps_current_cover');
      for (const e of (await journal()).entries) {
        const x = await checkedRetainedTripMetadataEntry(e);
        if (x.outcome?.acknowledgement)
          originals.push({
            command: x.original.command,
            sha256: await metadataValueDigest(x.original.command),
            ack: x.outcome.acknowledgement,
          });
      }
      expect(originals).toHaveLength(6);
      expect(f.repo.tripHeader).not.toHaveBeenCalled();
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            complete: true,
            checks,
            originals,
            verified: [verified],
            real_HTTP_calls: calls.length,
            persistedBeforeSend,
            image_sha256: digest,
            image_rows: await offlineDb.familyTripMetadataImages.count(),
            react_editor_qualified: true,
            compiled_product: false,
            hosted_calls: false,
            provider_tracking: false,
          },
          null,
          2
        ) + '\n'
      );
    } finally {
      cleanup();
      if (fixture) await fixture.close();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      _resetNetworkMode();
      s.client = null;
    }
  },
  120000
);
