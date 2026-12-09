import { parseExpenseBundleOriginal } from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseBundleUploadQuery } from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseDesired,
  parseExpenseScope,
} from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxOriginal } from '@family/backend/lib/costs/expenseFxCommand';
import { parseExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import { sameExpenseFxRate } from '@family/backend/lib/costs/expenseFxSnapshot';
import type { ExpenseUploadSelection, ExpenseUploadSelectionRow } from '../../db/expenseUploadSelectionRows';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import { sourceOwner } from '../../db/sourceDatabase';
import { FamilyApiError } from './errors';
import { FILE_UPLOAD_MAX_ORIGINALS } from './tripFileUploadRowContract';
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
export function requireValue(ok: unknown): asserts ok {
  if (!ok)
    throw new FamilyApiError(
      409,
      'expense_upload_selection',
      'The retained receipt selection is unsupported or changed. Its originals remain preserved.'
    );
}
export function fields(raw: unknown, names: string): Record<string, unknown> {
  requireValue(raw && typeof raw === 'object' && !Array.isArray(raw));
  requireValue(
    Object.keys(raw as object)
      .sort()
      .join(',') === names.split(' ').sort().join(',')
  );
  return raw as Record<string, unknown>;
}
export function parseExpenseUploadSelection(raw: unknown): ExpenseUploadSelection {
  const p = fields(
    raw,
    'format selection_id source_url scope expense_id publication targets currency_minor_unit desired uploads' +
      ((raw as { format?: unknown } | null)?.format === 'family.expense-upload-selection.v2' ? ' fx_selection' : '')
  );
  requireValue(
    ['family.expense-upload-selection.v1', 'family.expense-upload-selection.v2'].includes(p.format as string)
  );
  expenseId(p.selection_id);
  const scope = parseExpenseScope(p.scope),
    targets = fields(p.targets, 'currency_code reservation_id');
  parseExpenseBundleUploadQuery({
    trip_id: scope.trip_id,
    expense_id: p.expense_id,
    ...targets,
    publication: p.publication,
  });
  const url = new URL(p.source_url as string);
  requireValue(
    url.origin === p.source_url &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
  );
  requireValue(
    Number.isSafeInteger(p.currency_minor_unit) &&
      (p.currency_minor_unit as number) >= 0 &&
      (p.currency_minor_unit as number) <= 6
  );
  const desired = parseExactExpenseDesired(p.desired, p.currency_minor_unit as number);
  requireValue(desired.currency_code === targets.currency_code && desired.reservation_id === targets.reservation_id);
  if (p.format === 'family.expense-upload-selection.v2') {
    const fx = parseExpenseFxSelection(p.fx_selection);
    requireValue(fx.mode === 'replace');
    requireValue(
      fx.source.currency_code === desired.currency_code &&
        fx.source.minor_unit === p.currency_minor_unit &&
        sameExpenseFxRate(fx.rate, desired.exchange_rate)
    );
  }
  requireValue(Array.isArray(p.uploads) && p.uploads.length > 0 && p.uploads.length <= FILE_UPLOAD_MAX_ORIGINALS);
  const ids = [p.selection_id as string, p.expense_id as string],
    requests: string[] = [];
  for (const value of p.uploads as unknown[]) {
    const r = fields(value, 'id requestId originalKey');
    ids.push(expenseId(r.id));
    requests.push(expenseId(r.requestId));
    requireValue(typeof r.originalKey === 'string' && /^[a-f0-9]{64}$/.test(r.originalKey));
  }
  requireValue(new Set(ids).size === ids.length && new Set(requests).size === requests.length);
  requireValue(new TextEncoder().encode(JSON.stringify(p)).length <= 262144);
  return structuredClone({ ...p, scope, desired }) as ExpenseUploadSelection;
}

export type ExpenseUploadBinding = { row: ExpenseUploadSelectionRow; files: FamilyFileUploadRow[] };
export function parseExpenseUploadSelectionRow(raw: unknown): ExpenseUploadSelectionRow {
  const row = fields(raw, 'id tripId expenseId owner createdAt original originalKey');
  const p = parseExpenseUploadSelection(row.original),
    owner = sourceOwner(row.owner);
  requireValue(
    p.source_url === owner.source &&
      p.scope.user_id === owner.user_id &&
      p.scope.person_id === owner.person_id &&
      p.scope.family_id === owner.family_id &&
      p.selection_id === row.id &&
      p.scope.trip_id === row.tripId &&
      p.expense_id === row.expenseId &&
      Number.isSafeInteger(row.createdAt) &&
      (row.createdAt as number) > 0 &&
      typeof row.originalKey === 'string' &&
      /^[a-f0-9]{64}$/.test(row.originalKey)
  );
  return structuredClone(raw) as ExpenseUploadSelectionRow;
}
export function expenseUploadMetadata(row: FamilyFileUploadRow) {
  requireValue(row?.original?.blob instanceof Blob);
  return {
    ...row,
    original: { ...row.original, blob: { size: row.original.blob.size, type: row.original.blob.type } },
  };
}
export function expenseUploadFileIds(selection: ExpenseUploadBinding) {
  return selection.files
    .map((f) => {
      requireValue(f.result && f.state !== 'retained');
      return f.result.fileId;
    })
    .sort();
}
export function bindExpenseUploadSelection(selection: ExpenseUploadBinding, raw: unknown) {
  const original = parseExpenseBundleOriginal(raw),
    p = original.command,
    s = parseExpenseUploadSelectionRow(selection.row).original;
  requireValue(s.format === 'family.expense-upload-selection.v1'); // FX drafts cannot bind to a legacy bundle.
  bindUploadChildren(selection);
  requireValue(
    original.source_url === s.source_url &&
      p.operation_id === s.selection_id &&
      p.expense_id === s.expense_id &&
      same({ ...p.scope, session_id: s.scope.session_id }, s.scope) &&
      p.publication === s.publication &&
      same(p.targets, s.targets) &&
      same(p.desired, s.desired) &&
      p.observation.currency_minor_unit === s.currency_minor_unit &&
      same(
        p.receipt_files.map((f) => f.file_id),
        expenseUploadFileIds(selection)
      )
  );
  return original;
}

function bindUploadChildren(selection: ExpenseUploadBinding) {
  const s = parseExpenseUploadSelectionRow(selection.row).original;
  requireValue(selection.files.length === s.uploads.length);
  for (const [index, ref] of s.uploads.entries()) {
    const file = selection.files[index];
    requireValue(
      file &&
        file.id === ref.id &&
        file.requestId === ref.requestId &&
        file.originalKey === ref.originalKey &&
        file.tripId === s.scope.trip_id &&
        same(file.owner, selection.row.owner)
    );
  }
}
/** A v2 parent binds only a canonical FX create original, never a legacy bundle
 * or a replacement. A successor may preserve its earlier author session. */
export function bindExpenseFxUploadSelection(selection: ExpenseUploadBinding, raw: unknown) {
  const original = parseExpenseFxOriginal(raw),
    p = original.command,
    s = parseExpenseUploadSelectionRow(selection.row).original;
  requireValue(s.format === 'family.expense-upload-selection.v2');
  bindUploadChildren(selection);
  requireValue(
    original.source_url === s.source_url &&
      p.operation_id === s.selection_id &&
      p.expense_id === s.expense_id &&
      p.action === 'create' &&
      p.context.money.state === null &&
      same({ ...p.scope, session_id: s.scope.session_id }, s.scope) &&
      p.publication === s.publication &&
      same(p.context.money.targets, s.targets) &&
      same(p.context.desired, s.desired) &&
      same(p.context.selection, s.fx_selection) &&
      p.context.money.observation.currency_minor_unit === s.currency_minor_unit &&
      same(
        p.context.receipt_files.map((f) => f.file_id),
        expenseUploadFileIds(selection)
      )
  );
  return original;
}
