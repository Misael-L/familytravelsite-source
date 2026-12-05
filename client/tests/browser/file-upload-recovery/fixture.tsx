import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import api from '../../../src/api/client';
import FileManager from '../../../src/components/Files/FileManager';
import { ToastContainer } from '../../../src/components/shared/Toast';
import { offlineDb, reopenAnonymous, reopenForUser } from '../../../src/db/offlineDb';
import { installSourcePolicy, sourceOwnerName, type SourceDatabaseOwner } from '../../../src/db/sourceDatabase';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { FamilyFrontendRepository } from '../../../src/integrations/family/repository';
import { RetainedTripFileUploadPort } from '../../../src/integrations/family/tripFileUploadPort';
import { useFamilyUiPermissions } from '../../../src/integrations/family/uiPermissions';
import '../../../src/mobile/mobile.css';
import { installPlannerFileUploadPort } from '../../../src/repo/plannerFileUploadPort';
import { installPlannerReadPort } from '../../../src/repo/plannerReadPort';
import { useAuthStore } from '../../../src/store/authStore';
import { usePluginStore } from '../../../src/store/pluginStore';
import { useTripStore } from '../../../src/store/tripStore';
import { setAuthed } from '../../../src/sync/authGate';
const source = 'http://127.0.0.1:55331',
  trip = '11111111-1111-4111-8111-111111111111';
const owner: SourceDatabaseOwner = {
  format: 'family.native-owner.v1',
  source,
  native_user: 161604,
  user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  family_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  person_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
};
const active = true;
const count = (name: string) => Number(localStorage.getItem('files-' + name) ?? 0);
const inc = (name: string) => localStorage.setItem('files-' + name, String(count(name) + 1));
type Remote = { id: string; sha256: string; bytes: number; registered: boolean };
const ledger = (): Record<string, Remote> => JSON.parse(localStorage.getItem('files-ledger') ?? '{}');
const save = (v: Record<string, Remote>) => localStorage.setItem('files-ledger', JSON.stringify(v));
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const fetchOriginal = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  if (url.origin !== source) return fetchOriginal(input, init);
  const rows = ledger(),
    mode = localStorage.getItem('files-mode');
  if (url.pathname.startsWith('/storage/v1/object/trip-files/')) {
    if (init?.method !== 'POST' || new Headers(init.headers).get('x-upsert') !== 'false')
      throw new Error('Unexpected destructive Storage request');
    const path = decodeURIComponent(url.pathname.replace('/storage/v1/object/trip-files/', ''));
    if (rows[path]) return response({ statusCode: '409', error: 'Duplicate', message: 'Already exists' }, 409);
    if (!(init.body instanceof FormData)) throw new Error('Expected SDK multipart upload');
    const blob = Array.from(init.body.values()).find((v): v is File => v instanceof Blob);
    if (!blob) throw new Error('SDK upload did not contain the original Blob');
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
    rows[path] = { id: crypto.randomUUID(), sha256, bytes: blob.size, registered: false };
    save(rows);
    inc('uploads');
    if (mode === 'lost-upload' && count('lost-upload') === 0) {
      inc('lost-upload');
      throw new TypeError('Synthetic lost Storage reply');
    }
    return response({ Key: path });
  }
  if (url.pathname === '/functions/v1/finalize-private-upload') {
    const body = JSON.parse(String(init?.body)),
      row = rows[body.path];
    if (body.kind !== 'trip_file' || body.trip_id !== trip) throw new Error('Unexpected finalizer scope');
    inc('finalizers');
    if (!row) return response({ error: 'object_missing' }, 404);
    if (!row.registered) {
      row.registered = true;
      save(rows);
      inc('registrations');
    }
    if (mode === 'lost-registration' && count('lost-registration') === 0) {
      inc('lost-registration');
      throw new TypeError('Synthetic lost finalizer reply');
    }
    return response({ ok: true, result: { ok: true, id: row.id } });
  }
  throw new Error('Unexpected synthetic Supabase endpoint');
};
const repo = new FamilyFrontendRepository(async () => ({
  userId: owner.user_id,
  familyId: owner.family_id,
  personId: owner.person_id,
  user: {
    username: 'Local fixture',
    email: 'fixture@example.invalid',
    avatar_url: null,
    created_at: '2026-12-04T00:00:00Z',
  },
}));
repo.mode = async () => 'direct'; // Controlled fixture policy only; no hosted authorization claim.
const ids = (await repo.views()).ids,
  native = ids.register('trip', trip);
const publish = async () => {
  if (localStorage.getItem('files-mode') === 'lost-refresh' && !count('lost-refresh')) {
    inc('lost-refresh');
    throw new Error('Synthetic complete read failure');
  }
  const rows = ledger();
  useTripStore.setState({
    files: Object.entries(rows)
      .filter(([, row]) => row.registered)
      .map(([path, row]) => ({
        id: ids.register('file', row.id),
        trip_id: native,
        filename: path,
        original_name: 'ticket.pdf',
        mime_type: 'application/pdf',
        file_size: row.bytes,
        starred: 0,
        deleted_at: null,
        description: null,
        place_id: null,
        reservation_id: null,
        uploaded_by: null,
        uploaded_by_name: null,
        created_at: '2026-12-04T00:00:00Z',
        url: '',
      })),
  });
};
const port = new RetainedTripFileUploadPort(repo, {
  source: () => source,
  disposed: () => !active,
  allowed: () => active,
  refresh: publish,
});
api.defaults.adapter = async (config) => ({
  data: config.url === '/plugins' || config.url?.includes('/docsync/') ? [] : {},
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});
usePluginStore.setState({ plugins: [], loaded: true });
await reopenAnonymous();
installSourcePolicy({
  select: async () => ({
    name: await sourceOwnerName(owner),
    owner,
    current: () => active,
    writable: () => active,
    initialize: () => active,
  }),
  read: async () => ({
    name: await sourceOwnerName(owner),
    owner,
    current: () => active,
    writable: () => active,
    initialize: () => active,
  }),
});
setAuthed(true);
await reopenForUser(owner.native_user);
useTripStore.setState({ trip: { id: native, title: 'Local upload qualification' } as never, files: [] });
useAuthStore.setState({
  user: { id: owner.native_user, role: 'admin', username: 'Fixture' } as never,
  maxUploadMb: 50,
  isAuthenticated: true,
});
installPlannerReadPort({ places: async () => ({ places: [] }), days: async () => ({ days: [] }) });
installPlannerFileUploadPort(port);
useFamilyUiPermissions.setState({
  controller: {
    isCurrent: () => active,
    supportsAction: (action) => action === 'file_upload',
    gov: {
      layer: 'published',
      actionOutcomes: { 'trip.files.upload': 'direct' },
      canMutate: true,
    } as never,
  },
});
export function App() {
  const files = useTripStore((s) => s.files);
  return (
    <TranslationProvider>
      <MemoryRouter>
        <main>
          <h1>Files</h1>
          <FileManager
            tripId={native}
            files={files}
            places={[]}
            onUpload={(body) => useTripStore.getState().addFile(native, body)}
            onDelete={async () => {
              throw new Error('Deletion is not admitted');
            }}
          />
        </main>
        <ToastContainer />
      </MemoryRouter>
    </TranslationProvider>
  );
}
const host = document.getElementById('root');
if (!host) throw new Error('Fixture root missing');
createRoot(host).render(<App />);
const model = async () => ({
  rows: (await offlineDb.familyFileUploads.toArray()).map((row) => ({
    id: row.id,
    state: row.state,
    key: row.originalKey,
    path: row.original.storagePath,
    sha256: row.original.sha256,
    bytes: row.original.sizeBytes,
  })),
  uploads: count('uploads'),
  registrations: count('registrations'),
  remote: ledger(),
  visible: useTripStore.getState().files.length,
});
declare global {
  interface Window {
    fileUploadBrowser: { ready: boolean; model: typeof model; mode: (mode: string) => void };
  }
}
window.fileUploadBrowser = { ready: true, model, mode: (mode) => localStorage.setItem('files-mode', mode) };
