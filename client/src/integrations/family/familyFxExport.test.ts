import { readFamilyExportDocument, type FamilyExportJob } from '@family/backend/supabase/familyExport';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/fxExportSqlFixture.json';
import historyWire from '../../../../family-backend/tests/paymentCommandsSqlFixture.json';
import paymentWire from '../../../../family-backend/tests/paymentExportSqlFixture.json';
import governanceWire from '../../../../family-backend/tests/paymentGovernanceSqlFixture.json';
import settlementWire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import settlementGovernanceWire from '../../../../family-backend/tests/settlementGovernanceSqlFixture.json';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import {
  downloadFamilyExportArtifact,
  requestFamilyFxExport,
  requestFamilyPaymentExport,
  requestFamilyPaymentGovernanceExport,
  requestFamilyPaymentHistoryExport,
  requestFamilySettlementExport,
  requestFamilySettlementGovernanceExport,
} from './familyFxExport';
const config = vi.hoisted(() => ({
  source: 'http://127.0.0.1:58071',
  native: false,
  client: {} as any,
  rpc: vi.fn(),
  auth: vi.fn(),
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => config.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => config.source }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => config.native }));
vi.mock('@family/backend/supabase/stayRpc', async (imported) => ({
  ...(await imported<object>()),
  stayAuthIdentity: () => config.auth(),
}));
const family = '11111111-1111-4111-8111-111111111111',
  id = '22222222-2222-4222-8222-222222222222';
const response = () => ({
  id,
  family_id: family,
  schema_version: 5,
  status: 'queued',
  can_manage: true,
  created_at: '2026-12-05T12:00:00.000000+00:00',
  expires_at: '2026-12-06T12:00:00.000000+00:00',
});
const sha = async (b: Blob) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
const deliver = vi.fn(),
  objectUrl = vi.fn(),
  fetchFile = vi.fn();
let live = true;
const current = () => live;
async function artifact(version: 5 | 6 | 7 | 8 | 9 | 10 = 5) {
  const text =
      version === 10
        ? settlementGovernanceWire.records.export_text
        : version === 9
          ? governanceWire.records.export_text
          : version === 8
            ? settlementWire.records.export_text
            : JSON.stringify(
                version === 7
                  ? historyWire.records.export_document
                  : version === 6
                    ? paymentWire
                    : wire.records.author_snapshot
              ),
    blob = new Blob([text], { type: 'application/json' }),
    hash = await sha(blob);
  const job: FamilyExportJob = {
    id,
    status: 'completed',
    schemaVersion: version,
    requestedByPersonId: null,
    byteSize: blob.size,
    sha256: hash,
    rowCounts: {},
    errorCode: null,
    attemptCount: 1,
    expiresAt: null,
    createdAt: '2026-12-05T12:00:00Z',
    completedAt: '2026-12-05T12:01:00Z',
  };
  const download = {
    signedUrl: 'https://fixture-storage.example.test/family-export.json',
    filename: 'family-export.json',
    expiresIn: 120,
    sha256: hash,
    byteSize: blob.size,
  };
  fetchFile.mockResolvedValue({ ok: true, blob: async () => blob });
  return { blob, text, job, download };
}
beforeEach(() => {
  for (const [key, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(key, v);
  config.source = 'http://127.0.0.1:58071';
  config.native = false;
  live = true;
  _resetNetworkMode();
  config.auth.mockReset().mockResolvedValue({ user_id: id, session_id: family });
  config.rpc.mockReset().mockResolvedValue({ data: response(), error: null });
  config.client = { rpc: config.rpc };
  fetchFile.mockReset();
  deliver.mockReset();
  objectUrl.mockReset().mockReturnValue('blob:verified-export');
  const OriginalURL = URL;
  vi.stubGlobal(
    'URL',
    class extends OriginalURL {
      static createObjectURL = objectUrl;
      static revokeObjectURL = vi.fn();
    }
  );
  vi.stubGlobal('fetch', fetchFile);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    deliver(this.download);
  });
  vi.useFakeTimers();
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  document.querySelectorAll('a[download]').forEach((a) => a.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it('requests the exact managed FX version without using a predecessor endpoint', async () => {
  expect(await requestFamilyFxExport(family, current)).toMatchObject({ id, status: 'queued', schemaVersion: 5 });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('request_family_fx_export_v1', { p_family_id: family });
});
it.each(['family', 'version', 'authority', 'status', 'id', 'extra'] as const)(
  'refuses a %s mismatch in the new request receipt',
  async (kind) => {
    const r: any = response();
    if (kind === 'family') r.family_id = id;
    if (kind === 'version') r.schema_version = 4;
    if (kind === 'authority') r.can_manage = false;
    if (kind === 'status') r.status = 'completed';
    if (kind === 'id') r.id = 'invalid';
    if (kind === 'extra') r.storage_path = 'private.json';
    config.rpc.mockResolvedValue({ data: r, error: null });
    await expect(requestFamilyFxExport(family, current)).rejects.toThrow();
    expect(config.rpc).toHaveBeenCalledTimes(1);
  }
);
it.each(['qualification', 'native', 'offline', 'retired'] as const)(
  'closed %s refuses a request before authentication',
  async (kind) => {
    if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
    if (kind === 'native') config.native = true;
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'retired') live = false;
    await expect(requestFamilyFxExport(family, current)).rejects.toThrow();
    expect(config.auth).not.toHaveBeenCalled();
    expect(config.rpc).not.toHaveBeenCalled();
  }
);
it('invalid Family IDs refuse before authentication', async () => {
  await expect(requestFamilyFxExport('wrong', current)).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
});
it.each(['source', 'client', 'identity', 'qualification', 'retired'] as const)(
  'drops a reply after %s changes without any fallback request',
  async (kind) => {
    config.rpc.mockImplementation(async () => {
      if (kind === 'source') config.source = 'https://other.invalid';
      if (kind === 'client') config.client = {};
      if (kind === 'identity') config.auth.mockResolvedValue({ user_id: family, session_id: id });
      if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
      if (kind === 'retired') live = false;
      return { data: response(), error: null };
    });
    await expect(requestFamilyFxExport(family, current)).rejects.toThrow();
    expect(config.rpc).toHaveBeenCalledTimes(1);
  }
);
it('a refused or unavailable versioned route does not create an older export', async () => {
  config.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not permitted' } });
  await expect(requestFamilyFxExport(family, current)).rejects.toMatchObject({ code: '42501' });
  expect(config.rpc.mock.calls.map(([name]) => name)).toEqual(['request_family_fx_export_v1']);
});
it('downloads the exact SQL-derived FX document after size and checksum verification', async () => {
  const a = await artifact();
  expect(readFamilyExportDocument(a.text)).toMatchObject({ schemaVersion: 5, exactFinancial: true });
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(fetchFile).toHaveBeenCalledExactlyOnceWith(a.download.signedUrl, { credentials: 'omit' });
  expect(objectUrl).toHaveBeenCalledExactlyOnceWith(a.blob);
  expect(deliver).toHaveBeenCalledExactlyOnceWith(a.download.filename);
  expect(await (objectUrl.mock.calls[0][0] as Blob).text()).toBe(a.text);
  expect(config.rpc).not.toHaveBeenCalled();
});
it.each([
  'manifest checksum',
  'manifest size',
  'missing checksum',
  'missing size',
  'incomplete job',
  'corrupt bytes',
  'wrong byte count',
] as const)('refuses %s without delivering an export', async (kind) => {
  const a = await artifact();
  if (kind === 'manifest checksum') a.download.sha256 = 'f'.repeat(64);
  if (kind === 'manifest size') a.download.byteSize++;
  if (kind === 'missing checksum') a.job.sha256 = null;
  if (kind === 'missing size') a.job.byteSize = null;
  if (kind === 'incomplete job') a.job.status = 'processing';
  if (kind === 'corrupt bytes')
    fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(a.blob.size)]) });
  if (kind === 'wrong byte count') fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['wrong']) });
  await expect(downloadFamilyExportArtifact(a.download, a.job, current)).rejects.toThrow();
  expect(deliver).not.toHaveBeenCalled();
  expect(objectUrl).not.toHaveBeenCalled();
});
it('a completed format5 job stays downloadable after FX request qualification closes', async () => {
  const a = await artifact();
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(deliver).toHaveBeenCalledOnce();
  expect(config.rpc).not.toHaveBeenCalled();
});
it('a retired Family cannot fetch or deliver its export', async () => {
  const a = await artifact();
  live = false;
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(fetchFile).not.toHaveBeenCalled();
  expect(deliver).not.toHaveBeenCalled();
});
it('retirement while reading file bytes suppresses delivery', async () => {
  const a = await artifact();
  vi.spyOn(a.blob, 'arrayBuffer').mockImplementation(async () => {
    live = false;
    return new ArrayBuffer(a.blob.size);
  });
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(deliver).not.toHaveBeenCalled();
});
it('retirement during checksum verification suppresses delivery', async () => {
  const a = await artifact(),
    digest = crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
    const hash = await digest(...args);
    live = false;
    return hash;
  });
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(deliver).not.toHaveBeenCalled();
});
it('existing older jobs retain their download behavior and create no new request', async () => {
  const a = await artifact();
  a.job.schemaVersion = 4;
  a.job.sha256 = null;
  a.download.sha256 = null as never;
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(deliver).toHaveBeenCalledOnce();
  expect(config.rpc).not.toHaveBeenCalled();
});

it('requests lossless payment format6 through its own endpoint', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 6 }, error: null });
  expect(await requestFamilyPaymentExport(family, current)).toMatchObject({ schemaVersion: 6 });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('request_family_payment_export_v1', { p_family_id: family });
});
it('never accepts or requests a predecessor payment format', async () => {
  await expect(requestFamilyPaymentExport(family, current)).rejects.toThrow();
  expect(config.rpc.mock.calls.map(([name]) => name)).toEqual(['request_family_payment_export_v1']);
});
it.each(['qualification', 'native', 'offline', 'retired'] as const)(
  'payment %s gate closes before authentication',
  async (kind) => {
    if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
    if (kind === 'native') config.native = true;
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'retired') live = false;
    await expect(requestFamilyPaymentExport(family, current)).rejects.toThrow();
    expect(config.auth).not.toHaveBeenCalled();
    expect(config.rpc).not.toHaveBeenCalled();
  }
);
it('verifies original format6 bytes without restoring or requesting another export', async () => {
  const a = await artifact(6);
  expect(readFamilyExportDocument(a.text)).toMatchObject({ schemaVersion: 6, exactFinancial: true });
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(objectUrl).toHaveBeenCalledExactlyOnceWith(a.blob);
  expect(config.rpc).not.toHaveBeenCalled();
});
it.each(['bytes', 'manifest'] as const)('refuses changed format6 %s', async (kind) => {
  const a = await artifact();
  a.job.schemaVersion = 6;
  if (kind === 'bytes')
    fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(a.blob.size)]) });
  else a.download.sha256 = 'f'.repeat(64);
  await expect(downloadFamilyExportArtifact(a.download, a.job, current)).rejects.toThrow();
  expect(deliver).not.toHaveBeenCalled();
});

it('requests payment history format7 through its own endpoint', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 7 }, error: null });
  expect(await requestFamilyPaymentHistoryExport(family, current)).toMatchObject({ schemaVersion: 7 });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('request_family_payment_history_export_v1', {
    p_family_id: family,
  });
});
it('history request refuses a format6 receipt without fallback', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 6 }, error: null });
  await expect(requestFamilyPaymentHistoryExport(family, current)).rejects.toThrow();
  expect(config.rpc.mock.calls.map(([name]) => name)).toEqual(['request_family_payment_history_export_v1']);
});
it('verifies a format7 byte checksum before delivery', async () => {
  const a = await artifact(7);
  fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(a.blob.size)]) });
  await expect(downloadFamilyExportArtifact(a.download, a.job, current)).rejects.toThrow();
  expect(deliver).not.toHaveBeenCalled();
});

it('delivers actual SQL history bytes after checksum verification with request admission closed', async () => {
  const a = await artifact(7);
  expect(readFamilyExportDocument(a.text)).toMatchObject({ schemaVersion: 7, exactFinancial: true });
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(objectUrl).toHaveBeenCalledExactlyOnceWith(a.blob);
  expect(config.rpc).not.toHaveBeenCalled();
});

it('requests settlement history format8 explicitly without fallback', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 8 }, error: null });
  expect(await requestFamilySettlementExport(family, current)).toMatchObject({ schemaVersion: 8 });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('request_family_settlement_export_v1', { p_family_id: family });
});
it('settlement request refuses predecessor responses without creating an older job', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 7 }, error: null });
  await expect(requestFamilySettlementExport(family, current)).rejects.toThrow();
  expect(config.rpc.mock.calls.map(([name]) => name)).toEqual(['request_family_settlement_export_v1']);
});
it.each(['qualification', 'native', 'offline', 'retired'] as const)(
  'settlement %s gate closes before authentication',
  async (kind) => {
    if (kind === 'qualification') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
    if (kind === 'native') config.native = true;
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'retired') live = false;
    await expect(requestFamilySettlementExport(family, current)).rejects.toThrow();
    expect(config.auth).not.toHaveBeenCalled();
    expect(config.rpc).not.toHaveBeenCalled();
  }
);
it('delivers original format8 bytes with the batch policy preserved after request gate closes', async () => {
  const a = await artifact(8);
  expect(a.text).toBe(settlementWire.records.export_text);
  expect(readFamilyExportDocument(a.text)).toMatchObject({ schemaVersion: 8, exactFinancial: true });
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(objectUrl).toHaveBeenCalledExactlyOnceWith(a.blob);
  expect(await (objectUrl.mock.calls[0][0] as Blob).text()).toBe(a.text);
  expect(config.rpc).not.toHaveBeenCalled();
});
it.each(['bytes', 'manifest', 'size'] as const)('refuses changed format8 %s', async (kind) => {
  const a = await artifact(8);
  if (kind === 'bytes')
    fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(a.blob.size)]) });
  if (kind === 'manifest') a.download.sha256 = 'f'.repeat(64);
  if (kind === 'size') a.job.byteSize!++;
  await expect(downloadFamilyExportArtifact(a.download, a.job, current)).rejects.toThrow();
  expect(objectUrl).not.toHaveBeenCalled();
  expect(deliver).not.toHaveBeenCalled();
});

it('requests explicit payment governance format9 without fallback', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 9 }, error: null });
  expect(await requestFamilyPaymentGovernanceExport(family, current)).toMatchObject({ schemaVersion: 9 });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('request_family_payment_governance_export_v1', {
    p_family_id: family,
  });
});
it('governance request refuses a predecessor response without fallback', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 8 }, error: null });
  await expect(requestFamilyPaymentGovernanceExport(family, current)).rejects.toThrow();
  expect(config.rpc.mock.calls.map(([name]) => name)).toEqual(['request_family_payment_governance_export_v1']);
});
it('delivers exact managed format9 bytes after requests close', async () => {
  const a = await artifact(9);
  expect(a.text).toBe(governanceWire.records.export_text);
  expect(readFamilyExportDocument(a.text)).toMatchObject({ schemaVersion: 9, exactFinancial: true });
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(objectUrl).toHaveBeenCalledExactlyOnceWith(a.blob);
  expect(await (objectUrl.mock.calls[0][0] as Blob).text()).toBe(a.text);
  expect(config.rpc).not.toHaveBeenCalled();
});
it('refuses changed format9 bytes before delivery', async () => {
  const a = await artifact(9);
  fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(a.blob.size)]) });
  await expect(downloadFamilyExportArtifact(a.download, a.job, current)).rejects.toThrow();
  expect(objectUrl).not.toHaveBeenCalled();
  expect(deliver).not.toHaveBeenCalled();
});

it('requests explicit settlement governance format10 without fallback', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 10 }, error: null });
  expect(await requestFamilySettlementGovernanceExport(family, current)).toMatchObject({ schemaVersion: 10 });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith('request_family_settlement_governance_export_v1', {
    p_family_id: family,
  });
});
it('settlement governance request refuses predecessor receipts without fallback', async () => {
  config.rpc.mockResolvedValue({ data: { ...response(), schema_version: 9 }, error: null });
  await expect(requestFamilySettlementGovernanceExport(family, current)).rejects.toThrow();
  expect(config.rpc.mock.calls.map(([name]) => name)).toEqual(['request_family_settlement_governance_export_v1']);
});
it('delivers original format10 bytes after request admission closes', async () => {
  const a = await artifact(10);
  expect(a.text).toBe(settlementGovernanceWire.records.export_text);
  expect(readFamilyExportDocument(a.text)).toMatchObject({ schemaVersion: 10, exactFinancial: true });
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  await downloadFamilyExportArtifact(a.download, a.job, current);
  expect(objectUrl).toHaveBeenCalledExactlyOnceWith(a.blob);
  expect(await (objectUrl.mock.calls[0][0] as Blob).text()).toBe(a.text);
  expect(config.rpc).not.toHaveBeenCalled();
});
it('rejects changed format10 bytes before delivery', async () => {
  const a = await artifact(10);
  fetchFile.mockResolvedValue({ ok: true, blob: async () => new Blob(['x'.repeat(a.blob.size)]) });
  await expect(downloadFamilyExportArtifact(a.download, a.job, current)).rejects.toThrow();
  expect(objectUrl).not.toHaveBeenCalled();
  expect(deliver).not.toHaveBeenCalled();
});
