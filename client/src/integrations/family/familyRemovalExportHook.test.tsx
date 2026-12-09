type TestJob = {
  id: string;
  status: string;
  schemaVersion: number;
  requestedByPersonId: string;
  byteSize: number;
  sha256: string;
  rowCounts: Record<string, number>;
  attemptCount: number;
};
type TestSnapshot = { familyId: string; canManage: boolean; jobs: TestJob[] };
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFamilyExport } from './legacy/pages/admin/useFamilyExport';
import { useAuthStore } from './legacy/store/authStore';
const s = vi.hoisted(() => ({
  enabled: true,
  fxEnabled: true,
  copyEnabled: false,
  bookingExportEnabled: false,
  bookingExportRequest: vi.fn(),
  bookingExportDownload: vi.fn(),
  cancelExportEnabled: false,
  cancelExportRequest: vi.fn(),
  cancelExportDownload: vi.fn(),
  copyRequest: vi.fn(),
  copyDownload: vi.fn(),
  snapshot: null as TestSnapshot | null,
  list: vi.fn(),
  request: vi.fn(),
  download: vi.fn(),
  oldRequest: vi.fn(),
  oldSign: vi.fn(),
  fxRequest: vi.fn(),
  oldDownload: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  t: (v: string) => v,
}));
vi.mock('./familyRemovalExport', () => ({
  familyBookingLifecycleExportRequestEnabled: () => s.bookingExportEnabled,
  requestFamilyBookingLifecycleExport: (...a: unknown[]) => s.bookingExportRequest(...a),
  downloadFamilyBookingLifecycleExport: (...a: unknown[]) => s.bookingExportDownload(...a),
  familyRemovalExportRequestEnabled: () => s.enabled,
  familyRemovalCopyCancellationExportRequestEnabled: () => s.cancelExportEnabled,
  requestFamilyRemovalCopyCancellationExport: (...a: unknown[]) => s.cancelExportRequest(...a),
  downloadFamilyRemovalCopyCancellationExport: (...a: unknown[]) => s.cancelExportDownload(...a),
  familyRemovalCopyExportRequestEnabled: () => s.copyEnabled,
  requestFamilyRemovalCopyExport: (...a: unknown[]) => s.copyRequest(...a),
  downloadFamilyRemovalCopyExport: (...a: unknown[]) => s.copyDownload(...a),
  requestFamilyRemovalExport: (...a: unknown[]) => s.request(...a),
  downloadFamilyRemovalExport: (...a: unknown[]) => s.download(...a),
}));
vi.mock('./familyFxExport', () => ({
  familyFxExportRequestEnabled: () => s.fxEnabled,
  requestFamilyFxExport: (...a: unknown[]) => s.fxRequest(...a),
  downloadFamilyExportArtifact: (...a: unknown[]) => s.oldDownload(...a),
}));
vi.mock('./legacy/data/supabase/familyExport', () => ({
  listFamilyExportJobs: (...a: unknown[]) => s.list(...a),
  requestFamilyExport: (...a: unknown[]) => s.oldRequest(...a),
  getFamilyExportDownload: (...a: unknown[]) => s.oldSign(...a),
  isActiveExportJob: (v: string) => ['queued', 'running'].includes(v),
}));
vi.mock('./legacy/components/shared/Toast', () => ({ useToast: () => s.toast }));
vi.mock('./legacy/i18n', () => ({ useTranslation: () => ({ t: s.t }) }));
const family = 'fe297000-0000-4000-8000-000000000021',
  user = 'fe297000-0000-4000-8000-000000000022',
  person = 'fe297000-0000-4000-8000-000000000023',
  id = 'fe297000-0000-4000-8000-000000000024';
const job = {
  id,
  status: 'completed',
  schemaVersion: 14,
  requestedByPersonId: person,
  byteSize: 10,
  sha256: 'a'.repeat(64),
  rowCounts: {},
  attemptCount: 1,
};
beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:58071');
  useAuthStore.setState({
    isAuthenticated: true,
    authGate: 'ok',
    authCheckFailed: false,
    isLoading: false,
    familyId: family,
    authUserId: user,
    personId: person,
    membershipRole: 'patriarch',
    membershipStatus: 'active',
  });
  s.enabled = true;
  s.fxEnabled = true;
  s.bookingExportEnabled = false;
  s.cancelExportEnabled = false;
  s.copyEnabled = false;
  s.snapshot = { familyId: family, canManage: true, jobs: [job] };
  for (const f of [
    s.bookingExportRequest,
    s.bookingExportDownload,
    s.cancelExportRequest,
    s.cancelExportDownload,
    s.copyRequest,
    s.copyDownload,
    s.list,
    s.request,
    s.download,
    s.oldRequest,
    s.oldSign,
    s.fxRequest,
    s.oldDownload,
    s.toast.error,
    s.toast.success,
  ])
    f.mockReset();
  s.list.mockImplementation(async () => structuredClone(s.snapshot));
  s.request.mockResolvedValue({ id });
  s.download.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  useAuthStore.setState({ isAuthenticated: false, authGate: null, familyId: null, authUserId: null, personId: null });
});
async function mount() {
  const h = renderHook(() => useFamilyExport());
  await waitFor(() => expect(h.result.current.canManage).toBe(true));
  return h;
}
it('selects the qualified format14 request and reloads its queued job', async () => {
  s.request.mockImplementation(async () => {
    s.snapshot.jobs = [{ ...job, status: 'queued' }];
  });
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.request).toHaveBeenCalledOnce();
  expect(s.fxRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(h.result.current.active).toBe(true);
});
it('reloads a committed job after a lost reply without falling back or duplicating it', async () => {
  s.request.mockImplementation(async () => {
    s.snapshot.jobs = [{ ...job, status: 'queued' }];
    throw Error('lost reply');
  });
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  await act(async () => h.result.current.requestExport());
  expect(s.request).toHaveBeenCalledOnce();
  expect(s.fxRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(h.result.current.active).toBe(true);
});
it('sends retained format14 downloads to the verified reader even with new requests disabled', async () => {
  s.enabled = false;
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.download).toHaveBeenCalledWith(family, job, expect.any(Function));
  expect(s.oldSign).not.toHaveBeenCalled();
  expect(s.oldDownload).not.toHaveBeenCalled();
});
it.each(['account', 'permission', 'artifact'])(
  'invalidates a download on %s change while it is pending',
  async (kind) => {
    let release!: () => void;
    let current!: () => boolean;
    if (kind !== 'account') s.snapshot.jobs.push({ ...job, id: person, status: 'queued' });
    s.download.mockImplementation((_family, _job, check) => {
      current = check;
      return new Promise<void>((r) => {
        release = r;
      });
    });
    const h = await mount();
    let pending: Promise<void> | undefined;
    try {
      act(() => {
        pending = h.result.current.downloadExport(id);
      });
      await waitFor(() => expect(s.download).toHaveBeenCalledOnce());
      expect(current()).toBe(true);
      if (kind === 'account') act(() => useAuthStore.setState({ authUserId: id }));
      else {
        s.snapshot = {
          ...s.snapshot,
          canManage: kind !== 'permission',
          jobs: s.snapshot.jobs.map((j: TestJob) => (j.id === id ? { ...j, sha256: 'b'.repeat(64) } : j)),
        };
        await waitFor(() => expect(current()).toBe(false), { timeout: 5500 });
      }
      expect(current()).toBe(false);
      expect(s.oldDownload).not.toHaveBeenCalled();
    } finally {
      release?.();
      if (pending !== undefined)
        await act(async () => {
          await pending;
        });
    }
  }
);

it('selects export15 before14 with explicit local qualification', async () => {
  s.copyEnabled = true;
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.copyRequest).toHaveBeenCalledOnce();
  expect(s.request).not.toHaveBeenCalled();
  expect(s.fxRequest).not.toHaveBeenCalled();
});
it('downloads completed export15 through its reader while request flags are off', async () => {
  s.enabled = false;
  s.copyEnabled = false;
  s.snapshot.jobs = [{ ...job, schemaVersion: 15 }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.copyDownload).toHaveBeenCalledOnce();
  expect(s.download).not.toHaveBeenCalled();
  expect(s.oldDownload).not.toHaveBeenCalled();
});
it('does not downgrade a lost export15 request reply', async () => {
  s.copyEnabled = true;
  s.copyRequest.mockImplementation(async () => {
    s.snapshot.jobs = [{ ...job, schemaVersion: 15, status: 'queued' }];
    throw Error('lost15');
  });
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  await act(async () => h.result.current.requestExport());
  expect(s.copyRequest).toHaveBeenCalledOnce();
  expect(s.request).not.toHaveBeenCalled();
  expect(s.fxRequest).not.toHaveBeenCalled();
});

it('requests export16 before older enabled formats', async () => {
  s.cancelExportEnabled = true;
  s.copyEnabled = true;
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.cancelExportRequest).toHaveBeenCalledOnce();
  expect(s.copyRequest).not.toHaveBeenCalled();
  expect(s.request).not.toHaveBeenCalled();
});
it('downloads a completed export16 with request admission off', async () => {
  s.cancelExportEnabled = false;
  s.snapshot.jobs = [{ ...job, schemaVersion: 16 }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.cancelExportDownload).toHaveBeenCalledOnce();
  expect(s.copyDownload).not.toHaveBeenCalled();
  expect(s.oldDownload).not.toHaveBeenCalled();
});

it('describes the financial contents when only the complete format16 request is qualified', async () => {
  s.enabled = false;
  s.copyEnabled = false;
  s.fxEnabled = false;
  s.cancelExportEnabled = true;
  const h = await mount();
  expect(h.result.current.fx).toBe(true);
});

it('selects the qualified booking lifecycle export and does not downgrade a lost response', async () => {
  s.bookingExportEnabled = true;
  s.cancelExportEnabled = true;
  s.bookingExportRequest.mockRejectedValueOnce(Error('lost booking export reply'));
  const h = renderHook(() => useFamilyExport());
  await waitFor(() => expect(h.result.current.canManage).toBe(true));
  await act(async () => h.result.current.requestExport());
  expect(s.bookingExportRequest).toHaveBeenCalledOnce();
  expect(s.cancelExportRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(s.toast.error).toHaveBeenCalledWith('lost booking export reply');
});
it('uses the format17 reader for a retained completed job even after new request admission closes', async () => {
  s.bookingExportEnabled = false;
  s.snapshot = { familyId: family, canManage: true, jobs: [{ ...job, schemaVersion: 17 }] };
  const h = renderHook(() => useFamilyExport());
  await waitFor(() => expect(h.result.current.canManage).toBe(true));
  await act(async () => h.result.current.downloadExport(id));
  expect(s.bookingExportDownload).toHaveBeenCalledOnce();
  expect(s.cancelExportDownload).not.toHaveBeenCalled();
  expect(s.oldDownload).not.toHaveBeenCalled();
});
