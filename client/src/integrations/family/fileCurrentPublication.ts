import type { TripFile } from '../../types';
import { checkedFileContext, matchesNativeFile } from './fileCommandOriginal';
import type { FileCommandContext } from './fileCommandV2Contract';
import { fileSelectionCurrent, type FileSelectionCurrent } from './fileSelectionContract';
import { fileRecovery, type FileRecovery } from './fileWorkspaceContract';
import type { FileWorkspaceSnapshot } from './fileWorkspaceView';
import type { FamilyIdentityRegistry } from './identity';
export type CurrentFileRead = FileCommandContext | FileRecovery | FileSelectionCurrent;
export const isCurrentFileRead = (c: { format: string }): c is CurrentFileRead =>
  ['family.trip-file-context.v2', 'family.trip-file-recovery.v1', 'family.trip-file-selection-current.v1'].includes(
    c.format
  );
export function currentFileScope(c: CurrentFileRead) {
  return c.format === 'family.trip-file-recovery.v1'
    ? c.lifecycle.scope
    : c.format === 'family.trip-file-selection-current.v1'
      ? c.workspace.scope
      : c.scope;
}
export function currentFileRevision(c: CurrentFileRead) {
  return c.format === 'family.trip-file-recovery.v1'
    ? c.lifecycle.observation.trip_revision
    : c.format === 'family.trip-file-selection-current.v1'
      ? c.workspace.trip_revision
      : c.observation.trip_revision;
}
export function checkedCurrentFileRead(
  raw: CurrentFileRead,
  expected: { trip_id: string; family_id: string; person_id: string; user_id: string }
) {
  const c =
    raw.format === 'family.trip-file-context.v2'
      ? checkedFileContext(raw, expected)
      : raw.format === 'family.trip-file-recovery.v1'
        ? fileRecovery.parse(raw)
        : fileSelectionCurrent.parse(raw);
  const scope = currentFileScope(c);
  if (Object.entries(expected).some(([k, v]) => scope[k as keyof typeof scope] !== v))
    throw Error('File current view belongs to another actor or Trip.');
  return c;
}
export function assertFileCurrentPublication(
  c: CurrentFileRead,
  snapshot: FileWorkspaceSnapshot | null,
  {
    files,
    ids,
    revision,
    blocked,
  }: { files: TripFile[]; ids: FamilyIdentityRegistry; revision: number; blocked: () => Error }
) {
  if (revision < currentFileRevision(c)) throw blocked();
  if (c.format === 'family.trip-file-context.v2') {
    const file = files.find((f) => ids.uuid('file', f.id) === c.file_id) as
      (TripFile & { family_file_context?: FileCommandContext }) | undefined;
    if (
      !matchesNativeFile(c, file, ids) ||
      file?.family_file_context?.observation.file_sha256 !== c.observation.file_sha256
    )
      throw blocked();
    return;
  }
  if (!snapshot || snapshot.view.scope.trip_id !== currentFileScope(c).trip_id) throw blocked();
  for (const selected of c.format === 'family.trip-file-recovery.v1' ? [c.lifecycle] : c.selected) {
    if(selected.scope.session_id!==snapshot.view.scope.session_id)throw blocked();
    const current = [...snapshot.view.lifecycle.files, ...snapshot.view.trash.files].find(
      (f) => f.file_id === selected.file_id
    );
    if (selected.state.phase === 'purged') {
      if (current) throw blocked();
    } else if (!current || current.observation.state_sha256 !== selected.observation.state_sha256) throw blocked();
  }
}
