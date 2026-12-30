import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import {
  parseGuestCopyOutcome,
  parseGuestCopyOriginal as parseOriginal,
  type GuestCopyOriginal,
  type GuestCopyOutcome,
} from './guestCopyContract';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type { GuestCopyOriginal } from './guestCopyContract';
export const sameGuestCopyOutcome = (a: GuestCopyOutcome, b: GuestCopyOutcome) =>
  expenseIdentity({ ...a, current_scope: { ...a.current_scope, session_id: null } }) ===
  expenseIdentity({ ...b, current_scope: { ...b.current_scope, session_id: null } });
export const guestCopyFailure = () =>
  new FamilyApiError(
    409,
    'guest_copy_original',
    'The original trip copy changed or is unavailable. Its saved request was preserved.'
  );
export function parseGuestCopyOriginal(raw: unknown): GuestCopyOriginal {
  try {
    return parseOriginal(raw);
  } catch {
    throw guestCopyFailure();
  }
}
export const guestCopyOriginalUrl = (p: GuestCopyOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/guest-copies/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseGuestCopyOriginal, guestCopyOriginalUrl, 'trip copy');
// No unproved acknowledge/delete path is exposed for this protocol.
export const guestCopyQueue = { matches: queue.matches };
export function assertGuestCopyOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseGuestCopyOriginal(raw),
    db = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !db ||
    !Number.isSafeInteger(native) ||
    native <= 0 ||
    db.source !== p.source_url ||
    db.user_id !== s.user_id ||
    db.person_id !== s.person_id ||
    db.family_id !== s.family_id
  )
    throw guestCopyFailure();
  return p;
}
export function checkedGuestCopyOutcome(
  raw: unknown,
  original: GuestCopyOriginal,
  currentScope?: ExpenseScope
): GuestCopyOutcome {
  try {
    const result = parseGuestCopyOutcome(raw, original);
    if (currentScope && expenseIdentity(result.current_scope) !== expenseIdentity(currentScope))
      throw guestCopyFailure();
    return result;
  } catch {
    throw guestCopyFailure();
  }
}
