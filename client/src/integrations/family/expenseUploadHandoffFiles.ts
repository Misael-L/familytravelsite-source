import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import { expenseBundleFailure as failure } from './expenseBundleOriginal';
import type { ExpenseUploadBinding } from './expenseUploadSelectionContract';
import type { FileWorkspace } from './fileWorkspaceContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
function registeredDescriptor(
  upload: FamilyFileUploadRow,
  active: FileWorkspace['active']['files'][number]['context']
) {
  return (
    active.state.storage_path === upload.result?.storagePath &&
    active.state.storage_path === upload.original.storagePath &&
    active.state.original_name === upload.original.originalName &&
    active.state.mime_type === upload.original.mimeType &&
    active.state.size_bytes === upload.original.sizeBytes &&
    active.state.uploaded_by === upload.owner.person_id
  );
}
export function assertExpenseUploadHandoffFiles(
  selection: ExpenseUploadBinding,
  files: FileWorkspace,
  context: {
    scope: ExpenseScope;
    observation: { trip_revision: number };
    receipt_files: { file_id: string; state_sha256: string }[];
  },
  scope: ExpenseScope
) {
  if (
    !same(files.scope, scope) ||
    !same(context.scope, scope) ||
    files.trip_revision !== context.observation.trip_revision
  )
    throw failure();
  for (const upload of selection.files) {
    const id = upload.result?.fileId;
    const active = files.active.files.find((f) => f.context.file_id === id)?.context;
    const lifecycle = files.lifecycle.files.find((f) => f.file_id === id);
    const receipt = context.receipt_files.find((f) => f.file_id === id);
    if (!active || !lifecycle || !receipt) throw failure();
    if (
      lifecycle.observation.state_sha256 !== receipt.state_sha256 ||
      lifecycle.state.phase !== 'active' ||
      !lifecycle.state.object_registered ||
      lifecycle.state.purge_started ||
      lifecycle.state.cleanup?.delete_armed ||
      !registeredDescriptor(upload, active)
    )
      throw failure();
  }
}
