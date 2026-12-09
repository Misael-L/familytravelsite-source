import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parseTripPlanningCopyOriginal as parseOriginal,
  type TripPlanningCopyOriginal,
} from '@family/backend/lib/costs/tripPlanningCopy';
import {
  parseTripPlanningCopyRecoveryOutcome,
  type TripPlanningCopyRecoveryOutcome,
} from '@family/backend/lib/costs/tripPlanningCopyCancellation';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type { TripPlanningCopyOriginal } from '@family/backend/lib/costs/tripPlanningCopy';
export const sameTripPlanningCopyOutcome = (a: TripPlanningCopyRecoveryOutcome, b: TripPlanningCopyRecoveryOutcome) =>
  expenseIdentity({ ...a, current_scope: { ...a.current_scope, session_id: null } }) ===
  expenseIdentity({ ...b, current_scope: { ...b.current_scope, session_id: null } });
export const tripPlanningCopyFailure = () =>
  new FamilyApiError(
    409,
    'trip_planning_copy_original',
    'The original trip copy changed or is unavailable. Its saved request was preserved.'
  );
export function parseTripPlanningCopyOriginal(raw: unknown): TripPlanningCopyOriginal {
  try {
    return parseOriginal(raw);
  } catch {
    throw tripPlanningCopyFailure();
  }
}
export const tripPlanningCopyOriginalUrl = (p: TripPlanningCopyOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/trip-planning-copies/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseTripPlanningCopyOriginal, tripPlanningCopyOriginalUrl, 'trip copy');
// No unproved acknowledge/delete path is exposed for this protocol.
export const tripPlanningCopyQueue = { matches: queue.matches };
export function assertTripPlanningCopyOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseTripPlanningCopyOriginal(raw),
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
    throw tripPlanningCopyFailure();
  return p;
}
export function checkedTripPlanningCopyOutcome(
  raw: unknown,
  original: TripPlanningCopyOriginal,
  currentScope?: ExpenseScope
): TripPlanningCopyRecoveryOutcome {
  try {
    const result = parseTripPlanningCopyRecoveryOutcome(raw, original);
    if (currentScope && expenseIdentity(result.current_scope) !== expenseIdentity(currentScope))
      throw tripPlanningCopyFailure();
    return result;
  } catch {
    throw tripPlanningCopyFailure();
  }
}
