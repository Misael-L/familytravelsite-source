import { z } from 'zod';
import {
  fileLifecycleAction,
  fileLifecycleContext,
  fileLifecyclePhase,
  fileLifecycleScope,
  type FileLifecycleContext,
} from './fileLifecycleContract';
import { fileWorkspace } from './fileWorkspaceContract';
const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  hash = z.string().regex(/^[a-f0-9]{64}$/),
  rev = z.number().int().positive().safe();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const fileSelectionCommand = z
  .object({
    format: z.literal('family.trip-file-selection-command.v1'),
    scope: fileLifecycleScope,
    operation_id: id,
    trip_revision: rev,
    action: fileLifecycleAction,
    files: z
      .array(z.object({ file_id: id, state_sha256: hash }).strict())
      .min(1)
      .max(50),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      new Set(v.files.map((f) => f.file_id)).size !== v.files.length ||
      v.files.some((f) => f.file_id === v.operation_id) ||
      new TextEncoder().encode(JSON.stringify(v)).length > 63488
    )
      c.addIssue({ code: 'custom', message: 'One bounded distinct original file selection required.' });
  });
const itemReceipt = z
  .object({
    format: z.literal('family.trip-file-selection-item.v1'),
    file_id: id,
    action: fileLifecycleAction,
    changed: z.boolean(),
    phase_after: fileLifecyclePhase.exclude(['purged']),
    state_sha256_after: hash,
  })
  .strict()
  .superRefine((v, c) => {
    if (
      (v.action === 'restore' && v.phase_after !== 'active') ||
      (v.action === 'trash' && v.phase_after === 'active') ||
      (v.action === 'purge' && ['active', 'trashed'].includes(v.phase_after))
    )
      c.addIssue({ code: 'custom', message: 'Selected item receipt contradicts its action.' });
  });
const result = z.discriminatedUnion('status', [
  z
    .object({
      file_id: id,
      status: z.literal('committed'),
      acknowledgement: itemReceipt,
      reason: z.null(),
    })
    .strict(),
  z
    .object({
      file_id: id,
      status: z.literal('refused'),
      acknowledgement: z.null(),
      reason: z.enum(['changed', 'references', 'unavailable', 'deletion_started', 'wrong_state']),
    })
    .strict(),
]);
export const fileSelectionReceipt = z
  .object({
    format: z.literal('family.trip-file-selection-receipt.v1'),
    operation_id: id,
    trip_id: id,
    action: fileLifecycleAction,
    trip_revision_before: rev,
    trip_revision_after: rev,
    results: z.array(result).min(1).max(50),
    bytes_deleted: z.literal(false),
    read_current_required: z.literal(true),
  })
  .strict()
  .superRefine((v, c) => {
    const changed = v.results.some((item) => item.status === 'committed' && item.acknowledgement.changed);
    if (
      v.trip_revision_after < v.trip_revision_before ||
      changed !== v.trip_revision_after > v.trip_revision_before ||
      new Set(v.results.map((r) => r.file_id)).size !== v.results.length ||
      v.results.some(
        (r) =>
          r.status === 'committed' && (r.acknowledgement.file_id !== r.file_id || r.acknowledgement.action !== v.action)
      )
    )
      c.addIssue({ code: 'custom', message: 'Every selected item must bind the one aggregate revision outcome.' });
  });
export const fileSelectionOutcome = z.discriminatedUnion('status', [
  z.object({ status: z.literal('committed'), acknowledgement: fileSelectionReceipt }).strict(),
  z.object({ status: z.enum(['unknown', 'cancelled']), acknowledgement: z.null() }).strict(),
]);
export const fileSelectionCurrent = z
  .object({
    format: z.literal('family.trip-file-selection-current.v1'),
    workspace: fileWorkspace,
    selected: z.array(fileLifecycleContext).min(1).max(50),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      new Set(v.selected.map((f) => f.file_id)).size !== v.selected.length ||
      v.selected.some(
        (f) => !same(f.scope, v.workspace.scope) || f.observation.trip_revision !== v.workspace.trip_revision
      )
    )
      c.addIssue({ code: 'custom', message: 'Selected current state and complete workspace must agree.' });
  });
export type FileSelectionCommand = z.infer<typeof fileSelectionCommand>;
export type FileSelectionReceipt = z.infer<typeof fileSelectionReceipt>;
export type FileSelectionCurrent = z.infer<typeof fileSelectionCurrent>;
export function bindFileSelectionReceipt(raw: unknown, original: FileSelectionCommand) {
  const p = fileSelectionCommand.parse(original),
    r = fileSelectionReceipt.parse(raw);
  if (
    r.operation_id !== p.operation_id ||
    r.trip_id !== p.scope.trip_id ||
    r.action !== p.action ||
    r.trip_revision_before !== p.trip_revision ||
    !same(
      r.results.map((f) => f.file_id),
      p.files.map((f) => f.file_id)
    )
  )
    throw Error('Selection receipt does not bind every original file in order.');
  return r;
}
export function prepareFileSelection(
  raw: FileLifecycleContext[],
  action: z.infer<typeof fileLifecycleAction>,
  operationId = crypto.randomUUID()
) {
  const contexts = raw.map((v) => fileLifecycleContext.parse(v)),
    first = contexts[0];
  if (
    !first ||
    contexts.some((c) => !same(c.scope, first.scope) || c.observation.trip_revision !== first.observation.trip_revision)
  )
    throw Error('Reopen the complete Files view before selecting files.');
  return fileSelectionCommand.parse({
    format: 'family.trip-file-selection-command.v1',
    scope: first.scope,
    operation_id: operationId,
    trip_revision: first.observation.trip_revision,
    action,
    files: contexts.map((c) => ({ file_id: c.file_id, state_sha256: c.observation.state_sha256 })),
  });
}
