import { useCallback, useLayoutEffect, useRef } from 'react';
import {
  downloadFamilyExportArtifact,
  familyFxExportRequestEnabled,
  requestFamilyFxExport,
} from '../../../familyFxExport';
import {
  downloadFamilyBookingLifecycleExport,
  downloadFamilyNewTripExport,
  downloadFamilyPhotoTrackingExport,
  downloadFamilyRemovalCopyCancellationExport,
  downloadFamilyRemovalCopyExport,
  downloadFamilyRemovalExport,
  downloadFamilyTripExternalCoverExport,
  downloadFamilyTripIdentityExport,
  downloadFamilyTripInvitationExport,
  downloadFamilyTripLifecycleExport,
  downloadFamilyTripLinkExport,
  downloadFamilyTripMetadataExport,
  familyBookingLifecycleExportRequestEnabled,
  familyPhotoTrackingExportSelected,
  familyRemovalCopyCancellationExportRequestEnabled,
  familyRemovalCopyExportRequestEnabled,
  familyRemovalExportRequestEnabled,
  familyTripExternalCoverExportSelected,
  familyTripIdentityExportSelected,
  familyTripInvitationExportSelected,
  familyTripLifecycleExportRequestEnabled,
  familyTripLinkExportSelected,
  familyTripMetadataExportSelected,
  requestFamilyBookingLifecycleExport,
  requestFamilyPhotoTrackingExport,
  requestFamilyRemovalCopyCancellationExport,
  requestFamilyRemovalCopyExport,
  requestFamilyRemovalExport,
  requestFamilyTripExternalCoverExport,
  requestFamilyTripIdentityExport,
  requestFamilyTripInvitationExport,
  requestFamilyTripLifecycleExport,
  requestFamilyTripLinkExport,
  requestFamilyTripMetadataExport,
} from '../../../familyRemovalExport';
import { useToast } from '../../components/shared/Toast';
import {
  getFamilyExportDownload,
  isActiveExportJob,
  listFamilyExportJobs,
  requestFamilyExport,
  type FamilyExportJobs,
} from '../../data/supabase/familyExport';
import { useTranslation } from '../../i18n';
import { useFamilySettingsState } from './useFamilySettingsScope';

export function useFamilyExport() {
  const toast = useToast();
  const { t } = useTranslation();
  const { scope, begin, beginRead, stored, setStored, loading, setLoading, error, setError, saving, setSaving } =
    useFamilySettingsState<FamilyExportJobs>();
  // A file can finish before React renders a newly loaded access grant.
  const latest = useRef<typeof stored>(null);
  const activeAction = useRef<number | null>(null);
  const snapshot = stored?.snapshot ?? null;

  const reload = useCallback(async () => {
    const request = beginRead();
    if (!request) return;
    try {
      const result = await listFamilyExportJobs(request.familyId);
      if (!request.current()) return;
      if (result.familyId !== request.familyId) throw new Error(t('admin.familyExport.loadError'));
      latest.current = { scope: request.scope, snapshot: result };
      setStored(latest.current);
      setError(null);
    } catch (err) {
      if (!request.current()) return;
      latest.current = null;
      setStored(null);
      setError(err instanceof Error ? err.message : t('admin.familyExport.loadError'));
    } finally {
      if (request.current()) setLoading(false);
    }
  }, [beginRead, setError, setLoading, setStored, t]);

  useLayoutEffect(() => {
    latest.current = null;
    void reload();
  }, [reload, scope]);

  const active = snapshot?.jobs.some((job) => isActiveExportJob(job.status)) ?? false;
  useLayoutEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void reload(), 4000);
    return () => window.clearInterval(timer);
  }, [active, reload]);

  const runAction = useCallback(
    async (
      jobId: string | null,
      errorKey: 'admin.familyExport.requestError' | 'admin.familyExport.downloadError',
      action: (familyId: string, current: () => boolean) => Promise<void>
    ) => {
      const request = begin();
      if (!request || stored?.scope !== request.scope || activeAction.current === request.scope) return;
      const current = () => {
        const grant = latest.current;
        if (!request.current() || grant?.scope !== request.scope || !grant.snapshot.canManage) return false;
        return jobId === null || grant.snapshot.jobs.some((job) => job.id === jobId && job.status === 'completed');
      };
      if (!current()) return;
      activeAction.current = request.scope;
      setSaving(true);
      try {
        await action(request.familyId, current);
      } catch (err) {
        if (current()) toast.error(err instanceof Error ? err.message : t(errorKey));
      } finally {
        if (activeAction.current === request.scope) activeAction.current = null;
        if (request.current()) setSaving(false);
      }
    },
    [begin, setSaving, stored?.scope, t, toast]
  );

  const requestExport = useCallback(
    () =>
      runAction(null, 'admin.familyExport.requestError', async (familyId, current) => {
        if (latest.current?.snapshot.jobs.some((job) => isActiveExportJob(job.status))) return;
        try {
          if (familyTripInvitationExportSelected()) await requestFamilyTripInvitationExport(familyId, current);
          else if (familyPhotoTrackingExportSelected()) await requestFamilyPhotoTrackingExport(familyId, current);
          else if (familyTripExternalCoverExportSelected())
            await requestFamilyTripExternalCoverExport(familyId, current);
          else if (familyTripLinkExportSelected()) await requestFamilyTripLinkExport(familyId, current);
          else if (familyTripMetadataExportSelected()) await requestFamilyTripMetadataExport(familyId, current);
          else if (familyTripIdentityExportSelected()) await requestFamilyTripIdentityExport(familyId, current);
          else if (familyTripLifecycleExportRequestEnabled()) await requestFamilyTripLifecycleExport(familyId, current);
          else if (familyBookingLifecycleExportRequestEnabled())
            await requestFamilyBookingLifecycleExport(familyId, current);
          else if (familyRemovalCopyCancellationExportRequestEnabled())
            await requestFamilyRemovalCopyCancellationExport(familyId, current);
          else if (familyRemovalCopyExportRequestEnabled()) await requestFamilyRemovalCopyExport(familyId, current);
          else if (familyRemovalExportRequestEnabled()) await requestFamilyRemovalExport(familyId, current);
          else if (familyFxExportRequestEnabled()) await requestFamilyFxExport(familyId, current);
          else await requestFamilyExport(familyId);
        } catch (error) {
          // A lost reply may already have queued the one active managed job.
          if (current()) await reload();
          throw error;
        }
        if (!current()) return;
        toast.success(t('admin.familyExport.requested'));
        await reload();
      }),
    [reload, runAction, t, toast]
  );

  const downloadExport = useCallback(
    (jobId: string) =>
      runAction(jobId, 'admin.familyExport.downloadError', async (familyId, current) => {
        const job = latest.current?.snapshot.jobs.find((job) => job.id === jobId);
        if (!job || !current()) return;
        const descriptor = JSON.stringify([
          job.schemaVersion,
          job.sha256,
          job.byteSize,
          job.requestedByPersonId,
          job.rowCounts,
        ]);
        const sameArtifact = () => {
          const latestJob = latest.current?.snapshot.jobs.find((row) => row.id === jobId);
          return (
            current() &&
            !!latestJob &&
            JSON.stringify([
              latestJob.schemaVersion,
              latestJob.sha256,
              latestJob.byteSize,
              latestJob.requestedByPersonId,
              latestJob.rowCounts,
            ]) === descriptor
          );
        };
        if (job.schemaVersion === 25) {
          await downloadFamilyTripInvitationExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 24) {
          await downloadFamilyPhotoTrackingExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 23) {
          await downloadFamilyNewTripExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 22) {
          await downloadFamilyTripExternalCoverExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 21) {
          await downloadFamilyTripLinkExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 20) {
          await downloadFamilyTripMetadataExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 19) {
          await downloadFamilyTripIdentityExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 18) {
          await downloadFamilyTripLifecycleExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 17) {
          await downloadFamilyBookingLifecycleExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 16) {
          await downloadFamilyRemovalCopyCancellationExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 15) {
          await downloadFamilyRemovalCopyExport(familyId, job, sameArtifact);
          return;
        }
        if (job.schemaVersion === 14) {
          await downloadFamilyRemovalExport(familyId, job, sameArtifact);
          return;
        }
        const artifact = await getFamilyExportDownload(familyId, jobId);
        await downloadFamilyExportArtifact(artifact, job, sameArtifact);
      }),
    [runAction]
  );

  return {
    snapshot,
    canManage: snapshot?.canManage ?? false,
    loading,
    error,
    busy: saving,
    active,
    fx:
      familyPhotoTrackingExportSelected() ||
      familyTripExternalCoverExportSelected() ||
      familyTripLinkExportSelected() ||
      familyTripMetadataExportSelected() ||
      familyTripIdentityExportSelected() ||
      familyTripLifecycleExportRequestEnabled() ||
      familyBookingLifecycleExportRequestEnabled() ||
      familyFxExportRequestEnabled() ||
      familyRemovalExportRequestEnabled() ||
      familyRemovalCopyExportRequestEnabled() ||
      familyRemovalCopyCancellationExportRequestEnabled(),
    cover: familyPhotoTrackingExportSelected() || familyTripExternalCoverExportSelected(),
    requestExport,
    downloadExport,
  };
}
