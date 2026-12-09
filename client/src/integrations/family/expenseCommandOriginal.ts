import { parseExpenseOriginal, type ExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import {
  expenseIdentity,
  parseExpenseOutcome,
  type ExpenseOutcome,
} from '@family/backend/lib/costs/expenseContract';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandBlocks } from '../../db/originalCommandArchive';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue } from './originalStayIntentQueue';
export const expenseOriginalUrl = (p: ExpenseOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/expense-commands/${p.command.expense_id}/original`;
const originalQueue = createOriginalStayIntentQueue(parseExpenseOriginal, expenseOriginalUrl, 'expense');
export const expenseCommandQueue = {
  ...originalQueue,
  retain: async (...args: Parameters<typeof originalQueue.retain>) => {
    const [owner, original] = args;
    await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
      const meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      if (originalCommandBlocks(meta, original.command.operation_id)) throw expenseCommandFailure();
      await originalQueue.retain(...args);
      owner.assertCurrent();
    });
  },
};
export const expenseCommandFailure = (
  message = 'The original expense context ended. Its retained command was preserved.'
) => new FamilyApiError(409, 'expense_command_original', message);
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Check the complete original/acceptance again at the local queue/read boundary. */
export function checkedExpenseResult(raw: unknown, original: ExpenseOriginal): ExpenseOutcome {
  const p = parseExpenseOriginal(original),
    c = p.command,
    o = parseExpenseOutcome(raw),
    a = o.acknowledgement;
  if (
    o.operation_id !== c.operation_id ||
    o.expense_id !== c.expense_id ||
    expenseIdentity({ ...o.current_scope, session_id: c.scope.session_id }) !== expenseIdentity(c.scope) ||
    (a &&
      (a.action !== c.action ||
        a.trip_id !== c.scope.trip_id ||
        a.trip_revision_before !== c.observation.trip_revision ||
        a.expense_revision_before !== c.observation.expense_revision ||
        (c.publication === 'direct') !== (a.proposal_id === null)))
  )
    throw expenseCommandFailure('The expense result does not certify this original.');
  return freeze(o);
}
