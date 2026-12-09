import { expenseId } from '@family/backend/lib/costs/expenseContract';
import { createExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import type { FamilyExportDownload, FamilyExportJob } from '@family/backend/supabase/familyExport';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { downloadFile } from './legacy/utils/fileDownload';

export const familyFxExportRequestEnabled = expenseFxRecoveryQualificationEnabled;
const failure = () => Error('The FX export is unavailable or changed. Refresh Family exports before continuing.');
/** New requests opt into the existing versioned API. An older response or an
 * unavailable route never causes a predecessor request. Existing jobs stay readable. */
export function requestFamilyFxExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  return requestFamilyExactExport(familyId, current, 5);
}
/** Explicit lossless payment format; no fallback to an older projection.
 * Normal and native payment commands remain gated. */
export function requestFamilyPaymentExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  return requestFamilyExactExport(familyId, current, 6);
}
export function requestFamilyPaymentHistoryExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  return requestFamilyExactExport(familyId, current, 7);
}
export function requestFamilySettlementExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  return requestFamilyExactExport(familyId, current, 8);
}
export function requestFamilyPaymentGovernanceExport(
  familyId: string,
  current: () => boolean
): Promise<FamilyExportJob> {
  return requestFamilyExactExport(familyId, current, 9);
}
export function requestFamilySettlementGovernanceExport(
  familyId: string,
  current: () => boolean
): Promise<FamilyExportJob> {
  return requestFamilyExactExport(familyId, current, 10);
}
async function requestFamilyExactExport(
  familyId: string,
  current: () => boolean,
  version: 5 | 6 | 7 | 8 | 9 | 10
): Promise<FamilyExportJob> {
  expenseId(familyId);
  const check = () => {
    if (!current() || !familyFxExportRequestEnabled() || isNativeApp() || isEffectivelyOffline()) throw failure();
  };
  check();
  const call = createExpenseFxRpc();
  const raw = await withFamilyOperationContext({ assertCurrent: check }, () =>
    call(
      version === 10
        ? 'request_family_settlement_governance_export_v1'
        : version === 9
          ? 'request_family_payment_governance_export_v1'
          : version === 8
            ? 'request_family_settlement_export_v1'
            : version === 7
              ? 'request_family_payment_history_export_v1'
              : version === 6
                ? 'request_family_payment_export_v1'
                : 'request_family_fx_export_v1',
      { p_family_id: familyId }
    )
  );
  check();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw failure();
  const r = raw as Record<string, unknown>;
  if (
    Object.keys(r).sort().join(',') !== 'can_manage,created_at,expires_at,family_id,id,schema_version,status' ||
    r.family_id !== familyId ||
    r.schema_version !== version ||
    r.status !== 'queued' ||
    r.can_manage !== true ||
    typeof r.created_at !== 'string' ||
    !Number.isFinite(Date.parse(r.created_at)) ||
    typeof r.expires_at !== 'string' ||
    !Number.isFinite(Date.parse(r.expires_at))
  )
    throw failure();
  const id = expenseId(r.id);
  return {
    id,
    status: 'queued',
    schemaVersion: version,
    requestedByPersonId: null,
    byteSize: null,
    sha256: null,
    rowCounts: {},
    errorCode: null,
    attemptCount: 0,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    completedAt: null,
  };
}
/** Deliver the original managed bytes. No JSON reserialization, replay, new
 * request, or current FX admission is required to download an existing job. */
export async function downloadFamilyExportArtifact(
  artifact: FamilyExportDownload,
  job: FamilyExportJob,
  current: () => boolean
) {
  if (!current()) return;
  if (job.schemaVersion >= 14) throw failure();
  if (
    job.schemaVersion !== 5 &&
    job.schemaVersion !== 6 &&
    job.schemaVersion !== 7 &&
    job.schemaVersion !== 8 &&
    job.schemaVersion !== 9 &&
    job.schemaVersion !== 10
  )
    return downloadFile(artifact.signedUrl, artifact.filename, current);
  const expected = { sha256: job.sha256, bytes: job.byteSize };
  if (
    job.status !== 'completed' ||
    typeof expected.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expected.sha256) ||
    !Number.isSafeInteger(expected.bytes) ||
    expected.bytes! < 1 ||
    artifact.sha256 !== expected.sha256 ||
    artifact.byteSize !== expected.bytes
  )
    throw failure();
  await downloadFile(artifact.signedUrl, artifact.filename, current, async (blob) => {
    if (!current()) return;
    if (blob.size !== expected.bytes) throw failure();
    const bytes = await blob.arrayBuffer();
    if (!current()) return;
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    if (!current()) return;
    const actual = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (actual !== expected.sha256) throw failure();
  });
}
