import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Dexie from 'dexie';
import { bypass } from 'msw';
import { Buffer, Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildUser } from '../../../tests/helpers/factories';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import {
  deleteCurrentUserDb,
  detachOfflineDatabase,
  invalidateOfflineSession,
  offlineDb,
  reopenAnonymous,
  reopenForUser,
} from '../../db/offlineDb';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../db/sourceDatabase';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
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
  control: string;
};
const filename = process.env.FAMILY_UPLOAD_LIVE_FIXTURE;
if (
  filename &&
  !/^\/private\/tmp\/family-b03a2q-upload-20261204\/service-[a-z0-9-]+\/services\/sdk-fixture-private.json$/.test(
    filename
  )
)
  throw Error('Explicit owned upload fixture required');
const f = filename ? (JSON.parse(readFileSync(filename, 'utf8')) as Fixture) : null;
if (f && (f.format !== 'family.upload-live-fixture.v1' || !/^http:\/\/127\.0\.0\.1:59[0-9]{3}$/.test(f.api)))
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
  finalizers = 0;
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
        if (upload) uploads++;
        if (final) finalizers++;
        if (failRead && url.pathname === '/rest/v1/rpc/get_family_complete_planner_view_v1')
          throw new TypeError('Deliberate lost complete read');
        const response = await fetch(bypass(request));
        if ((drop === 'upload' && upload) || (drop === 'finalizer' && final && response.status === 200)) {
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
  });
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  release = cohort.install();
  await useTripStore.getState().loadTrip(row.trip_id);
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
    new File(['%PDF-1.4\nSynthetic native upload\n%%EOF'], 'native-ticket.pdf', { type: 'application/pdf' })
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
  it('uploads real multipart bytes, stores an acknowledgement, and publishes one current native row', async () => {
    const before = useTripStore.getState().files.length;
    const file = await useTripStore.getState().addFile(nativeTrip, form());
    expect(useTripStore.getState().files).toHaveLength(before + 1);
    expect(useTripStore.getState().files.filter((x) => x.id === file.id)).toHaveLength(1);
    const rows = await offlineDb.familyFileUploads.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('confirmed');
    expect(uploads).toBe(1);
    const downloaded = await sdk.storage.from('trip-files').download(rows[0].original.storagePath);
    expect(downloaded.error).toBeNull();
    expect(await present(downloaded.data).text()).toBe(await rows[0].original.blob.text());
  });
  it.each(['upload', 'finalizer'])(
    'cold recovery of a lost %s reply reuses real bytes and registration',
    async (lost) => {
      drop = lost;
      await expect(useTripStore.getState().addFile(nativeTrip, form())).rejects.toThrow();
      const original = (await offlineDb.familyFileUploads.toArray())[0];
      expect(original.state).toBe('retained');
      release?.();
      release = undefined;
      await deleteCurrentUserDb();
      sdk = await freshSignIn();
      await install();
      await present(cohort.fileUploads).retry(configured().trip_id, original.id);
      expect(uploads).toBe(1);
      const row = await offlineDb.familyFileUploads.get(original.id);
      expect(row.state).toBe('confirmed');
      expect(row.original.storagePath).toBe(original.original.storagePath);
      expect(row.original.sha256).toBe(original.original.sha256);
    }
  );
  it('a failed real complete read leaves a durable receipt and retry only refreshes', async () => {
    failRead = true;
    await expect(useTripStore.getState().addFile(nativeTrip, form())).rejects.toThrow();
    const original = (await offlineDb.familyFileUploads.toArray())[0];
    expect(original.state).toBe('registered');
    const calls = finalizers;
    failRead = false;
    await present(cohort.fileUploads).retry(configured().trip_id, original.id);
    expect((await offlineDb.familyFileUploads.get(original.id)).state).toBe('confirmed');
    expect(uploads).toBe(1);
    expect(finalizers).toBe(calls);
  });
  it('real membership suspension denies recovery and restoration keeps the same original', async () => {
    drop = 'finalizer';
    await expect(useTripStore.getState().addFile(nativeTrip, form())).rejects.toThrow();
    const original = (await offlineDb.familyFileUploads.toArray())[0];
    await control('suspend_owner');
    const calls = finalizers;
    await expect(present(cohort.fileUploads).retry(configured().trip_id, original.id)).rejects.toBeDefined();
    expect((await offlineDb.familyFileUploads.get(original.id)).state).toBe('retained');
    expect(uploads).toBe(1);
    expect(finalizers).toBe(calls + 1);
    await control('restore_owner');
    await present(cohort.fileUploads).retry(configured().trip_id, original.id);
    expect((await offlineDb.familyFileUploads.get(original.id)).state).toBe('confirmed');
    expect(uploads).toBe(1);
  });
  it('a finalizer retry keeps Trash and confirms only after an explicit restore', async () => {
    drop = 'finalizer';
    await expect(useTripStore.getState().addFile(nativeTrip, form())).rejects.toThrow();
    const original = (await offlineDb.familyFileUploads.toArray())[0];
    const found = await sdk
      .from('trip_files')
      .select('id')
      .eq('trip_id', configured().trip_id)
      .eq('storage_path', original.original.storagePath)
      .single();
    expect(found.error).toBeNull();
    const fileId = present(found.data).id;
    expect(fileId).toMatch(/^[a-f0-9-]{36}$/);
    const trash = await sdk.rpc('trash_trip_file', { p_file_id: fileId });
    expect(trash.error, JSON.stringify(trash.error)).toBeNull();
    await expect(present(cohort.fileUploads).retry(configured().trip_id, original.id)).rejects.toThrow(
      'not in the current active list'
    );
    const retained = await offlineDb.familyFileUploads.get(original.id);
    expect(retained.state).toBe('registered');
    expect(retained.result.fileId).toBe(fileId);
    expect(retained.original.sha256).toBe(original.original.sha256);
    expect(uploads).toBe(1);
    const hidden = await sdk.storage.from('trip-files').download(original.original.storagePath);
    expect(hidden.error).not.toBeNull();
    const row = await sdk.from('trip_files').select('deleted_at').eq('id', fileId).single();
    expect(row.error).toBeNull();
    expect(present(row.data).deleted_at).not.toBeNull();
    const restore = await sdk.rpc('restore_trip_file', { p_file_id: fileId });
    expect(restore.error, JSON.stringify(restore.error)).toBeNull();
    const calls = finalizers;
    await useTripStore.getState().loadTrip(configured().trip_id);
    await present(cohort.fileUploads).retry(configured().trip_id, original.id);
    expect((await offlineDb.familyFileUploads.get(original.id)).state).toBe('confirmed');
    expect(finalizers).toBe(calls);
    expect(uploads).toBe(1);
  });
  it('a retired server session cannot finalize while a new real AAL2 sign-in can recover', async () => {
    drop = 'upload';
    await expect(useTripStore.getState().addFile(nativeTrip, form())).rejects.toThrow();
    const original = (await offlineDb.familyFileUploads.toArray())[0];
    const token = present((await sdk.auth.getSession()).data.session).access_token;
    const r = await fetch(
      bypass(
        new Request(configured().api + '/auth/v1/logout?scope=local', {
          method: 'POST',
          headers: { apikey: configured().anon_key, Authorization: 'Bearer ' + token },
        })
      )
    );
    expect(r.status).toBe(204);
    await expect(present(cohort.fileUploads).retry(configured().trip_id, original.id)).rejects.toBeDefined();
    expect(uploads).toBe(1);
    release?.();
    release = undefined;
    invalidateOfflineSession();
    sdk = await freshSignIn();
    await install();
    await present(cohort.fileUploads).retry(configured().trip_id, original.id);
    expect((await offlineDb.familyFileUploads.get(original.id)).state).toBe('confirmed');
    expect(uploads).toBe(1);
  });
});
