import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseReceiptOriginal,
  parseReceiptOutcome,
  parseReceiptReviewOriginal,
  parseReceiptReviewOutcome,
  type ReceiptOriginal,
  type ReceiptReviewOriginal,
} from '@family/backend/lib/costs/receiptCommands';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandBlocks } from '../../db/originalCommandArchive';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue } from './originalStayIntentQueue';

export type RetainedReceipt = ReceiptOriginal | ReceiptReviewOriginal;
export const receiptFailure = () =>
  new FamilyApiError(
    409,
    'receipt_original',
    'Receipt recovery changed or belongs to another context. Its original was preserved.'
  );
export function parseRetainedReceipt(raw: unknown): RetainedReceipt {
  return (raw as { format?: unknown } | null)?.format === 'family.expense-receipt-review-intent.v1'
    ? parseReceiptReviewOriginal(raw)
    : parseReceiptOriginal(raw);
}
export const receiptOriginalUrl = (p: RetainedReceipt) =>
  p.format === 'family.expense-receipt-intent.v1'
    ? `/trips/${p.command.scope.trip_id}/family/receipt-commands/${p.command.expense_id}/original`
    : `/trips/${p.command.scope.trip_id}/family/receipt-reviews/${p.command.proposal_id}/original`;
const queue = createOriginalStayIntentQueue(parseRetainedReceipt, receiptOriginalUrl, 'receipt');
export const receiptQueue = {
  matches: queue.matches,
  inspect: queue.inspect,
  park: queue.park,
  async retain(...args: Parameters<typeof queue.retain>) {
    const [owner, original] = args;
    await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
      owner.assertCurrent();
      const meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      if (originalCommandBlocks(meta, original.command.operation_id)) throw receiptFailure();
      await queue.retain(...args);
      owner.assertCurrent();
    });
  },
};
/** A journal is not current permission: only the same original actor, allowing a successor session. */
export function checkedReceiptResult(raw: unknown, original: RetainedReceipt) {
  const p = parseRetainedReceipt(original),
    result =
      p.format === 'family.expense-receipt-intent.v1' ? parseReceiptOutcome(raw, p) : parseReceiptReviewOutcome(raw, p);
  if (
    expenseIdentity({ ...result.current_scope, session_id: p.command.scope.session_id }) !==
    expenseIdentity(p.command.scope)
  )
    throw receiptFailure();
  return result;
}
