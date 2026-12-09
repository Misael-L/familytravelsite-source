import { parseExactExpenseDesired, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseBundleSqlFixture.json';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { deleteCurrentUserDb, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { ExpenseUploadRegistrationSession } from './expenseUploadRegistrationSession';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';

const sdk = vi.hoisted(() => ({ source: 'http://127.0.0.1:58071', client: {} as never }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
type Hop = 'missing' | 'upload' | 'finalize';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  scope: ReturnType<typeof parseExpenseScope>,
  live: boolean,
  selected: string;
let cut: ((hop: Hop, path: string) => Promise<void>) | undefined;
let logs: Array<{ hop: Hop; path: string; upsert?: boolean }>;
let objects: Map<string, Blob>, registrations: Map<string, string>;
const preflight = vi.fn();
function environment() {
  const opening = structuredClone(scope);
  const check = () => {
    if (!live || selected !== importTrip) throw Error('Ended workspace');
  };
  return {
    source: importOwner.source,
    scope: opening,
    check,
    fence: async () => {
      check();
      if (!same(scope, opening)) throw Error('Sign-in changed');
    },
    preflight,
  };
}
const session = () => new ExpenseUploadRegistrationSession(fixture.repo, environment());
async function selection() {
  const store = await openExpenseUploadSelectionStore(fixture.repo, environment());
  const saved = await store.retain({
    selection_id: crypto.randomUUID(),
    query: {
      trip_id: importTrip,
      expense_id: crypto.randomUUID(),
      currency_code: 'USD',
      reservation_id: null,
      publication: 'direct',
    },
    desired: parseExactExpenseDesired(wire.fixtures.bundle_direct_original.desired, 2),
    files: [
      new File(['%PDF-one'], 'one.pdf', { type: 'application/pdf' }),
      new File(['%PDF-two'], 'two.pdf', { type: 'application/pdf' }),
    ],
  });
  preflight.mockClear();
  return { store, saved, id: saved.row.id };
}
beforeEach(async () => {
  fixture = await familyImportFixture();
  installTestLocks();
  _resetNetworkMode();
  sdk.source = importOwner.source;
  live = true;
  selected = importTrip;
  cut = undefined;
  logs = [];
  objects = new Map();
  registrations = new Map();
  scope = parseExpenseScope({
    ...wire.fixtures.bundle_context.scope,
    user_id: importOwner.user_id,
    person_id: importOwner.person_id,
    family_id: importOwner.family_id,
    trip_id: importTrip,
  });
  preflight.mockReset().mockImplementation(async (q) => ({
    format: 'family.expense-bundle-upload-preflight.v1',
    scope,
    expense_id: q.expense_id,
    publication: q.publication,
    targets: { currency_code: q.currency_code, reservation_id: q.reservation_id },
    observation: wire.fixtures.bundle_context.observation,
    authority: { costs: true, files_metadata: true, upload: true },
    admission: { uploads: true, commands: true, native_controls: true },
  }));
  sdk.client = {
    functions: {
      invoke: async (name: string, { body }: { body: { path: string; trip_id: string; kind: string } }) => {
        expect(name).toBe('finalize-private-upload');
        expect(body.trip_id).toBe(importTrip);
        expect(body.kind).toBe('trip_file');
        const path = body.path;
        if (!objects.has(path)) {
          logs.push({ hop: 'missing', path });
          await cut?.('missing', path);
          return { data: { error: 'object_missing' }, error: { context: { status: 404 } } };
        }
        const id = registrations.get(path) ?? crypto.randomUUID();
        registrations.set(path, id);
        logs.push({ hop: 'finalize', path });
        await cut?.('finalize', path);
        return { data: { result: { ok: true, id } }, error: null };
      },
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, blob: Blob, options: { upsert: boolean; contentType: string }) => {
          expect(bucket).toBe('trip-files');
          expect(options.upsert).toBe(false);
          expect(options.contentType).toBe(blob.type);
          logs.push({ hop: 'upload', path, upsert: options.upsert });
          if (objects.has(path)) return { error: Error('conflict') };
          objects.set(path, blob);
          await cut?.('upload', path);
          return { data: { path }, error: null };
        },
      }),
    },
  } as never;
});
afterEach(async () => {
  await fixture.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
});
it('registers exactly the retained bytes and records each result before continuing, without publishing or saving money', async () => {
  const { saved, store, id } = await selection();
  const result = await session().register(id);
  expect(result.status).toBe('registered');
  expect(result.current_files_required).toBe(true);
  expect(result.selection.row).toEqual(saved.row);
  expect(result.selection.files.every((r) => r.state === 'registered')).toBe(true);
  expect(logs.map((r) => r.hop)).toEqual(['missing', 'upload', 'finalize', 'missing', 'upload', 'finalize']);
  expect(await Promise.all([...objects.values()].map((b) => b.text()))).toEqual(['%PDF-one', '%PDF-two']);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await store.read(id)).row.original).toEqual(saved.row.original);
});
it('an explicit second registration inspects durable progress without uploading or registering completed files again', async () => {
  const { id } = await selection(),
    c = session();
  await c.register(id);
  logs = [];
  const result = await c.register(id);
  expect(result.selection.files.every((r) => r.state === 'registered')).toBe(true);
  expect(logs).toEqual([]);
});
it.each(['uploads', 'commands', 'native_controls', 'costs', 'files_metadata', 'upload'] as const)(
  'refuses missing %s admission/authority before any registration request',
  async (key) => {
    const { saved, store, id } = await selection(),
      base = preflight.getMockImplementation();
    if (!base) throw Error('Missing fixture');
    preflight.mockImplementation(async (q) => {
      const p = await base(q);
      Object.assign(key in p.authority ? p.authority : p.admission, { [key]: false });
      return p;
    });
    await expect(session().register(id)).rejects.toThrow();
    expect(logs).toEqual([]);
    expect(await store.read(id)).toEqual(saved);
  }
);
it.each(['upload', 'finalize'] as const)(
  'a lost %s reply keeps the original and recovers from the finalizer before any resend',
  async (hop) => {
    const { saved, store, id } = await selection();
    let once = true;
    cut = async (stage) => {
      if (stage === hop && once) {
        once = false;
        throw Error('Lost reply');
      }
    };
    await expect(session().register(id)).rejects.toThrow('Lost reply');
    expect((await store.read(id)).files[0].state).toBe('retained');
    cut = undefined;
    const result = await session().register(id);
    expect(result.selection.row).toEqual(saved.row);
    expect(logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
    expect(logs.filter((r) => r.hop === 'upload').map((r) => r.path)).toEqual(
      saved.files.map((f) => f.original.storagePath)
    );
  }
);
it('partial registration survives a cold reopen and resumes only the unresolved original', async () => {
  const { saved, id } = await selection();
  const second = saved.files[1].original.storagePath;
  cut = async (hop, path) => {
    if (hop === 'upload' && path === second) throw Error('Interrupted second file');
  };
  await expect(session().register(id)).rejects.toThrow('Interrupted');
  expect((await offlineDb.familyFileUploads.get(saved.files[0].id))?.state).toBe('registered');
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  scope = { ...scope, session_id: crypto.randomUUID() };
  cut = undefined;
  logs = [];
  const result = await session().register(id);
  expect(result.selection.row.original.scope.session_id).toBe(saved.row.original.scope.session_id);
  expect(result.selection.files.every((r) => r.state === 'registered')).toBe(true);
  expect(logs).toEqual([{ hop: 'finalize', path: second }]);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('a failed local registration receipt write recovers the same remote file without resending its bytes', async () => {
  const { saved, id } = await selection();
  vi.spyOn(offlineDb.familyFileUploads, 'put').mockRejectedValueOnce(Error('Local write failed'));
  await expect(session().register(id)).rejects.toThrow('Local write failed');
  expect((await offlineDb.familyFileUploads.get(saved.files[0].id))?.state).toBe('retained');
  const first = registrations.get(saved.files[0].original.storagePath);
  const result = await session().register(id);
  expect(result.selection.files[0].result?.fileId).toBe(first);
  expect(logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it.each(['source', 'client', 'session', 'person', 'family', 'trip', 'owner', 'database'] as const)(
  'stops before upload after %s drift during the missing-object reply',
  async (kind) => {
    const { id, saved } = await selection();
    cut = async (hop) => {
      if (hop !== 'missing') return;
      if (kind === 'source') sdk.source = 'https://other.invalid';
      if (kind === 'client') sdk.client = {} as never;
      if (kind === 'session') scope = { ...scope, session_id: crypto.randomUUID() };
      if (kind === 'person') scope = { ...scope, person_id: crypto.randomUUID() };
      if (kind === 'family') scope = { ...scope, family_id: crypto.randomUUID() };
      if (kind === 'trip') selected = crypto.randomUUID();
      if (kind === 'owner') live = false;
      if (kind === 'database') invalidateOfflineSession();
    };
    await expect(session().register(id)).rejects.toThrow();
    expect(logs).toHaveLength(1);
    expect(logs[0].hop).toBe('missing');
    expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(saved.row);
  }
);
it('a mid-upload sign-in change cannot continue to finalization', async () => {
  const { id } = await selection();
  cut = async (hop) => {
    if (hop === 'upload') scope = { ...scope, session_id: crypto.randomUUID() };
  };
  await expect(session().register(id)).rejects.toMatchObject({ code: 'expense_upload_registration' });
  expect(logs.map((r) => r.hop)).toEqual(['missing', 'upload']);
  expect((await offlineDb.familyFileUploads.toArray()).every((r) => r.state === 'retained')).toBe(true);
});
it('one session coalesces duplicate calls and rejects a competing selection action', async () => {
  const { id } = await selection(),
    c = session(),
    one = c.register(id);
  expect(c.register(id)).toBe(one);
  await expect(c.register(crypto.randomUUID())).rejects.toThrow();
  await one;
  expect(logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
});
it('competing tabs serialize registration and the later tab reads progress without replay', async () => {
  const { id } = await selection(),
    one = session(),
    two = session();
  let release!: () => void, entered!: () => void;
  const pause = new Promise<void>((r) => {
      release = r;
    }),
    started = new Promise<void>((r) => {
      entered = r;
    });
  cut = async (hop) => {
    if (hop === 'upload') {
      entered();
      await pause;
    }
  };
  const first = one.register(id);
  await started;
  const second = two.register(id);
  release();
  const results = await Promise.all([first, second]);
  expect(results[0]).toEqual(results[1]);
  expect(logs.filter((r) => r.hop === 'upload')).toHaveLength(2);
  expect(logs).toHaveLength(6);
});
it('revoked admission between files preserves the first registration and stops the next file', async () => {
  const { id, saved } = await selection(),
    base = preflight.getMockImplementation();
  if (!base) throw Error('Missing fixture');
  let revoked = false;
  cut = async (hop) => {
    if (hop === 'finalize') revoked = true;
  };
  preflight.mockImplementation(async (q) => {
    const p = await base(q);
    p.admission.uploads = !revoked;
    return p;
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(logs.map((r) => r.hop)).toEqual(['missing', 'upload', 'finalize']);
  expect((await offlineDb.familyFileUploads.get(saved.files[0].id))?.state).toBe('registered');
  expect((await offlineDb.familyFileUploads.get(saved.files[1].id))?.state).toBe('retained');
});
it('refuses malformed or changed retained bytes before a request', async () => {
  const { id, saved } = await selection(),
    f = saved.files[0];
  await offlineDb.familyFileUploads.put({
    ...f,
    original: { ...f.original, blob: new Blob(['x'.repeat(f.original.sizeBytes)], { type: f.original.mimeType }) },
  });
  await expect(session().register(id)).rejects.toThrow();
  expect(logs).toEqual([]);
});
it('stops after a retained parent changes during registration without replacing it', async () => {
  const { id, saved } = await selection();
  const altered = { ...saved.row, createdAt: saved.row.createdAt + 1 };
  cut = async () => {
    await offlineDb.familyExpenseUploads.put(altered);
  };
  await expect(session().register(id)).rejects.toThrow();
  expect(logs).toHaveLength(1);
  expect(await offlineDb.familyExpenseUploads.get(id)).toEqual(altered);
});
it('refuses a duplicate returned file identity while preserving the first registration', async () => {
  const { saved, id } = await selection(),
    duplicate = crypto.randomUUID();
  for (const f of saved.files) {
    objects.set(f.original.storagePath, f.original.blob);
    registrations.set(f.original.storagePath, duplicate);
  }
  await expect(session().register(id)).rejects.toThrow();
  expect((await offlineDb.familyFileUploads.get(saved.files[1].id))?.state).toBe('retained');
});
it('offline and read-only recovery cannot send an original', async () => {
  const { id } = await selection(),
    c = session();
  setForcedOffline(true);
  await expect(c.register(id)).rejects.toThrow();
  expect(logs).toEqual([]);
  _resetNetworkMode();
  const release = installReadOnlySession();
  try {
    await expect(c.register(id)).rejects.toThrow('read only');
  } finally {
    release();
  }
  expect(logs).toEqual([]);
});
