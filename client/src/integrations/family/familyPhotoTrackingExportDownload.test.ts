import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fixture from '../../../tests/fixtures/familyTripMetadataExport326.json';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { downloadFamilyExportArtifact } from './familyFxExport';
import {
  downloadFamilyNewTripExport,
  downloadFamilyPhotoTrackingExport,
  requestFamilyPhotoTrackingExport,
} from './familyRemovalExport';
import { NEW_TRIP_EXPORT_POLICY, NEW_TRIP_EXPORT_TABLES } from './newTripExportLayer';
import { PHOTO_TRACKING_EXPORT_POLICY, PHOTO_TRACKING_EXPORT_TABLES } from './photoTrackingExportLayer';
import { EXTERNAL_COVER_EXPORT_POLICY, EXTERNAL_COVER_EXPORT_TABLES } from './tripExternalCoverExportLayer';
import { TRIP_LINK_EXPORT_POLICY, TRIP_LINK_EXPORT_TABLES } from './tripLinkExport';
const s = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  client: null as any,
  rpc: vi.fn(),
  invoke: vi.fn(),
  auth: vi.fn(),
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => s.source }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => s.auth() }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => s.native }));
function upgrade(value: typeof fixture.documents.owner | typeof fixture.documents.peer) {
  return {
    ...structuredClone(value),
    schema_version: 24,
    financial_format: 'family.financial-export.v21',
    trip_link_restore_policy: { ...TRIP_LINK_EXPORT_POLICY },
    external_cover_restore_policy: { ...EXTERNAL_COVER_EXPORT_POLICY },
    new_trip_restore_policy: { ...NEW_TRIP_EXPORT_POLICY },
    photo_tracking_restore_policy: { ...PHOTO_TRACKING_EXPORT_POLICY },
    tables: {
      ...value.tables,
      ...Object.fromEntries(
        [
          ...TRIP_LINK_EXPORT_TABLES,
          ...EXTERNAL_COVER_EXPORT_TABLES,
          ...NEW_TRIP_EXPORT_TABLES,
          ...PHOTO_TRACKING_EXPORT_TABLES,
        ].map((k) => [k, []])
      ),
    },
    row_counts: {
      ...value.row_counts,
      ...Object.fromEntries(
        [
          ...TRIP_LINK_EXPORT_TABLES,
          ...EXTERNAL_COVER_EXPORT_TABLES,
          ...NEW_TRIP_EXPORT_TABLES,
          ...PHOTO_TRACKING_EXPORT_TABLES,
        ].map((k) => [k, 0])
      ),
    },
  };
}
const original = upgrade(fixture.documents.owner);
const id = 'fe297000-0000-4000-8000-000000000021',
  session = 'fe297000-0000-4000-8000-000000000022',
  other = 'fe297000-0000-4000-8000-000000000023';
let active = true,
  bytes: Uint8Array,
  text: string,
  job: FamilyExportJob,
  manifest: any,
  authorization: any;
const fetched = vi.fn(),
  created = vi.fn(),
  revoked = vi.fn(),
  clicked = vi.fn(),
  current = () => active;
const hash = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b).buffer))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
async function payload(value: any = original) {
  text = JSON.stringify(value, null, 2) + '\n';
  bytes = new TextEncoder().encode(text);
  const digest = await hash(bytes);
  job = {
    id,
    status: 'completed',
    schemaVersion: value.schema_version,
    requestedByPersonId: value.requester_person_id,
    byteSize: bytes.byteLength,
    sha256: digest,
    rowCounts: value.row_counts,
    errorCode: null,
    attemptCount: 1,
    expiresAt: '2099-01-01T00:00:00Z',
    createdAt: '2026-12-01T00:00:00Z',
    completedAt: '2026-12-01T00:01:00Z',
  };
  manifest = {
    signed_url: `${s.source}/storage/v1/object/sign/family-exports/${value.family_id}/${id}/attempt-1.json?token=synthetic`,
    filename: `family-export-${value.family_id}-${id}.json`,
    expires_in: 120,
    sha256: digest,
    byte_size: bytes.byteLength,
  };
  authorization = {
    job_id: id,
    family_id: value.family_id,
    schema_version: value.schema_version,
    byte_size: bytes.byteLength,
    sha256: digest,
    filename: manifest.filename,
    expires_at: job.expiresAt,
  };
}
const response = (body = bytes, headers: Record<string, string> = { 'content-length': String(body.byteLength) }) =>
  new Response(new Uint8Array(body).buffer, { status: 200, headers });
beforeEach(async () => {
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION: 'local-preserve-v24',
  }))
    vi.stubEnv(k, v);
  s.source = 'http://127.0.0.1:58071';
  s.native = false;
  active = true;
  _resetNetworkMode();
  s.auth.mockReset().mockResolvedValue({ user_id: original.requester_user_id, session_id: session });
  s.rpc.mockReset().mockImplementation(async (name: string) => ({
    data:
      name === 'authorize_family_export_download'
        ? authorization
        : {
            id,
            family_id: original.family_id,
            schema_version: 24,
            status: 'queued',
            can_manage: true,
            created_at: '2026-12-01T00:00:00Z',
            expires_at: '2099-01-01T00:00:00Z',
          },
    error: null,
  }));
  s.invoke.mockReset().mockImplementation(async () => ({ data: manifest, error: null }));
  s.client = { rpc: s.rpc, functions: { invoke: s.invoke } };
  await payload();
  fetched.mockReset().mockImplementation(async () => response());
  created.mockReset().mockReturnValue('blob:verified-removal-export');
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
it('requests format24 once, without invoking an older endpoint', async () => {
  expect(await requestFamilyPhotoTrackingExport(original.family_id, current)).toMatchObject({
    id,
    schemaVersion: 24,
    status: 'queued',
  });
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('request_family_photo_tracking_export_v1', {
    p_family_id: original.family_id,
  });
});
it.each(['flag', 'native', 'offline', 'disposed'])(
  'refuses a %s request before authentication or I/O',
  async (kind) => {
    if (kind === 'flag') vi.stubEnv('VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION', '');
    if (kind === 'native') s.native = true;
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'disposed') active = false;
    await expect(async () => requestFamilyPhotoTrackingExport(original.family_id, current)).rejects.toThrow();
    expect(s.auth).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  }
);
it('does not retry or fall back when a request reply is lost', async () => {
  s.rpc.mockRejectedValueOnce(Error('lost reply'));
  await expect(requestFamilyPhotoTrackingExport(original.family_id, current)).rejects.toThrow('lost reply');
  expect(s.rpc).toHaveBeenCalledTimes(1);
});
it('delivers original bytes only after a fresh grant, then retires its temporary URL', async () => {
  await downloadFamilyPhotoTrackingExport(original.family_id, job, current);
  expect(fetched).toHaveBeenCalledExactlyOnceWith(manifest.signed_url, {
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('authorize_family_export_download', {
    p_family_id: original.family_id,
    p_job_id: id,
  });
  expect(s.rpc.mock.invocationCallOrder[0]).toBeLessThan(created.mock.invocationCallOrder[0]);
  expect(await (created.mock.calls[0][0] as Blob).text()).toBe(text);
  expect(clicked).toHaveBeenCalledExactlyOnceWith(manifest.filename);
  await vi.runOnlyPendingTimersAsync();
  expect(revoked).toHaveBeenCalledExactlyOnceWith('blob:verified-removal-export');
  expect(document.querySelector('a[download]')).toBeNull();
});
it('keeps existing history readable when request qualification is off', async () => {
  vi.stubEnv('VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION', '');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyPhotoTrackingExport(original.family_id, job, current);
  expect(clicked).toHaveBeenCalledOnce();
});
it('accepts bounded chunked bytes without a Content-Length', async () => {
  fetched.mockImplementationOnce(async () => response(bytes, {}));
  await downloadFamilyPhotoTrackingExport(original.family_id, job, current);
  expect(clicked).toHaveBeenCalledOnce();
});
it('prevents format24 from using the older generic delivery helper', async () => {
  await expect(
    downloadFamilyExportArtifact(
      {
        signedUrl: manifest.signed_url,
        filename: manifest.filename,
        sha256: job.sha256!,
        byteSize: job.byteSize!,
        expiresIn: 120,
      },
      job,
      current
    )
  ).rejects.toThrow();
  expect(fetched).not.toHaveBeenCalled();
  expect(created).not.toHaveBeenCalled();
});
it.each(['digest', 'short', 'declared-size', 'http', 'redirect', 'network'])(
  'refuses %s corruption before delivery',
  async (kind) => {
    if (kind === 'digest') {
      const changed = bytes.slice();
      changed[0] ^= 1;
      fetched.mockResolvedValueOnce(response(changed));
    }
    if (kind === 'short') fetched.mockResolvedValueOnce(response(bytes.slice(0, -1), {}));
    if (kind === 'declared-size') fetched.mockResolvedValueOnce(response(bytes, { 'content-length': '1' }));
    if (kind === 'http') fetched.mockResolvedValueOnce(new Response('failure', { status: 503 }));
    if (kind === 'redirect') {
      const r = response();
      Object.defineProperty(r, 'redirected', { value: true });
      fetched.mockResolvedValueOnce(r);
    }
    if (kind === 'network') fetched.mockRejectedValueOnce(Error('network unavailable'));
    await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
    expect(created).not.toHaveBeenCalled();
    expect(s.rpc).not.toHaveBeenCalled();
  }
);
it('cancels an oversized stream before accumulating an unbounded artifact', async () => {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.enqueue(new Uint8Array([1]));
    },
    cancel,
  });
  fetched.mockResolvedValueOnce(new Response(body));
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(cancel).toHaveBeenCalledOnce();
  expect(created).not.toHaveBeenCalled();
});
it.each(['user', 'session', 'source', 'sdk', 'host'])('refuses %s changes while bytes are in flight', async (kind) => {
  fetched.mockImplementationOnce(async () => {
    if (kind === 'user') s.auth.mockResolvedValue({ user_id: other, session_id: session });
    if (kind === 'session') s.auth.mockResolvedValue({ user_id: original.requester_user_id, session_id: other });
    if (kind === 'source') s.source = 'https://replacement.example.test';
    if (kind === 'sdk') s.client = { ...s.client };
    if (kind === 'host') active = false;
    return response();
  });
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(created).not.toHaveBeenCalled();
});
it('refuses server revocation after receiving the complete artifact', async () => {
  s.rpc.mockResolvedValueOnce({ data: null, error: Error('current authorization revoked') });
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow(
    'current authorization revoked'
  );
  expect(fetched).toHaveBeenCalledOnce();
  expect(created).not.toHaveBeenCalled();
});
it('rejects an invalid preserve-only policy even when the byte digest matches', async () => {
  const invalid = structuredClone(original);
  invalid.removal_restore_policy.replay_allowed = true;
  await payload(invalid);
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(created).not.toHaveBeenCalled();
});
it('binds a genuine peer document to its authenticated requester', async () => {
  await payload(upgrade(fixture.documents.peer));
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(created).not.toHaveBeenCalled();
  s.auth.mockResolvedValue({ user_id: fixture.documents.peer.requester_user_id, session_id: session });
  await downloadFamilyPhotoTrackingExport(original.family_id, job, current);
  expect(clicked).toHaveBeenCalledOnce();
});
it('binds the listed counts to the signed artifact inventory', async () => {
  job = { ...job, rowCounts: { ...job.rowCounts, expense_delete_business_v2: 999 } };
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(created).not.toHaveBeenCalled();
});
it('refuses a signer origin mismatch before issuing a file request', async () => {
  manifest.signed_url = manifest.signed_url.replace(s.source, 'https://other.example.test');
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(fetched).not.toHaveBeenCalled();
  expect(created).not.toHaveBeenCalled();
});

it.each(['invalid-profile', 'unqualified-source'])('refuses %s before Auth or I/O', async (kind) => {
  if (kind === 'invalid-profile') vi.stubEnv('VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION', 'unreviewed20');
  else s.source = 'https://replacement.example.test';
  await expect(async () => requestFamilyPhotoTrackingExport(original.family_id, current)).rejects.toThrow();
  expect(s.auth).not.toHaveBeenCalled();
  expect(s.rpc).not.toHaveBeenCalled();
});
it('refuses scope disposal during asynchronous metadata digest validation', async () => {
  const real = crypto.subtle.digest.bind(crypto.subtle);
  let calls = 0;
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (algorithm, data) => {
    const r = await real(algorithm, data);
    if (++calls === 2) active = false;
    return r;
  });
  await expect(downloadFamilyPhotoTrackingExport(original.family_id, job, current)).rejects.toThrow();
  expect(created).not.toHaveBeenCalled();
  expect(clicked).not.toHaveBeenCalled();
});

it('downloads a retained23 artifact through its complete reader with latest requests closed', async () => {
  const value = upgrade(fixture.documents.owner) as Record<string, any>;
  value.schema_version = 23;
  value.financial_format = 'family.financial-export.v20';
  delete value.photo_tracking_restore_policy;
  for (const k of PHOTO_TRACKING_EXPORT_TABLES) {
    delete value.tables[k];
    delete value.row_counts[k];
  }
  await payload(value);
  vi.stubEnv('VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION', '');
  await downloadFamilyNewTripExport(original.family_id, job, current);
  expect(clicked).toHaveBeenCalledOnce();
  expect(s.rpc).toHaveBeenCalledExactlyOnceWith('authorize_family_export_download', {
    p_family_id: original.family_id,
    p_job_id: job.id,
  });
});
