import { z } from 'zod';
import { fileCommandContext, fileListView } from './fileCommandV2Contract';
import { fileLifecycleContext, fileLifecycleScope, fileLifecycleView } from './fileLifecycleContract';
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value
  );
export function metadataMatchesLifecycle(
  metadata: z.infer<typeof fileCommandContext>,
  lifecycle: z.infer<typeof fileLifecycleContext>
) {
  const f = lifecycle.state.file;
  if (!f || lifecycle.state.phase !== 'active') return false;
  const { created_at: _created, purge_enqueued_at: _purge, ...state } = f;
  return (
    metadata.file_id === lifecycle.file_id &&
    canonical(metadata.scope) === canonical(lifecycle.scope) &&
    metadata.observation.trip_revision === lifecycle.observation.trip_revision &&
    canonical(metadata.state) === canonical(state)
  );
}
export const fileWorkspace = z
  .object({
    format: z.literal('family.trip-files-workspace.v1'),
    scope: fileLifecycleScope,
    trip_revision: z.number().int().positive().safe(),
    active: fileListView,
    lifecycle: fileLifecycleView,
    trash: fileLifecycleView,
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((v, c) => {
    const all = [...v.lifecycle.files, ...v.trash.files];
    if (
      v.lifecycle.trash ||
      !v.trash.trash ||
      all.length > 2000 ||
      new Set(all.map((f) => f.file_id)).size !== all.length ||
      [v.active, v.lifecycle, v.trash].some(
        (view) => canonical(view.scope) !== canonical(v.scope) || view.trip_revision !== v.trip_revision
      ) ||
      v.active.files.length !== v.lifecycle.files.length ||
      v.active.files.some((row) => !v.lifecycle.files.some((f) => metadataMatchesLifecycle(row.context, f)))
    )
      c.addIssue({ code: 'custom', message: 'Complete active/Trash metadata, scope and revision must agree.' });
    if (bytes(v) > 16777216) c.addIssue({ code: 'custom', message: 'File workspace exceeds16MiB.' });
  });
export const fileRecovery = z
  .object({
    format: z.literal('family.trip-file-recovery.v1'),
    lifecycle: fileLifecycleContext,
    metadata: fileCommandContext.nullable(),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      (v.lifecycle.state.phase === 'active') !== (v.metadata !== null) ||
      (v.metadata && !metadataMatchesLifecycle(v.metadata, v.lifecycle))
    )
      c.addIssue({ code: 'custom', message: 'File recovery metadata contradicts its lifecycle.' });
  });
export type FileWorkspace = z.infer<typeof fileWorkspace>;
export type FileRecovery = z.infer<typeof fileRecovery>;
