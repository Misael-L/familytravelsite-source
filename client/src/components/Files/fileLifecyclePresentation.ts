import type { TripFile } from '../../types';
export function fileLifecyclePresentation(file: TripFile) {
  return (file as TripFile & { family_file_lifecycle?: { phase: string; restore: boolean; purge: boolean } })
    .family_file_lifecycle;
}
export function fileCleanupLabel(file: TripFile) {
  const phase = fileLifecyclePresentation(file)?.phase;
  return phase === 'purge_queued'
    ? 'Deletion requested; original retained'
    : phase === 'deleting'
      ? 'Deletion outcome pending'
      : phase === 'purge_retry'
        ? 'Cleanup awaiting retry'
        : phase === 'purge_failed'
          ? 'Cleanup needs review'
          : null;
}
