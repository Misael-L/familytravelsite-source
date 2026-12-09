import type {
  ExpenseFxAuthorCommand,
  ExpenseFxAuthorHistoryRow,
} from '@family/backend/lib/costs/expenseFxAuthorCommand';
import type { ExpenseFxOriginal } from '@family/backend/lib/costs/expenseFxCommand';
import type { ExpenseFxDeleteOriginal } from '@family/backend/lib/costs/expenseFxDelete';
import { expenseFxFailure, parseRetainedExpenseFx } from './expenseFxOriginal';
export type ExpenseFxAuthorSelection = Readonly<{
  row: ExpenseFxAuthorHistoryRow;
  original: ExpenseFxOriginal | ExpenseFxDeleteOriginal;
}>;
/** Wrap only an authenticated, hash-bound original. Preserve the historical scope and every money byte. */
export function createExpenseFxAuthorSelection(
  row: ExpenseFxAuthorHistoryRow,
  proof: ExpenseFxAuthorCommand,
  source: string
): ExpenseFxAuthorSelection {
  const command = proof.command;
  if (
    proof.proposal_id !== row.proposal_id ||
    proof.command_sha256 !== row.command_sha256 ||
    command.expense_id !== row.expense_id ||
    (command.format === 'family.expense-fx-delete.v1' ? 'delete' : command.action) !== row.action ||
    new URL(source).origin !== source
  )
    throw expenseFxFailure();
  const original = parseRetainedExpenseFx({
    format:
      command.format === 'family.expense-fx-delete.v1'
        ? 'family.expense-fx-delete-intent.v1'
        : 'family.expense-fx-intent.v1',
    source_url: source,
    command,
  });
  if ('proposal' in original) throw expenseFxFailure();
  return Object.freeze({ row, original });
}
