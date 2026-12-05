import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  hash = z.string().regex(/^[a-f0-9]{64}$/),
  revision = z.number().int().positive().safe();
const date = z.string().datetime({ offset: true }),
  bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const scope = bookingCreationScope.strict().superRefine((v, c) => {
  for (const k of ['trip_id', 'family_id', 'user_id', 'person_id', 'session_id'] as const)
    if (!id.safeParse(v[k]).success)
      c.addIssue({ code: 'custom', message: 'Canonical file lifecycle scope required.' });
});
export const fileLifecycleScope = scope;
export const fileLifecycleAction = z.enum(['trash', 'restore', 'purge']);
export const fileLifecyclePhase = z.enum([
  'active',
  'trashed',
  'purge_queued',
  'purge_retry',
  'purge_failed',
  'deleting',
  'purged',
]);
const links = z
  .array(z.object({ id, kind: z.enum(['place', 'location', 'reservation', 'day']), target_id: id }).strict())
  .max(128)
  .superRefine((v, c) => {
    if (
      new Set(v.map((l) => l.id)).size !== v.length ||
      new Set(v.map((l) => `${l.kind}:${l.target_id}`)).size !== v.length
    )
      c.addIssue({ code: 'custom', message: 'Unique retained attachment identities required.' });
  });
const file = z
  .object({
    id,
    trip_id: id,
    storage_path: z.string().min(1).max(2048),
    original_name: z.string().min(1).max(180),
    mime_type: z.string().nullable(),
    size_bytes: z.number().int().nonnegative().safe(),
    uploaded_by: id.nullable(),
    starred: z.boolean(),
    description: z.string().nullable(),
    created_at: date,
    deleted_at: date.nullable(),
    purge_enqueued_at: date.nullable(),
    links,
  })
  .strict();
const cleanup = z
  .object({
    id,
    status: z.enum(['pending', 'processing', 'retry', 'dead_letter', 'done']),
    delete_armed: z.boolean(),
    completion_reason: z.string().nullable(),
  })
  .strict();
const observation = z.object({ trip_revision: revision, state_sha256: hash }).strict();
const lifecycleStateShape = z
  .object({
    phase: fileLifecyclePhase,
    file: file.nullable(),
    cleanup: cleanup.nullable(),
    object_registered: z.boolean(),
    day_recovery_held: z.boolean(),
    purge_started: z.boolean(),
  })
  .strict();
type LifecycleState = z.infer<typeof lifecycleStateShape>;
function purgedFacts(v: LifecycleState): boolean {
  return (
    v.file === null &&
    !v.object_registered &&
    !v.day_recovery_held &&
    v.purge_started &&
    v.cleanup?.status === 'done' &&
    v.cleanup.delete_armed &&
    ['deleted', 'already_gone'].includes(v.cleanup.completion_reason ?? '')
  );
}
function queuedFacts(v: LifecycleState): boolean {
  if (v.phase === 'deleting') return v.cleanup?.status === 'processing' && v.cleanup.delete_armed;
  if (!v.file?.purge_enqueued_at) return false;
  if (v.phase === 'purge_queued')
    return Boolean(v.cleanup && ['pending', 'processing'].includes(v.cleanup.status) && !v.cleanup.delete_armed);
  if (v.phase === 'purge_retry') return v.cleanup?.status === 'retry';
  return v.phase === 'purge_failed' && (v.cleanup === null || ['done', 'dead_letter'].includes(v.cleanup.status));
}
function retainedFacts(v: LifecycleState): boolean {
  if (!v.file || (v.phase === 'active') !== (v.file.deleted_at === null)) return false;
  if (v.phase === 'active') return true;
  if (v.phase === 'trashed') return v.file.purge_enqueued_at === null;
  return queuedFacts(v);
}
export const fileLifecycleState = lifecycleStateShape.superRefine((v, c) => {
  if (!(v.phase === 'purged' ? purgedFacts(v) : retainedFacts(v)))
    c.addIssue({
      code: 'custom',
      message: 'File lifecycle facts disagree; no replacement or byte deletion can be inferred.',
    });
  if (bytes(v) > 65536) c.addIssue({ code: 'custom', message: 'Lifecycle state exceeds64KiB.' });
});
export const fileLifecycleContext = z
  .object({
    format: z.literal('family.trip-file-lifecycle-context.v1'),
    scope,
    file_id: id,
    observation,
    state: fileLifecycleState,
    admission: z.object({ trash: z.boolean(), restore: z.boolean(), purge: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((v, c) => {
    const f = v.state.file;
    if (
      f &&
      (f.id !== v.file_id ||
        f.trip_id !== v.scope.trip_id ||
        !f.storage_path.startsWith(`${v.scope.family_id}/${v.scope.trip_id}/`))
    )
      c.addIssue({ code: 'custom', message: 'Lifecycle file and actor scope must agree.' });
    if (
      (v.state.phase === 'purged' && Object.values(v.admission).some(Boolean)) ||
      (v.admission.restore && (!v.state.object_registered || v.state.cleanup?.delete_armed || v.state.purge_started)) ||
      (v.admission.purge &&
        (!f?.deleted_at || f.links.length || v.state.day_recovery_held || v.state.phase === 'purge_failed'))
    )
      c.addIssue({ code: 'custom', message: 'Admission contradicts retained lifecycle facts.' });
  });
export const fileLifecycleCommand = z
  .object({
    format: z.literal('family.trip-file-lifecycle-command.v1'),
    scope,
    file_id: id,
    operation_id: id,
    observation,
    action: fileLifecycleAction,
  })
  .strict()
  .superRefine((v, c) => {
    if (v.file_id === v.operation_id)
      c.addIssue({ code: 'custom', message: 'Separate file lifecycle operation required.' });
    if (bytes(v) > 63488) c.addIssue({ code: 'custom', message: 'Original lifecycle command exceeds its bound.' });
  });
export const fileLifecycleReceipt = z
  .object({
    format: z.literal('family.trip-file-lifecycle-receipt.v1'),
    state: z.literal('published'),
    operation_id: id,
    file_id: id,
    trip_id: id,
    action: fileLifecycleAction,
    changed: z.boolean(),
    trip_revision_before: revision,
    trip_revision_after: revision,
    state_sha256_after: hash,
    phase_after: fileLifecyclePhase.exclude(['purged']),
    bytes_deleted: z.literal(false),
    read_current_required: z.literal(true),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      v.trip_revision_after < v.trip_revision_before ||
      v.changed === (v.trip_revision_after === v.trip_revision_before)
    )
      c.addIssue({ code: 'custom', message: 'Lifecycle acknowledgement revision changed unexpectedly.' });
    if (
      (v.action === 'restore' && v.phase_after !== 'active') ||
      (v.action === 'trash' && v.phase_after === 'active') ||
      (v.action === 'purge' && ['active', 'trashed'].includes(v.phase_after))
    )
      c.addIssue({ code: 'custom', message: 'Lifecycle acknowledgement does not satisfy its desired action.' });
  });
export const fileLifecycleOutcome = z.discriminatedUnion('status', [
  z.object({ status: z.literal('committed'), acknowledgement: fileLifecycleReceipt }).strict(),
  z.object({ status: z.enum(['unknown', 'cancelled']), acknowledgement: z.null() }).strict(),
]);
export const fileLifecycleView = z
  .object({
    format: z.literal('family.trip-files-lifecycle-view.v1'),
    scope,
    trash: z.boolean(),
    trip_revision: revision,
    files: z.array(fileLifecycleContext).max(2000),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      new Set(v.files.map((f) => f.file_id)).size !== v.files.length ||
      v.files.some(
        (f) =>
          JSON.stringify(f.scope) !== JSON.stringify(v.scope) ||
          f.observation.trip_revision !== v.trip_revision ||
          f.state.file === null ||
          (f.state.file.deleted_at !== null) !== v.trash
      )
    )
      c.addIssue({
        code: 'custom',
        message: 'Files lifecycle view contains a different scope, revision, state or duplicate.',
      });
    if (bytes(v) > 8388608) c.addIssue({ code: 'custom', message: 'Files lifecycle view exceeds8MiB.' });
  });
export type FileLifecycleContext = z.infer<typeof fileLifecycleContext>;
export type FileLifecycleCommand = z.infer<typeof fileLifecycleCommand>;
export function prepareFileLifecycle(
  raw: unknown,
  action: z.infer<typeof fileLifecycleAction>,
  operationId: string = crypto.randomUUID()
): FileLifecycleCommand {
  const c = fileLifecycleContext.parse(raw),
    a = fileLifecycleAction.parse(action);
  if (!c.admission[a])
    throw Error('Current published Direct file lifecycle authority and an available action are required.');
  return fileLifecycleCommand.parse({
    format: 'family.trip-file-lifecycle-command.v1',
    scope: c.scope,
    file_id: c.file_id,
    operation_id: operationId,
    observation: c.observation,
    action: a,
  });
}
export function bindFileLifecycleReceipt(raw: unknown, original: FileLifecycleCommand) {
  const p = fileLifecycleCommand.parse(original),
    r = fileLifecycleReceipt.parse(raw);
  if (
    r.operation_id !== p.operation_id ||
    r.file_id !== p.file_id ||
    r.trip_id !== p.scope.trip_id ||
    r.action !== p.action ||
    r.trip_revision_before !== p.observation.trip_revision
  )
    throw Error('Lifecycle acknowledgement belongs to a different original.');
  return r;
}
