import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dexie from 'dexie';
import { bypass } from 'msw';
import { Buffer, Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildUser } from '../../../tests/helpers/factories';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import FileManager from '../../components/Files/FileManager';
import { FileSelectionResults } from '../../components/Files/FileSelectionResults';
import { detachOfflineDatabase, offlineDb, reopenAnonymous, reopenForUser } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../db/sourceDatabase';
import MFileTrashSheet from '../../mobile/screens/trip/tabs/MFileTrashSheet';
import { fileRepo } from '../../repo/fileRepo';
import { currentPlannerFileLifecyclePort } from '../../repo/plannerFileLifecyclePort';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { clearSignedOut } from '../../utils/signedOut';
import { plannerActionAvailable } from './plannerActionAvailability';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { plannerCacheDb } from './plannerCache';
import { createFamilyPlannerCohort } from './plannerCohort';
import { familyAuthStore, FamilyFrontendRepository } from './repository';
import { activateFamilyFrontend } from './runtime';
import { createFamilyAxiosAdapter } from './transport';
import { useFamilyUiPermissions } from './uiPermissions';

type Actor = {
  id: string;
  person: string;
  family: string;
  token: string;
  email: string;
  password: string;
  factor: string;
  secret: string;
  aal1_token: string;
};
type Fixture = {
  format: string;
  api: string;
  anon_key: string;
  trip_id: string;
  family_id: string;
  owner: Actor;
  peer: Actor;
  outsider: Actor;
  directory: string;
  location_id: string;
  booking_id: string;
  control: string;
};
const filename = process.env.FAMILY_FILE_LIFECYCLE_LIVE_FIXTURE;
if (
  filename &&
  !/^\/private\/tmp\/family-b03c3-native-lifecycle-20261204\/service-[a-z0-9-]+\/services\/sdk-fixture-private.json$/.test(
    filename
  )
)
  throw Error('Explicit owned upload fixture required');
const f = filename ? (JSON.parse(readFileSync(filename, 'utf8')) as Fixture) : null;
if (f && (f.format !== 'family.file-lifecycle-live-fixture.v1' || !/^http:\/\/127\.0\.0\.1:59[0-9]{3}$/.test(f.api)))
  throw Error('Owned loopback services required');
let sdk: SupabaseClient,
  repo: FamilyFrontendRepository,
  cohort: ReturnType<typeof createFamilyPlannerCohort>,
  release: (() => void) | undefined,
  releaseSource: (() => void) | undefined;
let localOwner: SourceDatabaseOwner,
  active = true,
  drop = '',
  failRead = false,
  nativeTrip = 0,
  uploads = 0,
  finalizers = 0,
  executions = 0,
  selections = 0;

const names = new Set<string>();
const originalAdapter = api.defaults.adapter;
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => f?.api ?? 'http://127.0.0.1:59840' }));
function present<T>(value: T | null | undefined): T {
  if (value == null) throw Error('Expected a current fixture value');
  return value;
}
function configured() {
  if (!f) throw Error('Owned fixture not selected');
  return f;
}
function createSdk(token = configured().owner.token) {
  const row = configured(),
    key = 'upload-live-' + crypto.randomUUID(),
    memory = new Map<string, string>();
  memory.set(
    key,
    JSON.stringify({
      access_token: token,
      refresh_token: 'not-used-fixture',
      expires_at: Date.now() / 1000 + 3000,
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: row.owner.id,
        aud: 'authenticated',
        role: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: '2026-12-04T00:00:00Z',
      },
    })
  );
  return createClient(row.api, row.anon_key, {
    auth: {
      storageKey: key,
      storage: {
        getItem: (k) => memory.get(k) ?? null,
        setItem: (k, v) => {
          memory.set(k, v);
        },
        removeItem: (k) => {
          memory.delete(k);
        },
      },
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init),
          url = new URL(request.url);
        if (url.origin !== row.api) throw Error('Nonlocal upload request refused');
        const upload = url.pathname.startsWith('/storage/v1/object/trip-files/') && request.method === 'POST';
        const final = url.pathname === '/functions/v1/finalize-private-upload';
        const selection = url.pathname === '/rest/v1/rpc/execute_family_trip_file_selection_v1';
        const execute = url.pathname === '/rest/v1/rpc/execute_family_trip_file_command_v2';
        if (selection) selections++;
        if (execute) executions++;
        if (upload) uploads++;
        if (final) finalizers++;
        if (failRead && url.pathname === '/rest/v1/rpc/get_family_complete_planner_view_v1')
          throw new TypeError('Deliberate lost complete read');
        const response = await fetch(bypass(request));

        if (
          (drop === 'upload' && upload) ||
          (drop === 'finalizer' && final && response.status === 200) ||
          (drop === 'command' && execute && response.status === 200) ||
          (drop === 'selection' && selection && response.status === 200)
        ) {
          drop = '';
          expect(response.status).toBe(200);
          throw new TypeError('Deliberate lost committed response');
        }
        return response;
      },
    },
  });
}
async function install() {
  const row = configured();
  repo = new FamilyFrontendRepository(
    async () => ({
      userId: row.owner.id,
      familyId: row.family_id,
      personId: row.owner.person,
      user: {
        username: 'Synthetic live uploader',
        email: 'fixture@example.invalid',
        avatar_url: null,
        created_at: '2026-12-04T00:00:00Z',
      },
    }),
    undefined,
    () => ({ userId: row.owner.id, familyId: row.family_id, personId: row.owner.person, source: row.api })
  );
  const ids = (await repo.views()).ids,
    nativeUser = ids.register('person', row.owner.person);
  nativeTrip = ids.register('trip', row.trip_id);
  localOwner = {
    format: 'family.native-owner.v1',
    source: row.api,
    user_id: row.owner.id,
    family_id: row.family_id,
    person_id: row.owner.person,
    native_user: nativeUser,
  };
  if (!releaseSource)
    releaseSource = installSourcePolicy({
      select: async () => {
        const name = await sourceOwnerName(localOwner);
        if (!names.has(name)) {
          expect(await Dexie.exists(name)).toBe(false);
          names.add(name);
        }
        return { name, owner: localOwner, current: () => active, writable: () => active, initialize: () => active };
      },
      read: async () => ({
        name: await sourceOwnerName(localOwner),
        owner: localOwner,
        current: () => active,
        writable: () => active,
        initialize: () => active,
      }),
    });
  await reopenForUser(nativeUser);
  useAuthStore.setState({
    user: buildUser({ id: nativeUser, role: 'admin' }),
    isAuthenticated: true,
    isLoading: false,
    authCheckFailed: false,
    loggingOut: false,
  });
  familyAuthStore.setState({
    isAuthenticated: true,
    isLoading: false,
    authUserId: row.owner.id,
    familyId: row.family_id,
    personId: row.owner.person,
    authGate: 'ok',
    authCheckFailed: false,
  });
  cohort = createFamilyPlannerCohort(repo, {
    source: () => row.api,
    reportError: () => {},
    completePlanner: true,
    fileUploadRecovery: true,
    fileCommands: true,
    fileLifecycle: true,
  });
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  release = cohort.install();
  try {
    await useTripStore.getState().loadTrip(row.trip_id);
  } catch (error) {
    if (!currentPlannerBoundaryOwner()?.getProblem()?.taskRecovery) throw error;
    return;
  }
  const policy = await repo.policy(row.trip_id);
  expect(policy.outcomes['trip.files.upload']).toBe('direct');
  useFamilyUiPermissions.setState({
    controller: {
      isCurrent: () => currentPlannerBoundaryOwner()?.get()?.trip === row.trip_id,
      supportsAction: plannerActionAvailable,
      gov: { layer: 'published', canMutate: policy.canMutate, actionOutcomes: policy.outcomes } as never,
    },
  });
  expect(currentPlannerBoundaryOwner()?.get()?.trip).toBe(row.trip_id);
}
function form() {
  const value = new FormData();
  value.set(
    'file',
    new File(['%PDF-1.4\nSynthetic native upload\n%%EOF'], `native-ticket-${crypto.randomUUID()}.pdf`, {
      type: 'application/pdf',
    })
  );
  return value;
}
async function control(action: string) {
  const row = configured();
  const r = await fetch(
    bypass(
      new Request(row.api + '/__fixture/control', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-fixture-control': row.control },
        body: JSON.stringify({ action }),
      })
    )
  );
  expect(r.status).toBe(200);
}
async function freshSignIn() {
  const row = configured();
  const next = createSdk();
  const login = await next.auth.signInWithPassword({ email: row.owner.email, password: row.owner.password });
  expect(login.error).toBeNull();
  const secret = row.owner.secret;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=/g, '')) bits += alphabet.indexOf(c.toUpperCase()).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', key).update(counter).digest(),
    offset = hash[19] & 15,
    code = String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
  const verified = await next.auth.mfa.challengeAndVerify({ factorId: row.owner.factor, code });
  expect(verified.error).toBeNull();
  return next;
}
describe.skipIf(!f)('owned real Auth/Storage/finalizer with the complete native cohort', () => {
  beforeEach(async () => {
    active = true;
    drop = '';
    failRead = false;
    uploads = 0;
    finalizers = 0;
    executions = 0;
    selections = 0;
    
    installTestLocks();
    _resetNetworkMode();
    setAuthed(true);
    clearSignedOut();
    activateFamilyFrontend();
    vi.stubGlobal('Blob', NativeBlob);
    vi.stubGlobal('File', NativeFile);
    const nativeData = await new Response('', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }).formData();
    vi.stubGlobal('FormData', nativeData.constructor);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await reopenAnonymous();
    sdk = createSdk();
    expect((await sdk.auth.getSession()).error).toBeNull();
    await install();
  });
  afterEach(async () => {
    cleanup();
    try {
      await control('restore_owner');
    } finally {
      release?.();
      release = undefined;
      active = false;
      releaseSource?.();
      releaseSource = undefined;
      detachOfflineDatabase();
      await reopenAnonymous();
      for (const name of names) await Dexie.delete(name);
      names.clear();
      await Promise.all(plannerCacheDb.tables.map((t) => t.clear()));
      api.defaults.adapter = originalAdapter;
      useFamilyUiPermissions.setState({ controller: null });
      useTripStore.getState().resetTrip();
      setAuthed(false);
      vi.unstubAllGlobals();
    }
  });
  async function upload() {
    return useTripStore.getState().addFile(nativeTrip, form());
  }
  async function cold() {
    release?.();
    release = undefined;
    detachOfflineDatabase();
    useTripStore.getState().resetTrip();
    await install();
  }
  async function pending() {
    const rows = await offlineDb.mutationQueue.toArray();
    expect(rows).toHaveLength(1);
    return rows[0];
  }
  async function recovery() {
    const problem = present(currentPlannerBoundaryOwner()?.getProblem());
    const task = await present(problem.taskRecovery).inspect();
    return present(task);
  }
  it('real upload then native note/star/location/booking changes publish coherent files and retain original bytes', async () => {
    const file = await upload(),
      ids = (await repo.views()).ids;
    const original = (await offlineDb.familyFileUploads.toArray())[0];
    const completedFinalizers = finalizers;
    await fileRepo.update(nativeTrip, file.id, { description: 'Original booking note' });
    await fileRepo.toggleStar(nativeTrip, file.id);
    await useTripStore
      .getState()
      .linkFile(nativeTrip, file.id, { place_id: ids.register('place', configured().location_id) });
    await useTripStore
      .getState()
      .linkFile(nativeTrip, file.id, { reservation_id: ids.register('reservation', configured().booking_id) });
    let current = present(useTripStore.getState().files.find((x) => x.id === file.id));
    expect(current).toMatchObject({ description: 'Original booking note', starred: 1 });
    expect(current.linked_place_ids).toEqual([ids.register('place', configured().location_id)]);
    expect(current.linked_reservation_ids).toEqual([ids.register('reservation', configured().booking_id)]);
    await useTripStore
      .getState()
      .unlinkFileFromReservation(nativeTrip, current, ids.register('reservation', configured().booking_id));
    await fileRepo.removeLinkTo(
      nativeTrip,
      file.id,
      (l) => l.place_id === ids.register('place', configured().location_id)
    );
    current = present(useTripStore.getState().files.find((x) => x.id === file.id));
    expect(current.linked_place_ids).toEqual([]);
    expect(current.linked_reservation_ids).toEqual([]);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(executions).toBe(6);
    expect(uploads).toBe(1);
    expect(finalizers).toBe(completedFinalizers);
    const downloaded = await sdk.storage.from('trip-files').download(original.original.storagePath);
    expect(downloaded.error).toBeNull();
    expect(await present(downloaded.data).text()).toBe(await original.original.blob.text());
  });
  it('same native double-click commits one explicit star change', async () => {
    const f = await upload();
    await Promise.all([fileRepo.toggleStar(nativeTrip, f.id), fileRepo.toggleStar(nativeTrip, f.id)]);
    expect(executions).toBe(1);
    expect(useTripStore.getState().files.find((x) => x.id === f.id)?.starred).toBe(1);
  });
  it('lost committed response recovers cold without a second execute', async () => {
    const f = await upload();
    drop = 'command';
    await expect(fileRepo.update(nativeTrip, f.id, { description: 'Retain me' })).rejects.toBeDefined();
    const row = await pending();
    expect(row.body).toMatchObject({ format: 'family.trip-file-intent.v2' });
    await cold();
    expect(await pending()).toEqual(row);
    await (await recovery()).check();
    expect(executions).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(useTripStore.getState().files.find((x) => x.id === f.id)?.description).toBe('Retain me');
  });
  it('a failed complete refresh keeps a committed original until a fresh complete view succeeds', async () => {
    const f = await upload();
    failRead = true;
    await expect(fileRepo.toggleStar(nativeTrip, f.id)).rejects.toBeDefined();
    await pending();
    failRead = false;
    await cold();
    await (await recovery()).check();
    expect(executions).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('offline original survives close/open and generic flush, then retries exactly once', async () => {
    const f = await upload();
    setForcedOffline(true);
    await expect(fileRepo.update(nativeTrip, f.id, { description: 'Offline original' })).rejects.toBeDefined();
    const row = await pending();
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(executions).toBe(0);
    expect(await pending()).toEqual(row);
    await cold();
    await (await recovery()).retry();
    expect(executions).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('new AAL2 session inspects an old unreceived command and cancels without sending it', async () => {
    const f = await upload();
    setForcedOffline(true);
    await expect(fileRepo.toggleStar(nativeTrip, f.id)).rejects.toBeDefined();
    await pending();
    setForcedOffline(false);
    sdk = await freshSignIn();
    await cold();
    const task = await recovery();
    expect(task.intent).toBe('cancel-command');
    await task.retry();
    expect(executions).toBe(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(currentPlannerBoundaryOwner()?.getProblem()).toBeNull();
    expect(currentPlannerBoundaryOwner()?.get()?.trip).toBe(configured().trip_id);
  });
  it('real membership suspension keeps a cold original and restores its recovery after reinstatement', async () => {
    const f = await upload();
    drop = 'command';
    await expect(fileRepo.toggleStar(nativeTrip, f.id)).rejects.toBeDefined();
    const row = await pending();
    await control('suspend_owner');
    await cold();
    const task = await recovery();
    await expect(task.check()).rejects.toBeDefined();
    expect(await pending()).toEqual(row);
    await control('restore_owner');
    await cold();
    await (await recovery()).check();
    expect(executions).toBe(1);
  });
  async function lifecycle(fileId: number, action: 'trash' | 'purge' | 'restore') {
    const id = (await repo.views()).ids.uuid('file', fileId);
    const { data: c, error } = await sdk.rpc('get_family_trip_file_lifecycle_v1', {
      p_trip_id: configured().trip_id,
      p_file_id: id,
    });
    expect(error).toBeNull();
    const saved = await sdk.rpc('execute_family_trip_file_lifecycle_v1', {
      p_command: {
        format: 'family.trip-file-lifecycle-command.v1',
        scope: c.scope,
        operation_id: crypto.randomUUID(),
        file_id: id,
        observation: c.observation,
        action,
      },
    });
    expect(saved.error).toBeNull();
  }
  async function latest() {
    const d = present(originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)));
    return present(d.file_selection[d.file_selection.length - 1]);
  }
  it('native Trash and restore publish complete views without removing original bytes', async () => {
    const file = await upload();
    expect(plannerActionAvailable('file_delete')).toBe(true);
    await useTripStore.getState().deleteFile(nativeTrip, file.id);
    expect(useTripStore.getState().files.some((f) => f.id === file.id)).toBe(false);
    expect(useTripStore.getState().familyFileWorkspace?.trash.some((f) => f.id === file.id)).toBe(true);
    await fileRepo.restore(nativeTrip, file.id);
    expect(useTripStore.getState().files.some((f) => f.id === file.id)).toBe(true);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('a purge request remains visible and never claims physical deletion', async () => {
    const file = await upload();
    await fileRepo.delete(nativeTrip, file.id);
    await fileRepo.permanentDelete(nativeTrip, file.id);
    const item = useTripStore
      .getState()
      .familyFileWorkspace?.view.trash.files.find(
        (f) => f.file_id === present(repo.knownViews()).ids.uuid('file', file.id)
      );
    expect(item?.state.phase).toBe('purge_queued');
    const entry = await latest();
    expect(entry.proof).toMatchObject({ acknowledgement: { bytes_deleted: false } });
    expect(useTripStore.getState().familyFileWorkspace?.trash.some((f) => f.id === file.id)).toBe(true);
  });
  it('a lost selected response recovers cold without a second selected execute', async () => {
    const file = await upload();
    drop = 'selection';
    await expect(fileRepo.delete(nativeTrip, file.id)).rejects.toBeDefined();
    const original = await pending();
    await cold();
    expect(await pending()).toEqual(original);
    await (await recovery()).check();
    expect(selections).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await latest()).row).toEqual(original);
    expect(useTripStore.getState().familyFileWorkspace?.trash.some((f) => f.id === file.id)).toBe(true);
  });
  it('an exact partial bulk selection keeps every result and every original', async () => {
    const a = await upload(),
      b = await upload();
    await fileRepo.addLink(nativeTrip, b.id, {
      reservation_id: (await repo.views()).ids.register('reservation', configured().booking_id),
    });
    await fileRepo.delete(nativeTrip, a.id);
    await fileRepo.delete(nativeTrip, b.id);
    await expect(present(currentPlannerFileLifecyclePort()).change(nativeTrip, [a.id, b.id], 'purge')).rejects.toThrow(
      'remain unchanged'
    );
    const entry = await latest();
    expect(entry.proof).toMatchObject({
      acknowledgement: { results: [{ status: 'committed' }, { status: 'refused', reason: 'references' }] },
    });
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    render(<FileSelectionResults tripId={nativeTrip} />);
    await screen.findByText('Latest file selection: 1 confirmed, 1 unchanged');
    fireEvent.click(screen.getByText('Latest file selection: 1 confirmed, 1 unchanged'));
    expect(screen.getByText(/Still attached or retained for Undo/)).toBeVisible();
  });
  it('Empty Trash freezes the complete visible selection without silently dropping held files', async () => {
    const f = await upload();
    await fileRepo.delete(nativeTrip, f.id);
    const expected = present(useTripStore.getState().familyFileWorkspace).trash.map((f) =>
      present(repo.knownViews()).ids.uuid('file', f.id)
    );
    try {
      await fileRepo.emptyTrash(nativeTrip);
    } catch (error) {
      expect(error).toMatchObject({ message: expect.stringContaining('remain unchanged') });
    }
    const entry = await latest();
    expect(
      (entry.row.body as { command: { files: { file_id: string }[] } }).command.files.map((f) => f.file_id)
    ).toEqual(expected);
  });
  it('metadata recovery confirms the original after another action Trashed its file', async () => {
    const f = await upload();
    drop = 'command';
    await expect(fileRepo.update(nativeTrip, f.id, { description: 'Metadata kept after Trash' })).rejects.toBeDefined();
    const row = await pending();
    await lifecycle(f.id, 'trash');
    await cold();
    await (await recovery()).check();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(executions).toBe(1);
    expect(useTripStore.getState().familyFileWorkspace?.trash.find((x) => x.id === f.id)?.description).toBe(
      'Metadata kept after Trash'
    );
    expect(row.body).toMatchObject({ format: 'family.trip-file-intent.v2' });
  });
  it('metadata recovery confirms the original after real Storage purge', async () => {
    const file = await upload();
    drop = 'command';
    await expect(
      fileRepo.update(nativeTrip, file.id, { description: 'Metadata proof survives purge' })
    ).rejects.toBeDefined();
    await lifecycle(file.id, 'trash');
    await lifecycle(file.id, 'purge');
    const response = await fetch(
      bypass(
        new Request(configured().api + '/__fixture/purge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-fixture-control': configured().control },
          body: JSON.stringify({ file_id: present(repo.knownViews()).ids.uuid('file', file.id) }),
        })
      )
    );
    expect(response.status).toBe(200);
    await cold();
    await (await recovery()).check();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(executions).toBe(1);
    expect(useTripStore.getState().files.some((f) => f.id === file.id)).toBe(false);
    expect(useTripStore.getState().familyFileWorkspace?.trash.some((f) => f.id === file.id)).toBe(false);
  });

  it('desktop controls show retained Trash and restore from the complete view', async () => {
    const file = await upload();
    await fileRepo.delete(nativeTrip, file.id);
    const state = useTripStore.getState();
    const ui = render(
      <FileManager
        tripId={nativeTrip}
        files={state.files}
        onUpload={(fd) => useTripStore.getState().addFile(nativeTrip, fd)}
        onDelete={(id) => useTripStore.getState().deleteFile(nativeTrip, id)}
        places={state.places}
        reservations={state.reservations}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'files.trash' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'files.restore' }).length).toBeGreaterThan(0));
    const row = present(
      present(
        screen.getAllByRole('button', { name: file.original_name }).find((button) => button.hasAttribute('disabled'))
      ).parentElement
    );
    fireEvent.click(within(row).getByRole('button', { name: 'files.restore' }));
    await waitFor(() => expect(useTripStore.getState().files.some((f) => f.id === file.id)).toBe(true), {
      timeout: 5000,
    });
    ui.unmount();
  });
  it('phone Trash uses the same complete retained view and restore action', async () => {
    const file = await upload();
    await fileRepo.delete(nativeTrip, file.id);
    const planner = {
      tripId: nativeTrip,
      trip: useTripStore.getState().trip,
      t: (key: string) =>
        ({
          'files.trash': 'Trash',
          'files.restore': 'Restore',
          'files.emptyTrash': 'Empty Trash',
          'common.delete': 'Delete',
          'common.close': 'Close',
        })[key] ?? key,
      can: () => true,
      toast: { success: vi.fn(), error: vi.fn() },
      tripActions: { loadFiles: (id: number) => useTripStore.getState().loadFiles(id) },
    };
    render(
      <MFileTrashSheet
        planner={planner as unknown as Parameters<typeof MFileTrashSheet>[0]['planner']}
        open
        onClose={() => {}}
      />
    );
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Restore' }).length).toBeGreaterThan(0));
    const row = present(screen.getByText(file.original_name).parentElement?.parentElement);
    fireEvent.click(within(row).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(useTripStore.getState().files.some((f) => f.id === file.id)).toBe(true), {
      timeout: 5000,
    });
  });

  it('confirmation retains the original selection and refuses a changed view before sending', async () => {
    const file = await upload(),
      port = present(currentPlannerFileLifecyclePort());
    const prepared = await port.prepareChange(nativeTrip, [file.id], 'trash');
    await fileRepo.update(nativeTrip, file.id, { description: 'Later explicit edit' });
    await expect(prepared()).rejects.toBeDefined();
    expect(selections).toBe(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(useTripStore.getState().files.some((f) => f.id === file.id)).toBe(true);
  });
  it('offline selected originals survive close/open and generic replay', async () => {
    const file = await upload();
    setForcedOffline(true);
    await expect(fileRepo.delete(nativeTrip, file.id)).rejects.toBeDefined();
    const original = await pending();
    await mutationQueue.flush();
    expect(await pending()).toEqual(original);
    expect(selections).toBe(0);
    setForcedOffline(false);
    await cold();
    await (await recovery()).retry();
    expect(selections).toBe(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('a fresh AAL2 session cancels the old unreceived selection without sending it', async () => {
    const file = await upload();
    setForcedOffline(true);
    await expect(fileRepo.delete(nativeTrip, file.id)).rejects.toBeDefined();
    await pending();
    setForcedOffline(false);
    sdk = await freshSignIn();
    await cold();
    await (await recovery()).retry();
    expect(selections).toBe(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
});
