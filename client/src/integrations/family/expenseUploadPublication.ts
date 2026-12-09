import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import { expenseBundleFailure } from './expenseBundleOriginal';
import type { ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { fileWorkspace } from './fileWorkspaceContract';
/** The complete current financial and Files read must agree. Historical upload
 * registration is accounted for even after an independent Trash/purge, while
 * current associations and unresolved proposals still require active bytes. */
export function confirmExpenseUploadPublication(
  selection: ExpenseUploadBinding,
  raw: unknown,
  rawFinancial: unknown,
  { scope, minimumRevision, outcome }: { scope: ExpenseScope; minimumRevision: number; outcome: string }
) {
  const files = fileWorkspace.parse(raw),
    financial = parseExpenseReceiptSnapshot(rawFinancial);
  if (
    expenseIdentity(files.scope) !== expenseIdentity(scope) ||
    expenseIdentity(financial.scope) !== expenseIdentity(scope) ||
    files.trip_revision !== financial.trip_revision ||
    files.trip_revision < minimumRevision
  )
    throw expenseBundleFailure();
  for (const upload of selection.files) {
    const id = upload.result?.fileId,
      active = files.active.files.find((f) => f.context.file_id === id)?.context;
    const lifecycle = [...files.lifecycle.files, ...files.trash.files].find((f) => f.file_id === id);
    const required = outcome === 'proposed' || financial.receipts.some((r) => r.file_id === id);
    requireActiveFile(required, active, lifecycle);
    const state = active?.state ?? lifecycle?.state.file;
    if (state) assertOriginalDescriptor(upload, state, scope);
  }
}

function requireActiveFile(
  required: boolean,
  active: ReturnType<typeof fileWorkspace.parse>['active']['files'][number]['context'] | undefined,
  lifecycle: ReturnType<typeof fileWorkspace.parse>['lifecycle']['files'][number] | undefined
) {
  if (
    required &&
    (!active ||
      !lifecycle ||
      lifecycle.state.phase !== 'active' ||
      !lifecycle.state.object_registered ||
      lifecycle.state.purge_started ||
      lifecycle.state.cleanup?.delete_armed)
  )
    throw expenseBundleFailure();
}
function assertOriginalDescriptor(
  upload: ExpenseUploadBinding['files'][number],
  state:
    | NonNullable<ReturnType<typeof fileWorkspace.parse>['lifecycle']['files'][number]['state']['file']>
    | ReturnType<typeof fileWorkspace.parse>['active']['files'][number]['context']['state'],
  scope: ExpenseScope
) {
  if (
    state.storage_path !== upload.original.storagePath ||
    state.original_name !== upload.original.originalName ||
    state.mime_type !== upload.original.mimeType ||
    state.size_bytes !== upload.original.sizeBytes ||
    state.uploaded_by !== scope.person_id
  )
    throw expenseBundleFailure();
}
