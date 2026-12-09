import { parseExpenseReviewOutcome } from '@family/backend/lib/costs/expenseReview';
import {
  parseExpenseReviewOriginal,
  type ExpenseReviewOriginal,
} from '@family/backend/lib/costs/expenseReviewClient';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandBlocks } from '../../db/originalCommandArchive';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { createOriginalStayIntentQueue } from './originalStayIntentQueue';

export const expenseReviewOriginalUrl = (p: ExpenseReviewOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/expense-reviews/${p.command.proposal_id}/original`;
const queue = createOriginalStayIntentQueue(
  parseExpenseReviewOriginal,
  expenseReviewOriginalUrl,
  'expense review'
);
export const expenseReviewQueue = {
  ...queue,
  async retain(...args: Parameters<typeof queue.retain>) {
    const [owner, original] = args;
    await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
      const meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      if (originalCommandBlocks(meta, original.command.operation_id)) throw expenseCommandFailure();
      await queue.retain(...args);
      owner.assertCurrent();
    });
  },
};
export function checkedExpenseReviewResult(raw: unknown, original: ExpenseReviewOriginal) {
  const p = parseExpenseReviewOriginal(original);
  return parseExpenseReviewOutcome(raw, p.command, p.proposal);
}
