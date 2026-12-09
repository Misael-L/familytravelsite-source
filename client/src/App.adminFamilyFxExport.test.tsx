import { readFamilyExportDocument } from '@family/backend/supabase/familyExport';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../family-backend/tests/fxExportSqlFixture.json';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../tests/helpers/render';
import FamilyAdminPage from './integrations/family/FamilyAdminPage';
import { ToastContainer as FamilyToasts } from './integrations/family/legacy/components/shared/Toast';
import { familyAuthStore } from './integrations/family/repository';
const fixture = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), client: {} as any }));
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: (await import('react-router')).useNavigate,
}));
vi.mock('./integrations/family/legacy/data/supabase/familyAdmin', async (original) => ({
  ...(await original<typeof import('./integrations/family/legacy/data/supabase/familyAdmin')>()),
  listFamilyAdminMembers: async () => [],
  listPendingAccessRequests: async () => [],
  loadFamilyAdminStats: async () => ({ totalUsers: 0, totalTrips: 0, totalPlaces: 0, totalFiles: 0 }),
}));
vi.mock('@family/backend/supabase/client', async (original) => ({
  ...(await original<object>()),
  getSupabaseBrowserClient: () => fixture.client,
}));
vi.mock('@family/backend/supabase/env', async (original) => ({
  ...(await original<object>()),
  getSupabaseUrl: () => 'http://127.0.0.1:58071',
}));
vi.mock('./integrations/family/legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<object>()),
  stayAuthIdentity: async () => ({
    user_id: wire.records.author_snapshot.requester_user_id,
    session_id: '22222222-2222-4222-8222-222222222222',
  }),
}));
vi.mock('./native/platform', () => ({ isNativeApp: () => false }));
const initial = familyAuthStore.getState(),
  familyId = wire.records.author_snapshot.family_id,
  jobId = '33333333-3333-4333-8333-333333333333';
const text = JSON.stringify(wire.records.author_snapshot),
  download = vi.fn(),
  objectUrl = vi.fn();
let blob: Blob, hash: string, jobs: any[], manage: boolean, lose: boolean, oldVersion: boolean;
const ready = () => ({
  id: jobId,
  status: 'completed',
  schema_version: 5,
  byte_size: blob.size,
  sha256: hash,
  created_at: '2026-12-05T00:00:00Z',
  expires_at: '2026-12-06T00:00:00Z',
});
const queued = () => ({
  id: jobId,
  family_id: familyId,
  status: 'queued',
  schema_version: oldVersion ? 4 : 5,
  can_manage: true,
  created_at: '2026-12-05T00:00:00Z',
  expires_at: '2026-12-06T00:00:00Z',
});
async function open() {
  render(
    <>
      <FamilyAdminPage />
      <FamilyToasts />
    </>
  );
  fireEvent.click(await screen.findByText('Export', { selector: 'nav button span' }));
  await screen.findByRole('heading', { name: 'Family data export' });
}
beforeEach(async () => {
  for (const [key, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(key, v);
  familyAuthStore.setState({
    isAuthenticated: true,
    isLoading: false,
    authCheckFailed: false,
    authGate: 'ok',
    isSuperAdmin: false,
    familyId,
    membershipRole: 'patriarch',
    authUserId: wire.records.author_snapshot.requester_user_id,
    personId: wire.records.author_snapshot.requester_person_id,
  });
  blob = new Blob([text], { type: 'application/json' });
  hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
  jobs = [];
  manage = true;
  lose = false;
  oldVersion = false;
  fixture.client = { rpc: fixture.rpc, functions: { invoke: fixture.invoke } };
  fixture.rpc.mockReset().mockImplementation(async (name, input) => {
    if (name === 'list_family_permission_policies')
      return { data: { family_id: familyId, can_manage: manage, policies: [] }, error: null };
    if (name === 'list_family_export_jobs')
      return { data: { family_id: input.p_family_id, can_manage: manage, jobs }, error: null };
    if (name === 'request_family_fx_export_v1') {
      jobs = [queued()];
      if (lose) throw Error('Lost export reply');
      return { data: queued(), error: null };
    }
    throw Error('Unexpected FX export UI RPC ' + name);
  });
  fixture.invoke.mockReset().mockResolvedValue({
    data: {
      signed_url: 'https://fixture-storage.example.test/export.json',
      filename: 'original-fx.json',
      sha256: hash,
      byte_size: blob.size,
    },
    error: null,
  });
  download.mockReset();
  objectUrl.mockReset().mockReturnValue('blob:fx-export');
  const OriginalURL = URL;
  vi.stubGlobal(
    'URL',
    class extends OriginalURL {
      static createObjectURL = objectUrl;
      static revokeObjectURL = vi.fn();
    }
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    download(this.download);
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => blob }));
});
afterEach(async () => {
  cleanup();
  await new Promise((r) => setTimeout(r, 120));
  document.querySelectorAll('a[download]').forEach((a) => a.remove());
  familyAuthStore.setState(initial, true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('the actual export tab requests format5 once and disables another request while it is prepared', async () => {
  await open();
  expect(
    screen.getByText('Includes saved conversion rates, their provenance, and your financial history.')
  ).toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'Request export' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('Queued');
  expect(button).toBeDisabled();
  expect(fixture.rpc.mock.calls.filter(([n]) => n === 'request_family_fx_export_v1')).toEqual([
    ['request_family_fx_export_v1', { p_family_id: familyId }],
  ]);
  expect(fixture.rpc.mock.calls.some(([n]) => n === 'request_family_export')).toBe(false);
});
it('a lost response refreshes the existing queued job without creating another export', async () => {
  lose = true;
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Request export' }));
  await screen.findByText('Queued');
  expect(screen.getByRole('button', { name: 'Request export' })).toBeDisabled();
  expect(fixture.rpc.mock.calls.filter(([n]) => n === 'request_family_fx_export_v1')).toHaveLength(1);
  expect(screen.queryByText('Export requested')).not.toBeInTheDocument();
});
it('an older request receipt never triggers a predecessor export request', async () => {
  oldVersion = true;
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Request export' }));
  await screen.findByText(/The FX export is unavailable or changed/);
  expect(fixture.rpc.mock.calls.some(([n]) => n === 'request_family_export')).toBe(false);
});
it('a read-only Family cannot request or download managed exports', async () => {
  manage = false;
  jobs = [ready()];
  await open();
  expect(screen.queryByRole('button', { name: 'Request export' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
  expect(fixture.invoke).not.toHaveBeenCalled();
});
it('the actual tab downloads a complete SQL-derived format5 document unchanged after request qualification closes', async () => {
  jobs = [ready()];
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(download).toHaveBeenCalledExactlyOnceWith('original-fx.json'));
  const delivered = objectUrl.mock.calls[0][0] as Blob;
  expect(await delivered.text()).toBe(text);
  expect(readFamilyExportDocument(await delivered.text())).toMatchObject({ schemaVersion: 5, exactFinancial: true });
  expect(fixture.rpc.mock.calls.some(([n]) => n.startsWith('request_'))).toBe(false);
});
it('corrupted format5 bytes are refused before any browser delivery', async () => {
  jobs = [ready()];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(blob.size)]) }));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await screen.findByText(/The FX export is unavailable or changed/);
  expect(download).not.toHaveBeenCalled();
  expect(objectUrl).not.toHaveBeenCalled();
});
it('permission loss while reading format5 bytes prevents delivery', async () => {
  jobs = [ready()];
  let finish!: (b: Blob) => void;
  const body = vi.fn(() => new Promise<Blob>((r) => (finish = r)));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: body }));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(body).toHaveBeenCalledOnce());
  manage = false;
  act(() => familyAuthStore.setState({ membershipRole: 'parent' }));
  await act(async () => finish(blob));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument());
  expect(download).not.toHaveBeenCalled();
});
it('existing active jobs disable new requests immediately after opening', async () => {
  jobs = [queued()];
  await open();
  expect(screen.getByRole('button', { name: 'Request export' })).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('An export is being prepared.');
  expect(fixture.rpc.mock.calls.some(([n]) => n.startsWith('request_'))).toBe(false);
});
