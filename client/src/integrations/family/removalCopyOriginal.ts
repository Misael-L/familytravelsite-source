import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseRemovalCopyOriginal as parseOriginal,
  type RemovalCopyOriginal,
} from '@family/backend/lib/costs/removalCopy';
import {
  parseRemovalCopyRecoveryOutcome,
  type RemovalCopyRecoveryOutcome,
} from '@family/backend/lib/costs/removalCopyCancellation';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type { RemovalCopyOriginal } from '@family/backend/lib/costs/removalCopy';
export const sameRemovalCopyOutcome = (a: RemovalCopyRecoveryOutcome, b: RemovalCopyRecoveryOutcome) =>
  expenseIdentity({ ...a, current_scope: { ...a.current_scope, session_id: null } }) ===
  expenseIdentity({ ...b, current_scope: { ...b.current_scope, session_id: null } });
export const removalCopyFailure = () =>
  new FamilyApiError(
    409,
    'removal_copy_original',
    'The original trip copy changed or is unavailable. Its saved request was preserved.'
  );
export function parseRemovalCopyOriginal(raw: unknown): RemovalCopyOriginal {
  try {
    return parseOriginal(raw);
  } catch {
    throw removalCopyFailure();
  }
}
export const removalCopyOriginalUrl = (p: RemovalCopyOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/removal-copies/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseRemovalCopyOriginal, removalCopyOriginalUrl, 'trip copy');
// No unproved acknowledge/delete path is exposed for this protocol.
export const removalCopyQueue = { matches: queue.matches };
export function assertRemovalCopyOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseRemovalCopyOriginal(raw),
    db = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !db ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    db.source !== p.source_url ||
    db.user_id !== s.user_id ||
    db.person_id !== s.person_id ||
    db.family_id !== s.family_id
  )
    throw removalCopyFailure();
  return p;
}
export function checkedRemovalCopyOutcome(
  raw: unknown,
  original: RemovalCopyOriginal,
  currentScope?: ExpenseScope
): RemovalCopyRecoveryOutcome {
  try {
    const result = parseRemovalCopyRecoveryOutcome(raw, original);
    if (currentScope && expenseIdentity(result.current_scope) !== expenseIdentity(currentScope))
      throw removalCopyFailure();
    return result;
  } catch {
    throw removalCopyFailure();
  }
}
