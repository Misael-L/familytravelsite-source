import {
  parseExpenseBundleOriginal,
  parseExpenseBundleOutcome,
  parseExpenseBundleReviewOutcome,
  type ExpenseBundleOriginal,
} from '@family/backend/lib/costs/expenseBundle';
import {
  parseExpenseBundleReviewOriginal,
  type ExpenseBundleReviewOriginal,
} from '@family/backend/lib/costs/expenseBundleClient';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { offlineSourceOwner } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandBlocks } from '../../db/originalCommandArchive';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type RetainedExpenseBundle = ExpenseBundleOriginal | ExpenseBundleReviewOriginal;
export const expenseBundleFailure = () =>
  new FamilyApiError(
    409,
    'expense_bundle_original',
    'Expense and receipt recovery changed or belongs to another context. Its original was preserved.'
  );
export function parseRetainedExpenseBundle(raw: unknown): RetainedExpenseBundle {
  return (raw as { format?: unknown } | null)?.format === 'family.expense-bundle-review-intent.v1'
    ? parseExpenseBundleReviewOriginal(raw)
    : parseExpenseBundleOriginal(raw);
}
export const expenseBundleOriginalUrl = (p: RetainedExpenseBundle) =>
  p.format === 'family.expense-bundle-intent.v1'
    ? `/trips/${p.command.scope.trip_id}/family/expense-bundles/${p.command.expense_id}/original`
    : `/trips/${p.command.scope.trip_id}/family/expense-bundle-reviews/${p.command.proposal_id}/original`;
const queue = createOriginalStayIntentQueue(
  parseRetainedExpenseBundle,
  expenseBundleOriginalUrl,
  'expense and receipt'
);
function owned(owner: OriginalStayOwner, raw: RetainedExpenseBundle, native: number) {
  owner.assertCurrent();
  const p = parseRetainedExpenseBundle(raw),
    db = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !db ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    db.source !== new URL(p.source_url).origin ||
    expenseIdentity({ user_id: db.user_id, person_id: db.person_id, family_id: db.family_id }) !==
      expenseIdentity({ user_id: s.user_id, person_id: s.person_id, family_id: s.family_id })
  )
    throw expenseBundleFailure();
  return p;
}
/** Retention only. There is deliberately no unproved acknowledgement-delete operation. */
export const expenseBundleQueue = {
  matches: queue.matches,
  async inspect(owner: OriginalStayOwner, raw: RetainedExpenseBundle, native: number) {
    return queue.inspect(owner, owned(owner, raw, native), native);
  },
  async park(
    owner: OriginalStayOwner,
    raw: RetainedExpenseBundle,
    native: number,
    ...rest: Parameters<typeof queue.park> extends [unknown, unknown, unknown, ...infer R] ? R : never
  ) {
    return queue.park(owner, owned(owner, raw, native), native, ...rest);
  },
  async retain(owner: OriginalStayOwner, raw: RetainedExpenseBundle, native: number) {
    const original = owned(owner, raw, native);
    await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
      owner.assertCurrent();
      const meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      if (originalCommandBlocks(meta, original.command.operation_id)) throw expenseBundleFailure();
      await queue.retain(owner, original, native);
      owner.assertCurrent();
    });
  },
};
export function checkedExpenseBundleResult(raw: unknown, original: RetainedExpenseBundle) {
  const p = parseRetainedExpenseBundle(original);
  return p.format === 'family.expense-bundle-intent.v1'
    ? parseExpenseBundleOutcome(raw, p.command)
    : parseExpenseBundleReviewOutcome(raw, p.command, p.proposal);
}
