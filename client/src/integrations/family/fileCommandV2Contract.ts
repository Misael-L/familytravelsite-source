import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.number().int().positive().safe();
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
// PostgreSQL text cannot retain NUL or unpaired UTF-16 surrogates from a browser original.
const databaseText = (v: string) => {
  if (v.includes('\u0000')) return false;
  for (let i = 0; i < v.length; i++) {
    const code = v.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = v.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
};
export const fileMetadataChanges = z
  .object({
    starred: z.boolean().optional(),
    description: z
      .string()
      .refine(databaseText, 'Description must be valid database text.')
      .max(20000)
      .refine((v) => new TextEncoder().encode(v).length <= 20000)
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (v) => Object.values(v).every((value) => value !== undefined),
    'Explicit metadata fields cannot be undefined.'
  );
export const fileLinkChange = z
  .object({
    kind: z.enum(['place', 'location', 'reservation', 'day']),
    target_id: id,
    present: z.boolean(),
  })
  .strict();
export const fileChanges = z
  .object({ metadata: fileMetadataChanges, links: z.array(fileLinkChange).max(32) })
  .strict()
  .refine((v) => Object.keys(v.metadata).length > 0 || v.links.length > 0, 'Explicit desired file changes required.')
  .refine(
    (v) => new Set(v.links.map((l) => `${l.kind}:${l.target_id}`)).size === v.links.length,
    'One intent per attachment required.'
  );
const observation = z.object({ trip_revision: revision, file_sha256: hash }).strict();
const scope = bookingCreationScope.strict().superRefine((s, ctx) => {
  for (const key of ['trip_id', 'family_id', 'user_id', 'person_id', 'session_id'] as const) {
    if (!id.safeParse(s[key]).success)
      ctx.addIssue({ code: 'custom', message: 'Canonical scope identities required.' });
  }
});
const fileState = z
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
    deleted_at: z.null(),
    links: z
      .array(z.object({ id, kind: z.enum(['place', 'location', 'reservation', 'day']), target_id: id }).strict())
      .max(128),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (
      new Set(s.links.map((l) => l.id)).size !== s.links.length ||
      new Set(s.links.map((l) => `${l.kind}:${l.target_id}`)).size !== s.links.length
    )
      ctx.addIssue({ code: 'custom', message: 'Unique normalized attachments required.' });
  });
export const fileCommandContext = z
  .object({
    format: z.literal('family.trip-file-context.v2'),
    scope,
    file_id: id,
    observation,
    state: fileState,
    admission: z.object({ metadata: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (
      c.file_id !== c.state.id ||
      c.scope.trip_id !== c.state.trip_id ||
      !c.state.storage_path.startsWith(`${c.scope.family_id}/${c.scope.trip_id}/`)
    )
      ctx.addIssue({ code: 'custom', message: 'File and Trip observation must agree.' });
    if (bytes(c.state) > 65536) ctx.addIssue({ code: 'custom', message: 'File observation exceeds its bound.' });
  });
export const fileCommand = z
  .object({
    format: z.literal('family.trip-file-command.v2'),
    operation_id: id,
    file_id: id,
    scope,
    observation,
    changes: fileChanges,
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.operation_id === c.file_id)
      ctx.addIssue({ code: 'custom', message: 'Separate file operation identity required.' });
    // Leave room for PostgreSQL jsonb's separator whitespace within its 64 KiB bound.
    if (bytes(c) > 63488) ctx.addIssue({ code: 'custom', message: 'Original file command exceeds its bound.' });
  });
export const fileCommandReceipt = z
  .object({
    format: z.literal('family.trip-file-receipt.v2'),
    state: z.literal('published'),
    operation_id: id,
    file_id: id,
    trip_id: id,
    changed: z.boolean(),
    trip_revision_before: revision,
    trip_revision_after: revision,
    file_sha256_after: hash,
    read_current_required: z.literal(true),
  })
  .strict()
  .refine((r) => r.trip_revision_after >= r.trip_revision_before, 'Receipt revision cannot regress.');
export const fileCommandOutcome = z.discriminatedUnion('status', [
  z.object({ status: z.literal('committed'), acknowledgement: fileCommandReceipt }).strict(),
  z.object({ status: z.enum(['unknown', 'cancelled']), acknowledgement: z.null() }).strict(),
]);
export type FileCommand = z.infer<typeof fileCommand>;
export type FileCommandContext = z.infer<typeof fileCommandContext>;
export type FileChanges = z.infer<typeof fileChanges>;
export type FileCommandReceipt = z.infer<typeof fileCommandReceipt>;

/** Construct once from the caller's observation. Retry and outcome must retain this exact original. */
export function prepareFileCommand(
  raw: unknown,
  changes: FileChanges,
  operationId: string = crypto.randomUUID()
): FileCommand {
  const c = fileCommandContext.parse(raw);
  if (!c.admission.metadata) throw Error('Current Direct file metadata authority required.');
  return fileCommand.parse({
    format: 'family.trip-file-command.v2',
    operation_id: operationId,
    file_id: c.file_id,
    scope: c.scope,
    observation: c.observation,
    changes,
  });
}
export function bindFileReceipt(raw: unknown, original: FileCommand): FileCommandReceipt {
  const p = fileCommand.parse(original),
    r = fileCommandReceipt.parse(raw);
  if (
    r.operation_id !== p.operation_id ||
    r.file_id !== p.file_id ||
    r.trip_id !== p.scope.trip_id ||
    r.trip_revision_before !== p.observation.trip_revision
  )
    throw Error('Receipt does not belong to the original file command.');
  return r;
}

export const fileListView = z
  .object({
    format: z.literal('family.trip-files-view.v2'),
    scope,
    trip_revision: revision,
    native_controls: z.literal(false),
    files: z
      .array(
        z
          .object({
            context: fileCommandContext,
            created_at: z.string().datetime({ offset: true }),
            legacy_places: z.array(z.object({ id, name: z.string() }).strict()).max(128),
          })
          .strict()
      )
      .max(2000),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      new Set(v.files.map((f) => f.context.file_id)).size !== v.files.length ||
      v.files.some(
        (f) =>
          JSON.stringify(f.context.scope) !== JSON.stringify(v.scope) ||
          f.context.observation.trip_revision !== v.trip_revision
      )
    )
      ctx.addIssue({ code: 'custom', message: 'File view scope or observation changed.' });
    if (bytes(v) > 8388608) ctx.addIssue({ code: 'custom', message: 'File view exceeds8MiB.' });
  });
export type FileListView = z.infer<typeof fileListView>;
