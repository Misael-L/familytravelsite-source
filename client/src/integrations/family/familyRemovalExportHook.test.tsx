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
  invitationSelected: false,
  invitationRequest: vi.fn(),
  invitationDownload: vi.fn(),
  trackingSelected: false,
  trackingRequest: vi.fn(),
  trackingDownload: vi.fn(),
  newTripDownload: vi.fn(),
  coverSelected: false,
  coverRequest: vi.fn(),
  coverDownload: vi.fn(),
  linkExportSelected: false,
  linkExportRequest: vi.fn(),
  linkExportDownload: vi.fn(),
  metadataExportSelected: false,
  metadataExportRequest: vi.fn(),
  metadataExportDownload: vi.fn(),
  identityExportSelected: false,
  identityExportRequest: vi.fn(),
  identityExportDownload: vi.fn(),
  tripExportEnabled: false,
  tripExportRequest: vi.fn(),
  tripExportDownload: vi.fn(),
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
  familyTripInvitationExportSelected: () => s.invitationSelected,
  requestFamilyTripInvitationExport: (...a: unknown[]) => s.invitationRequest(...a),
  downloadFamilyTripInvitationExport: (...a: unknown[]) => s.invitationDownload(...a),
  familyPhotoTrackingExportSelected: () => s.trackingSelected,
  requestFamilyPhotoTrackingExport: (...a: unknown[]) => s.trackingRequest(...a),
  downloadFamilyPhotoTrackingExport: (...a: unknown[]) => s.trackingDownload(...a),
  downloadFamilyNewTripExport: (...a: unknown[]) => s.newTripDownload(...a),
  familyTripExternalCoverExportSelected: () => s.coverSelected,
  requestFamilyTripExternalCoverExport: (...a: unknown[]) => s.coverRequest(...a),
  downloadFamilyTripExternalCoverExport: (...a: unknown[]) => s.coverDownload(...a),
  familyTripLinkExportSelected: () => s.linkExportSelected,
  requestFamilyTripLinkExport: (...a: unknown[]) => s.linkExportRequest(...a),
  downloadFamilyTripLinkExport: (...a: unknown[]) => s.linkExportDownload(...a),
  familyTripMetadataExportSelected: () => s.metadataExportSelected,
  requestFamilyTripMetadataExport: (...a: unknown[]) => s.metadataExportRequest(...a),
  downloadFamilyTripMetadataExport: (...a: unknown[]) => s.metadataExportDownload(...a),
  familyTripIdentityExportSelected: () => s.identityExportSelected,
  requestFamilyTripIdentityExport: (...a: unknown[]) => s.identityExportRequest(...a),
  downloadFamilyTripIdentityExport: (...a: unknown[]) => s.identityExportDownload(...a),
  familyTripLifecycleExportRequestEnabled: () => s.tripExportEnabled,
  requestFamilyTripLifecycleExport: (...a: unknown[]) => s.tripExportRequest(...a),
  downloadFamilyTripLifecycleExport: (...a: unknown[]) => s.tripExportDownload(...a),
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
  s.invitationSelected = false;
  s.trackingSelected = false;
  s.coverSelected = false;
  s.linkExportSelected = false;
  s.metadataExportSelected = false;
  s.identityExportSelected = false;
  s.tripExportEnabled = false;
  s.bookingExportEnabled = false;
  s.cancelExportEnabled = false;
  s.copyEnabled = false;
  s.snapshot = { familyId: family, canManage: true, jobs: [job] };
  for (const f of [
    s.invitationRequest,
    s.invitationDownload,
    s.trackingRequest,
    s.trackingDownload,
    s.newTripDownload,
    s.coverRequest,
    s.coverDownload,
    s.linkExportRequest,
    s.linkExportDownload,
    s.metadataExportRequest,
    s.metadataExportDownload,
    s.identityExportRequest,
    s.identityExportDownload,
    s.tripExportRequest,
    s.tripExportDownload,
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

it('selects qualified export18 and never downgrades an uncertain request', async () => {
  s.tripExportEnabled = true;
  s.bookingExportEnabled = true;
  s.tripExportRequest.mockRejectedValueOnce(Error('lost Trip export reply'));
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.tripExportRequest).toHaveBeenCalledOnce();
  expect(s.bookingExportRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
});
it('uses the18 reader for retained completed history with request admission closed', async () => {
  s.metadataExportSelected = false;
  s.identityExportSelected = false;
  s.tripExportEnabled = false;
  s.snapshot.jobs = [{ ...job, schemaVersion: 18 }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.tripExportDownload).toHaveBeenCalledOnce();
  expect(s.bookingExportDownload).not.toHaveBeenCalled();
  expect(s.oldDownload).not.toHaveBeenCalled();
});

it('selects19 before every predecessor and does not downgrade failed admission', async () => {
  s.identityExportSelected = true;
  s.tripExportEnabled = true;
  s.identityExportRequest.mockRejectedValue(Error('unqualified19'));
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.identityExportRequest).toHaveBeenCalledOnce();
  expect(s.tripExportRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(s.toast.error).toHaveBeenCalledWith('unqualified19');
});
it('routes retained19 jobs to their reader with new requests disabled', async () => {
  s.snapshot.jobs = [{ ...job, schemaVersion: 19 }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.identityExportDownload).toHaveBeenCalledWith(family, s.snapshot.jobs[0], expect.any(Function));
  expect(s.tripExportDownload).not.toHaveBeenCalled();
  expect(s.oldSign).not.toHaveBeenCalled();
});

it('selects20 before older profiles without falling back after a lost reply', async () => {
  s.metadataExportSelected = true;
  s.identityExportSelected = true;
  s.metadataExportRequest.mockRejectedValueOnce(Error('lost20 reply'));
  const { result } = renderHook(() => useFamilyExport());
  await waitFor(() => expect(result.current.snapshot).not.toBeNull());
  await act(async () => {
    await result.current.requestExport();
  });
  expect(s.metadataExportRequest).toHaveBeenCalledOnce();
  expect(s.identityExportRequest).not.toHaveBeenCalled();
  expect(s.request).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
});
it('routes an existing20 artifact through its complete reader when requests are off', async () => {
  s.snapshot = { familyId: family, canManage: true, jobs: [{ ...job, schemaVersion: 20 }] };
  const { result } = renderHook(() => useFamilyExport());
  await waitFor(() => expect(result.current.snapshot).not.toBeNull());
  await act(async () => {
    await result.current.downloadExport(id);
  });
  expect(s.metadataExportDownload).toHaveBeenCalledOnce();
  expect(s.identityExportDownload).not.toHaveBeenCalled();
  expect(s.oldSign).not.toHaveBeenCalled();
});

it('selects21 exclusively and refreshes a lost reply without an older request', async () => {
  s.linkExportSelected = true;
  s.metadataExportSelected = true;
  s.identityExportSelected = true;
  s.linkExportRequest.mockRejectedValueOnce(Error('lost21 reply'));
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.linkExportRequest).toHaveBeenCalledOnce();
  expect(s.metadataExportRequest).not.toHaveBeenCalled();
  expect(s.identityExportRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(s.list.mock.calls.length).toBeGreaterThan(1);
});
it('routes completed21 jobs to their own reader when new requests are closed', async () => {
  s.linkExportSelected = false;
  s.snapshot.jobs = [{ ...job, schemaVersion: 21 }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.linkExportDownload).toHaveBeenCalledWith(family, s.snapshot.jobs[0], expect.any(Function));
  expect(s.metadataExportDownload).not.toHaveBeenCalled();
  expect(s.oldSign).not.toHaveBeenCalled();
});
it('retires a21 delivery continuation when access changes', async () => {
  s.snapshot.jobs = [{ ...job, schemaVersion: 21 }];
  const h = await mount();
  let gate: () => boolean = () => false;
  s.linkExportDownload.mockImplementationOnce(async (_family, _job, current) => {
    gate = current;
    expect(gate()).toBe(true);
  });
  await act(async () => h.result.current.downloadExport(id));
  // The hook's existing source/account scope retirement also applies to the21 continuation.
  await act(async () => useAuthStore.setState({ authGate: null, isAuthenticated: false }));
  expect(gate()).toBe(false);
});

it('selects24 first and never downgrades an uncertain reply', async () => {
  s.trackingSelected = true;
  s.coverSelected = true;
  s.linkExportSelected = true;
  s.trackingRequest.mockRejectedValueOnce(Error('uncertain24'));
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.trackingRequest).toHaveBeenCalledOnce();
  expect(s.coverRequest).not.toHaveBeenCalled();
  expect(s.linkExportRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(s.list.mock.calls.length).toBeGreaterThan(1);
});
it.each([23, 24])('downloads retained%s with new requests closed', async (version) => {
  s.snapshot.jobs = [{ ...job, schemaVersion: version }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(version === 24 ? s.trackingDownload : s.newTripDownload).toHaveBeenCalledWith(
    family,
    s.snapshot.jobs[0],
    expect.any(Function)
  );
  expect(s.oldSign).not.toHaveBeenCalled();
});

it('selects25 before older formats without downgrade on a failed or uncertain request', async () => {
  s.invitationSelected = true;
  s.trackingSelected = true;
  s.invitationRequest.mockRejectedValueOnce(Error('unqualified or lost25'));
  const h = await mount();
  await act(async () => h.result.current.requestExport());
  expect(s.invitationRequest).toHaveBeenCalledOnce();
  expect(s.trackingRequest).not.toHaveBeenCalled();
  expect(s.oldRequest).not.toHaveBeenCalled();
  expect(s.toast.error).toHaveBeenCalledWith('unqualified or lost25');
});
it('uses the25 reader for retained jobs while new request admission is closed', async () => {
  s.invitationSelected = false;
  s.snapshot.jobs = [{ ...job, schemaVersion: 25 }];
  const h = await mount();
  await act(async () => h.result.current.downloadExport(id));
  expect(s.invitationDownload).toHaveBeenCalledWith(family, s.snapshot.jobs[0], expect.any(Function));
  expect(s.trackingDownload).not.toHaveBeenCalled();
  expect(s.oldDownload).not.toHaveBeenCalled();
});
it('invalidates a25 download if its retained artifact descriptor changes', async () => {
  s.snapshot.jobs = [
    { ...job, schemaVersion: 25 },
    { ...job, id: person, status: 'queued' },
  ];
  let release = () => {},
    current = () => false;
  s.invitationDownload.mockImplementation((_family, _job, check) => {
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
    await waitFor(() => expect(s.invitationDownload).toHaveBeenCalledOnce());
    expect(current()).toBe(true);
    s.snapshot = {
      ...s.snapshot,
      jobs: s.snapshot.jobs.map((j) => (j.id === id ? { ...j, sha256: 'b'.repeat(64) } : j)),
    };
    await waitFor(() => expect(current()).toBe(false), { timeout: 5500 });
  } finally {
    release();
    if (pending)
      await act(async () => {
        await pending;
      });
  }
});
