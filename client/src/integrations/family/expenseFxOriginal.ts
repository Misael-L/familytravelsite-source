import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseExpenseFxOriginal,
  parseExpenseFxOutcome,
  type ExpenseFxOriginal,
} from '@family/backend/lib/costs/expenseFxCommand';
import {
  parseExpenseFxDeleteOriginal,
  parseExpenseFxDeleteOutcome,
  type ExpenseFxDeleteOriginal,
} from '@family/backend/lib/costs/expenseFxDelete';
import {
  parseExpenseFxReviewOriginal,
  parseExpenseFxReviewerOutcome,
  type ExpenseFxReviewOriginal,
} from '@family/backend/lib/costs/expenseFxReview';
import { offlineSourceOwner } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandBlocks,
  type OriginalCommandDomain,
} from '../../db/originalCommandArchive';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type RetainedExpenseFx = ExpenseFxOriginal | ExpenseFxDeleteOriginal | ExpenseFxReviewOriginal;
export const expenseFxFailure = () =>
  new FamilyApiError(
    409,
    'expense_fx_original',
    'FX recovery changed or belongs to another context. Its original was preserved.'
  );
export function parseRetainedExpenseFx(raw: unknown): RetainedExpenseFx {
  switch ((raw as { format?: unknown } | null)?.format) {
    case 'family.expense-fx-intent.v1':
      return parseExpenseFxOriginal(raw);
    case 'family.expense-fx-delete-intent.v1':
      return parseExpenseFxDeleteOriginal(raw);
    case 'family.expense-fx-review-intent.v1':
    case 'family.expense-fx-delete-review-intent.v1':
      return parseExpenseFxReviewOriginal(raw);
    default:
      throw expenseFxFailure();
  }
}
export const expenseFxReviewOriginal = (p: RetainedExpenseFx): p is ExpenseFxReviewOriginal =>
  p.format === 'family.expense-fx-review-intent.v1' || p.format === 'family.expense-fx-delete-review-intent.v1';
export function expenseFxOriginalDomain(p: RetainedExpenseFx): OriginalCommandDomain {
  switch (p.format) {
    case 'family.expense-fx-intent.v1':
      return 'expense_fx_commands';
    case 'family.expense-fx-delete-intent.v1':
      return 'expense_fx_deletions';
    case 'family.expense-fx-review-intent.v1':
      return 'expense_fx_reviews';
    case 'family.expense-fx-delete-review-intent.v1':
      return 'expense_fx_delete_reviews';
  }
}
export const expenseFxOriginalUrl = (p: RetainedExpenseFx) =>
  `/trips/${p.command.scope.trip_id}/family/${expenseFxOriginalDomain(p).replace(/_/g, '-')}/${expenseFxReviewOriginal(p) ? p.command.proposal_id : p.command.expense_id}/original`;
const queue = createOriginalStayIntentQueue(parseRetainedExpenseFx, expenseFxOriginalUrl, 'FX');
export function assertExpenseFxOriginalOwner(owner: OriginalStayOwner, raw: RetainedExpenseFx, native: number) {
  owner.assertCurrent();
  const p = parseRetainedExpenseFx(raw),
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
    throw expenseFxFailure();
  return p;
}
/** Retention only: terminal deletion requires an independently validated archive proof. */
export const expenseFxQueue = {
  matches: queue.matches,
  async inspect(owner: OriginalStayOwner, raw: RetainedExpenseFx, native: number) {
    return queue.inspect(owner, assertExpenseFxOriginalOwner(owner, raw, native), native);
  },
  async park(
    owner: OriginalStayOwner,
    raw: RetainedExpenseFx,
    native: number,
    ...rest: Parameters<typeof queue.park> extends [unknown, unknown, unknown, ...infer R] ? R : never
  ) {
    return queue.park(owner, assertExpenseFxOriginalOwner(owner, raw, native), native, ...rest);
  },
  async retain(owner: OriginalStayOwner, raw: RetainedExpenseFx, native: number) {
    const original = assertExpenseFxOriginalOwner(owner, raw, native);
    await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
      owner.assertCurrent();
      const meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      if (originalCommandBlocks(meta, original.command.operation_id)) throw expenseFxFailure();
      await queue.retain(owner, original, native);
      owner.assertCurrent();
    });
  },
};
export function checkedExpenseFxResult(raw: unknown, original: RetainedExpenseFx) {
  const p = parseRetainedExpenseFx(original);
  if (p.format === 'family.expense-fx-intent.v1') return parseExpenseFxOutcome(raw, p.command);
  if (p.format === 'family.expense-fx-delete-intent.v1') return parseExpenseFxDeleteOutcome(raw, p.command);
  return parseExpenseFxReviewerOutcome(raw, p.command, p.proposal);
}
