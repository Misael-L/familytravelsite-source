import { expenseId, expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { readFamilyBookingLifecycleExportDocument } from '@family/backend/lib/exports/bookingLifecycleExport';
import {
  EXPENSE_REMOVAL_EXPORT_MAX_BYTES,
  readFamilyExpenseRemovalExportDocument,
} from '@family/backend/lib/exports/expenseRemovalExport';
import { readFamilyRemovalCopyCancellationExportDocument } from '@family/backend/lib/exports/removalCopyCancellationExport';
import { readFamilyRemovalCopyExportDocument } from '@family/backend/lib/exports/removalCopyExport';
import { readFamilyTripLifecycleExportDocument } from '@family/backend/lib/exports/tripLifecycleExport';
import { getSupabaseUrl } from '@family/backend/supabase/env';
import {
  checkedBookingLifecycleExportJob,
  checkedNewTripExportJob,
  checkedPhotoTrackingExportJob,
  checkedRemovalCopyCancellationExportJob,
  checkedRemovalCopyExportJob,
  checkedRemovalExportJob,
  checkedTripExternalCoverExportJob,
  checkedTripIdentityExportJob,
  checkedTripInvitationExportJob,
  checkedTripLifecycleExportJob,
  checkedTripLinkExportJob,
  checkedTripMetadataExportJob,
  createBookingLifecycleExportTransport,
  createExpenseRemovalExportTransport,
  createNewTripExportReadTransport,
  createPhotoTrackingExportTransport,
  createRemovalCopyCancellationExportTransport,
  createRemovalCopyExportTransport,
  createTripExternalCoverExportTransport,
  createTripIdentityExportTransport,
  createTripInvitationExportTransport,
  createTripLifecycleExportTransport,
  createTripLinkExportTransport,
  createTripMetadataExportTransport,
} from '@family/backend/supabase/expenseRemovalExportRpc';
import type { FamilyExportJob } from '@family/backend/supabase/familyExport';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { costsQualificationEnabled } from './completeCostsProfile';
import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { photoTrackingExportRequestQualified, photoTrackingExportSelected } from './photoTrackingExportQualification';
import { tripExternalCoverExportRequestQualified } from './tripExternalCoverExportQualification';
import { readFamilyTripIdentityExportDocument } from './tripIdentityExport';
import { readFamilyTripInvitationExportDocument } from './tripInvitationExport';
import { tripLifecycleExportQualified } from './tripLifecycleExportQualification';
import {
  readFamilyNewTripExportDocument,
  readFamilyPhotoTrackingExportDocument,
  readFamilyTripExternalCoverExportDocument,
  readFamilyTripLinkExportDocument,
} from './tripLinkExport';
import { tripLinkExportReadQualified, tripLinkExportRequestQualified } from './tripLinkExportQualification';
import { readFamilyTripMetadataExportDocument } from './tripMetadataExport';
import { tripInvitationExportRequestQualified, tripInvitationExportSelected } from './tripSharingQualification';
export const familyPhotoTrackingExportSelected = photoTrackingExportSelected;
export const familyPhotoTrackingExportRequestEnabled = photoTrackingExportRequestQualified;
const failure = () => Error('The Family export changed or is unavailable. Refresh Family exports before continuing.');
/** Request opt-in selects the latest qualified web cohort or its separate local qualification. Downloading an existing job
 * does not depend on command admission or the current request qualification. */
export const familyRemovalExportRequestEnabled = () =>
  expenseFxRecoveryQualificationEnabled() &&
  import.meta.env.VITE_FAMILY_REMOVAL_EXPORT_QUALIFICATION === 'local-preserve-v14';
export const familyRemovalCopyExportRequestEnabled = () =>
  expenseFxRecoveryQualificationEnabled() &&
  import.meta.env.VITE_FAMILY_REMOVAL_COPY_EXPORT_QUALIFICATION === 'local-preserve-v15';
export const familyRemovalCopyCancellationExportRequestEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_REMOVAL_COPY_CANCELLATION_EXPORT_QUALIFICATION === 'local-preserve-v16'
  );
export const familyBookingLifecycleExportRequestEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_BOOKING_LIFECYCLE_EXPORT_QUALIFICATION === 'local-preserve-v17'
  );
export const familyTripLifecycleExportRequestEnabled = tripLifecycleExportQualified;
/** Selection is separate from admission: an invalid selected19 profile cannot
 * silently queue an older export. Hosted and local qualification remain separate. */
export const familyTripIdentityExportSelected = () =>
  tripGovernanceHostedProfileSelected() || !!import.meta.env.VITE_FAMILY_TRIP_IDENTITY_EXPORT_QUALIFICATION;
export const familyTripIdentityExportRequestEnabled = () =>
  tripGovernanceQualificationEnabled(
    () =>
      !isNativeApp() &&
      getSupabaseUrl() === 'http://127.0.0.1:58071' &&
      import.meta.env.VITE_FAMILY_TRIP_IDENTITY_EXPORT_QUALIFICATION === 'local-preserve-v19' &&
      expenseFxRecoveryQualificationEnabled()
  );
/** A selected but unqualified20 request refuses before Auth/I/O. No downgrade. */
export const familyTripMetadataExportSelected = () =>
  tripGovernanceHostedProfileSelected() || !!import.meta.env.VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION;
export const familyTripMetadataExportRequestEnabled = () =>
  tripGovernanceQualificationEnabled(
    () =>
      !isNativeApp() &&
      getSupabaseUrl() === 'http://127.0.0.1:58071' &&
      import.meta.env.VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION === 'local-preserve-v20' &&
      expenseFxRecoveryQualificationEnabled()
  );
export const familyTripLinkExportSelected = () =>
  tripGovernanceHostedProfileSelected() || !!import.meta.env.VITE_FAMILY_TRIP_LINK_EXPORT_QUALIFICATION;
export const familyTripLinkExportRequestEnabled = tripLinkExportRequestQualified;
export const familyTripExternalCoverExportSelected = () =>
  tripGovernanceHostedProfileSelected() || !!import.meta.env.VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION;
export const familyTripExternalCoverExportRequestEnabled = tripExternalCoverExportRequestQualified;
const ownerFor = (
  current: () => boolean,
  request = false,
  version: 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 = 14
) => ({
  assertCurrent() {
    if (
      !current() ||
      isNativeApp() ||
      isEffectivelyOffline() ||
      (request &&
        !(version === 25
          ? tripInvitationExportRequestQualified()
          : version === 24
            ? familyPhotoTrackingExportRequestEnabled()
            : version === 23
              ? false
              : version === 22
                ? familyTripExternalCoverExportRequestEnabled()
                : version === 21
                  ? familyTripLinkExportRequestEnabled()
                  : version === 20
                    ? familyTripMetadataExportRequestEnabled()
                    : version === 19
                      ? familyTripIdentityExportRequestEnabled()
                      : version === 18
                        ? familyTripLifecycleExportRequestEnabled()
                        : version === 17
                          ? familyBookingLifecycleExportRequestEnabled()
                          : version === 16
                            ? familyRemovalCopyCancellationExportRequestEnabled()
                            : version === 15
                              ? familyRemovalCopyExportRequestEnabled()
                              : familyRemovalExportRequestEnabled()))
    )
      throw failure();
  },
});
export function requestFamilyRemovalExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createExpenseRemovalExportTransport().request(familyId));
}
export function requestFamilyRemovalCopyExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 15);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createRemovalCopyExportTransport().request(familyId));
}
export function requestFamilyRemovalCopyCancellationExport(
  familyId: string,
  current: () => boolean
): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 16);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createRemovalCopyCancellationExportTransport().request(familyId));
}
export function requestFamilyBookingLifecycleExport(
  familyId: string,
  current: () => boolean
): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 17);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createBookingLifecycleExportTransport().request(familyId));
}
async function boundedArtifact(response: Response, expected: number, current: () => void) {
  if (!response.ok || !response.body || response.redirected) {
    await response.body?.cancel();
    throw failure();
  }
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^[1-9][0-9]*$/.test(declared) || Number(declared) !== expected)) {
    await response.body.cancel();
    throw failure();
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let count = 0,
    complete = false;
  try {
    while (true) {
      current();
      const part = await reader.read();
      current();
      if (part.done) {
        complete = true;
        break;
      }
      count += part.value.byteLength;
      if (count > expected || count > EXPENSE_REMOVAL_EXPORT_MAX_BYTES) throw failure();
      chunks.push(part.value);
    }
  } finally {
    if (!complete) {
      try {
        await reader.cancel();
      } catch {
        // Best-effort stream cleanup: preserve the validation or scope error
        // already unwinding this reader. A cancelled stream is never delivered.
      }
    }
    reader.releaseLock();
  }
  if (count !== expected) throw failure();
  const bytes = new Uint8Array(count);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
/** Signed URL only, cookies omitted, bounded bytes, exact digest and validated
 * requester/Family/document inventory. Deliver the original bytes unchanged. */
async function downloadHistoryExport(
  familyId: string,
  rawJob: FamilyExportJob,
  current: () => boolean,
  version: 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25
) {
  expenseId(familyId);
  if (version >= 19 && !tripLinkExportReadQualified()) throw failure();
  const owner = ownerFor(current),
    job =
      version === 25
        ? checkedTripInvitationExportJob(rawJob)
        : version === 24
          ? checkedPhotoTrackingExportJob(rawJob)
          : version === 23
            ? checkedNewTripExportJob(rawJob)
            : version === 22
              ? checkedTripExternalCoverExportJob(rawJob)
              : version === 21
                ? checkedTripLinkExportJob(rawJob)
                : version === 20
                  ? checkedTripMetadataExportJob(rawJob)
                  : version === 19
                    ? checkedTripIdentityExportJob(rawJob)
                    : version === 18
                      ? checkedTripLifecycleExportJob(rawJob)
                      : version === 17
                        ? checkedBookingLifecycleExportJob(rawJob)
                        : version === 16
                          ? checkedRemovalCopyCancellationExportJob(rawJob)
                          : version === 15
                            ? checkedRemovalCopyExportJob(rawJob)
                            : checkedRemovalExportJob(rawJob);
  owner.assertCurrent();
  const result = await withFamilyOperationContext(owner, () =>
    (version === 25
      ? createTripInvitationExportTransport()
      : version === 24
        ? createPhotoTrackingExportTransport()
        : version === 23
          ? createNewTripExportReadTransport()
          : version === 22
            ? createTripExternalCoverExportTransport()
            : version === 21
              ? createTripLinkExportTransport()
              : version === 20
                ? createTripMetadataExportTransport()
                : version === 19
                  ? createTripIdentityExportTransport()
                  : version === 18
                    ? createTripLifecycleExportTransport()
                    : version === 17
                      ? createBookingLifecycleExportTransport()
                      : version === 16
                        ? createRemovalCopyCancellationExportTransport()
                        : version === 15
                          ? createRemovalCopyExportTransport()
                          : createExpenseRemovalExportTransport()
    ).readArtifact(familyId, job, async (artifact, readOwner) => {
      const check = () => {
        owner.assertCurrent();
        readOwner.assertCurrent();
      };
      check();
      const response = await fetch(artifact.signedUrl, {
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      const bytes = await boundedArtifact(response, artifact.byteSize, check);
      check();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      check();
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      if (hash !== artifact.sha256) throw failure();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes),
        document =
          version === 25
            ? await readFamilyTripInvitationExportDocument(text)
            : version === 24
              ? await readFamilyPhotoTrackingExportDocument(text)
              : version === 23
                ? await readFamilyNewTripExportDocument(text)
                : version === 22
                  ? await readFamilyTripExternalCoverExportDocument(text)
                  : version === 21
                    ? await readFamilyTripLinkExportDocument(text)
                    : version === 20
                      ? await readFamilyTripMetadataExportDocument(text)
                      : version === 19
                        ? readFamilyTripIdentityExportDocument(text)
                        : version === 18
                          ? readFamilyTripLifecycleExportDocument(text)
                          : version === 17
                            ? readFamilyBookingLifecycleExportDocument(text)
                            : version === 16
                              ? readFamilyRemovalCopyCancellationExportDocument(text)
                              : version === 15
                                ? readFamilyRemovalCopyExportDocument(text)
                                : readFamilyExpenseRemovalExportDocument(text);
      check();
      if (
        document.snapshot.family_id !== familyId ||
        document.snapshot.requester_user_id !== readOwner.user_id ||
        document.snapshot.requester_person_id !== job.requestedByPersonId ||
        expenseIdentity(document.snapshot.row_counts) !== expenseIdentity(job.rowCounts)
      )
        throw failure();
      return new Blob([bytes], { type: 'application/json' });
    })
  );
  owner.assertCurrent();
  const url = URL.createObjectURL(result.value),
    a = document.createElement('a');
  try {
    owner.assertCurrent();
    a.href = url;
    a.download = result.filename;
    document.body.appendChild(a);
    owner.assertCurrent();
    a.click();
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 100);
  }
}

export function downloadFamilyRemovalExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 14);
}
export function downloadFamilyRemovalCopyExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 15);
}

export function downloadFamilyRemovalCopyCancellationExport(
  familyId: string,
  job: FamilyExportJob,
  current: () => boolean
) {
  return downloadHistoryExport(familyId, job, current, 16);
}

export function downloadFamilyBookingLifecycleExport(
  familyId: string,
  rawJob: FamilyExportJob,
  current: () => boolean
) {
  return downloadHistoryExport(familyId, rawJob, current, 17);
}

export function requestFamilyTripLifecycleExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 18);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createTripLifecycleExportTransport().request(familyId));
}
export function downloadFamilyTripLifecycleExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 18);
}

export function requestFamilyTripIdentityExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 19);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createTripIdentityExportTransport().request(familyId));
}
export function downloadFamilyTripIdentityExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 19);
}

export function requestFamilyTripMetadataExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 20);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createTripMetadataExportTransport().request(familyId));
}
export function downloadFamilyTripMetadataExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 20);
}

export function requestFamilyTripLinkExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 21);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createTripLinkExportTransport().request(familyId));
}
export function downloadFamilyTripLinkExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 21);
}

export function requestFamilyTripExternalCoverExport(
  familyId: string,
  current: () => boolean
): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 22);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createTripExternalCoverExportTransport().request(familyId));
}
export function downloadFamilyTripExternalCoverExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 22);
}

export function requestFamilyPhotoTrackingExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 24);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createPhotoTrackingExportTransport().request(familyId));
}
export function downloadFamilyPhotoTrackingExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 24);
}
export function downloadFamilyNewTripExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 23);
}

export const familyTripInvitationExportSelected = tripInvitationExportSelected;
export function requestFamilyTripInvitationExport(familyId: string, current: () => boolean): Promise<FamilyExportJob> {
  expenseId(familyId);
  const owner = ownerFor(current, true, 25);
  owner.assertCurrent();
  return withFamilyOperationContext(owner, () => createTripInvitationExportTransport().request(familyId));
}
export function downloadFamilyTripInvitationExport(familyId: string, job: FamilyExportJob, current: () => boolean) {
  return downloadHistoryExport(familyId, job, current, 25);
}
