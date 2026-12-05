import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { ORIGINAL_COMMAND_ARCHIVE_KEY } from '../../db/originalCommandArchive';
import { currentPlannerFileLifecyclePort, type FileSelectionSummary } from '../../repo/plannerFileLifecyclePort';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
const reasons: Record<string, string> = {
  references: 'Still attached or retained for Undo',
  changed: 'File changed after selection',
  deletion_started: 'Deletion outcome must be checked',
  wrong_state: 'Move this file to Trash first',
  unavailable: 'Original currently unavailable',
};
/** The latest complete original, including every refusal. Earlier results remain preserved in the source-owned archive. */
export function FileSelectionResults({ tripId }: { tripId: number }) {
  const [value, setValue] = useState<{
    tripId: number;
    workspace: unknown;
    result: FileSelectionSummary | null;
    error: boolean;
  } | null>(null);
  const workspace = useTripStore((s) => s.familyFileWorkspace);
  useEffect(() => {
    const port = currentPlannerFileLifecyclePort();
    if (!port) return;
    const owner = captureReadSession();
    let active = true;
    const subscription = liveQuery(async () => {
      await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      return port.results(tripId);
    }).subscribe({
      next: (value) => {
        if (active && owner.current() && currentPlannerFileLifecyclePort() === port) {
          setValue({ tripId, workspace, result: value, error: false });
        }
      },
      error: () => {
        if (active && owner.current()) {
          setValue({ tripId, workspace, result: null, error: true });
        }
      },
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [tripId, workspace]);
  const result = value?.tripId === tripId && value.workspace === workspace ? value.result : null;
  const error = value?.tripId === tripId && value.workspace === workspace && value.error;
  if (error)
    return (
      <p role="alert" className="px-7 text-sm text-content-muted">
        Previous file results could not be read. The originals remain retained.
      </p>
    );
  if (!result) return null;
  return (
    <details className="mx-7 my-2 rounded-xl border border-edge-faint p-3 text-sm text-content-muted">
      <summary>
        Latest file selection: {result.files.filter((f) => f.status === 'committed').length} confirmed,{' '}
        {result.files.filter((f) => f.status === 'refused').length} unchanged
      </summary>
      <ul className="mt-2 space-y-1">
        {result.files.map((file, index) => (
          <li key={index}>
            {file.name}:{' '}
            {file.status === 'refused'
              ? (reasons[file.reason ?? ''] ?? 'Unchanged')
              : result.action === 'purge'
                ? 'Deletion requested; cleanup is separate'
                : result.action === 'restore'
                  ? 'Restore confirmed'
                  : 'Move to Trash confirmed'}
          </li>
        ))}
      </ul>
    </details>
  );
}
