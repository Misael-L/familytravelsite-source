import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fixture from '../../../../family-backend/tests/tripLifecycleExportSqlFixture.json';
import { _resetNetworkMode } from '../../sync/networkMode';
import { downloadFamilyTripLifecycleExport, requestFamilyTripLifecycleExport } from './familyRemovalExport';
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  rpc: vi.fn(),
  invoke: vi.fn(),
  auth: vi.fn(),
  client: null as { rpc: ReturnType<typeof vi.fn>; functions: { invoke: ReturnType<typeof vi.fn> } } | null,
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
const raw: typeof fixture.owner = process.env.FAMILY_TRIP_LIFECYCLE_EXPORT_DOCUMENT
    ? JSON.parse(readFileSync(process.env.FAMILY_TRIP_LIFECYCLE_EXPORT_DOCUMENT, 'utf8'))
    : fixture.owner,
  id = 'fe304000-0000-4000-8000-000000000001',
  current = () => true;
let job: FamilyExportJob, bytes: Uint8Array, authorization: Record<string, unknown>;
const fetched = vi.fn(),
  created = vi.fn(),
  revoked = vi.fn(),
  clicked = vi.fn();
beforeEach(async () => {
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION: 'local-preserve-v18',
  }))
    vi.stubEnv(k, v);
  _resetNetworkMode();
  s.source = 'http://127.0.0.1:58071';
  s.native = false;
  s.auth
    .mockReset()
    .mockResolvedValue({ user_id: raw.requester_user_id, session_id: 'fe304000-0000-4000-8000-000000000002' });
  bytes = new TextEncoder().encode(JSON.stringify(raw));
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
  job = {
    id,
    status: 'completed',
    schemaVersion: 18,
    requestedByPersonId: raw.requester_person_id,
    byteSize: bytes.length,
    sha256: hash,
    rowCounts: raw.row_counts,
    errorCode: null,
    attemptCount: 1,
    expiresAt: '2099-01-01T00:00:00Z',
    createdAt: '2026-12-01T00:00:00Z',
    completedAt: '2026-12-01T00:01:00Z',
  };
  const filename = `family-export-${raw.family_id}-${id}.json`;
  authorization = {
    job_id: id,
    family_id: raw.family_id,
    schema_version: 18,
    byte_size: bytes.length,
    sha256: hash,
    filename,
    expires_at: job.expiresAt,
  };
  s.rpc.mockReset().mockImplementation(async (name: string) => ({
    data:
      name === 'authorize_family_export_download'
        ? authorization
        : {
            id,
            family_id: raw.family_id,
            schema_version: 18,
            status: 'queued',
            can_manage: true,
            created_at: job.createdAt,
            expires_at: job.expiresAt,
          },
    error: null,
  }));
  s.invoke.mockReset().mockResolvedValue({
    data: {
      signed_url: `${s.source}/storage/v1/object/sign/family-exports/${raw.family_id}/${id}/attempt-1.json?token=synthetic`,
      filename,
      expires_in: 120,
      sha256: hash,
      byte_size: bytes.length,
    },
    error: null,
  });
  s.client = { rpc: s.rpc, functions: { invoke: s.invoke } };
  fetched
    .mockReset()
    .mockImplementation(
      async () => new Response(new Uint8Array(bytes).buffer, { headers: { 'content-length': String(bytes.length) } })
    );
  created.mockReset().mockReturnValue('blob:qualified-booking-export');
  revoked.mockReset();
  clicked.mockReset();
  const RealURL = URL;
  vi.stubGlobal(
    'URL',
    class extends RealURL {
      static createObjectURL = created;
      static revokeObjectURL = revoked;
    }
  );
  vi.stubGlobal('fetch', fetched);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked(this.download);
  });
  vi.useFakeTimers();
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  _resetNetworkMode();
  document.querySelectorAll('a[download]').forEach((a) => a.remove());
});
it('requests the exact version18 API once', async () => {
  expect(await requestFamilyTripLifecycleExport(raw.family_id, current)).toMatchObject({ id, schemaVersion: 18 });
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('request_family_trip_lifecycle_export_v1', {
    p_family_id: raw.family_id,
  });
});
it('does not downgrade an older reply or a lost acknowledgement', async () => {
  s.rpc.mockResolvedValueOnce({
    data: {
      id,
      family_id: raw.family_id,
      schema_version: 17,
      status: 'queued',
      can_manage: true,
      created_at: job.createdAt,
      expires_at: job.expiresAt,
    },
    error: null,
  });
  await expect(requestFamilyTripLifecycleExport(raw.family_id, current)).rejects.toThrow();
  expect(s.rpc).toHaveBeenCalledOnce();
  s.rpc.mockClear().mockRejectedValueOnce(Error('lost17'));
  await expect(requestFamilyTripLifecycleExport(raw.family_id, current)).rejects.toThrow('lost17');
  expect(s.rpc).toHaveBeenCalledOnce();
});
it('delivers the exact digest-checked18 document and retires its object URL', async () => {
  await downloadFamilyTripLifecycleExport(raw.family_id, job, current);
  expect(clicked).toHaveBeenCalledExactlyOnceWith(`family-export-${raw.family_id}-${id}.json`);
  expect(created).toHaveBeenCalledOnce();
  expect(await (created.mock.calls[0][0] as Blob).text()).toBe(new TextDecoder().decode(bytes));
  await vi.runOnlyPendingTimersAsync();
  expect(revoked).toHaveBeenCalledWith('blob:qualified-booking-export');
});
it.each(['native', 'ended'] as const)('refuses a new request while %s without issuing an API call', async (kind) => {
  s.native = kind === 'native';
  await expect(async () => requestFamilyTripLifecycleExport(raw.family_id, () => kind !== 'ended')).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it('refuses stale18 download authorization before delivering a file', async () => {
  authorization = { ...authorization, schema_version: 17 };
  await expect(downloadFamilyTripLifecycleExport(raw.family_id, job, current)).rejects.toThrow();
  expect(clicked).not.toHaveBeenCalled();
});

it('keeps export18 requests disabled without explicit qualification', async () => {
  vi.stubEnv('VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION', '');
  await expect(async () => requestFamilyTripLifecycleExport(raw.family_id, current)).rejects.toThrow();
  expect(s.rpc).not.toHaveBeenCalled();
});
it.each(['truncated', 'digest', 'oversize'] as const)('does not deliver %s history', async (kind) => {
  if (kind === 'truncated') bytes = bytes.slice(0, -1);
  else if (kind === 'digest')
    bytes = new TextEncoder().encode(new TextDecoder().decode(bytes).replace('preserve_only', 'replay_allowed'));
  else job.byteSize = 8388609;
  await expect(downloadFamilyTripLifecycleExport(raw.family_id, job, current)).rejects.toThrow();
  expect(clicked).not.toHaveBeenCalled();
});

it('does not deliver history after the selected source changes during its download', async () => {
  fetched.mockImplementationOnce(async () => {
    s.source = 'https://other.invalid';
    return new Response(new Uint8Array(bytes).buffer);
  });
  await expect(downloadFamilyTripLifecycleExport(raw.family_id, job, current)).rejects.toThrow();
  expect(clicked).not.toHaveBeenCalled();
});
