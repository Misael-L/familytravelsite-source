import { z } from 'zod';
import type { TripFile } from '../../types';
import { FamilyApiError } from './errors';
import { fileCommand, fileCommandContext, type FileCommandContext } from './fileCommandV2Contract';
import { executeFileCommand, readFileCommandOutcome } from './fileCommandV2Rpc';
import type { FamilyIdentityRegistry } from './identity';
import { createOriginalStayIntentQueue } from './originalStayIntentQueue';

export const fileOriginal = z
  .object({
    format: z.literal('family.trip-file-intent.v2'),
    source_url: z
      .string()
      .url()
      .refine((v) => {
        try {
          const u = new URL(v);
          return (
            ['http:', 'https:'].includes(u.protocol) &&
            !u.username &&
            !u.password &&
            u.pathname === '/' &&
            !u.search &&
            !u.hash
          );
        } catch {
          return false;
        }
      }),
    file_name: z.string().max(180),
    command: fileCommand,
  })
  .strict();
export type FileOriginal = z.infer<typeof fileOriginal>;
export const fileOriginalUrl = (p: FileOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/file-commands/${p.command.file_id}/original`;
export const fileCommandQueue = createOriginalStayIntentQueue(fileOriginal.parse, fileOriginalUrl, 'file');
export function fileFailure(
  message = 'The original file change context ended. Its retained command was preserved.'
): FamilyApiError {
  return new FamilyApiError(409, 'file_command_original', message);
}
function transportError(error: unknown): never {
  const code = (error as { code?: string })?.code;
  if (code === '42501')
    throw new FamilyApiError(
      403,
      'file_command_denied',
      'Current permission is required. The original file change remains retained.'
    );
  if (code === 'PT409')
    throw fileFailure('The observed file changed. Check or cancel the retained original before a fresh edit.');
  if (['22023', '22P02', '54000', '0A000'].includes(code ?? ''))
    throw new FamilyApiError(
      422,
      'file_command_refused',
      'The file change is unavailable. Its original remains retained.'
    );
  throw error;
}
export const fileCommandTransport = {
  execute: async (p: FileOriginal) => {
    try {
      return await executeFileCommand(p.command);
    } catch (e) {
      return transportError(e);
    }
  },
  outcome: async (p: FileOriginal, _scope: unknown, cancel = false) => {
    try {
      return await readFileCommandOutcome(p.command, cancel);
    } catch (e) {
      return transportError(e);
    }
  },
};
export function checkedFileContext(
  raw: unknown,
  expected: { trip_id: string; family_id: string; person_id: string; user_id: string }
): FileCommandContext {
  const c = fileCommandContext.parse(raw);
  if (Object.entries(expected).some(([k, v]) => c.scope[k as keyof typeof c.scope] !== v)) throw fileFailure();
  return c;
}
const sorted = (v: string[]) => v.slice().sort().join('|');
function matchesLinkedIdentities(
  ids: FamilyIdentityRegistry,
  kind: 'place' | 'reservation' | 'day',
  rendered: (number | null)[] | undefined,
  observed: string[]
) {
  return sorted((rendered ?? []).map((id) => ids.uuid(kind, id))) === sorted(observed);
}
/** Bind a rendered full-read file to the independent observed command context; never rebase an old UI edit. */
export function matchesNativeFile(
  c: FileCommandContext,
  f: TripFile | undefined,
  ids: FamilyIdentityRegistry
): boolean {
  if (!f) return false;
  const s = c.state;
  return (
    ids.uuid('file', f.id) === s.id &&
    ids.uuid('trip', f.trip_id) === s.trip_id &&
    f.filename === s.storage_path &&
    f.original_name === s.original_name &&
    f.mime_type === (s.mime_type ?? 'application/octet-stream') &&
    f.file_size === s.size_bytes &&
    Boolean(f.starred) === s.starred &&
    f.description === s.description &&
    f.deleted_at == null &&
    f.place_id == null &&
    f.reservation_id == null &&
    !f.linked_assignment_ids?.length &&
    matchesLinkedIdentities(
      ids,
      'place',
      f.linked_place_ids,
      s.links.filter((l) => l.kind === 'location').map((l) => l.target_id)
    ) &&
    matchesLinkedIdentities(
      ids,
      'reservation',
      f.linked_reservation_ids,
      s.links.filter((l) => l.kind === 'reservation').map((l) => l.target_id)
    ) &&
    matchesLinkedIdentities(
      ids,
      'day',
      f.family_linked_day_ids,
      s.links.filter((l) => l.kind === 'day').map((l) => l.target_id)
    )
  );
}
