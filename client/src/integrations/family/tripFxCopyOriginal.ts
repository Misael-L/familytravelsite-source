import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { TripFxCopyOutcome } from '@family/backend/lib/costs/expenseFxCopy';
import {
  checkedTripFxCopyOutcome as checkedOutcome,
  parseTripFxCopyOriginal as parseOriginal,
  type TripFxCopyOriginal,
} from '@family/backend/lib/costs/tripFxCopyClient';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export { sameTripFxCopyOutcome } from '@family/backend/lib/costs/tripFxCopyClient';
export type { TripFxCopyOriginal } from '@family/backend/lib/costs/tripFxCopyClient';
export const tripFxCopyFailure = () =>
  new FamilyApiError(
    409,
    'trip_fx_copy_original',
    'The original trip copy changed or is unavailable. Its saved request was preserved.'
  );
export function parseTripFxCopyOriginal(raw: unknown): TripFxCopyOriginal {
  try {
    return parseOriginal(raw);
  } catch {
    throw tripFxCopyFailure();
  }
}
export const tripFxCopyOriginalUrl = (p: TripFxCopyOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/trip-fx-copies/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseTripFxCopyOriginal, tripFxCopyOriginalUrl, 'trip copy');
// No unproved acknowledge/delete path is exposed for this protocol.
export const tripFxCopyQueue = { matches: queue.matches };
export function assertTripFxCopyOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseTripFxCopyOriginal(raw),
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
    throw tripFxCopyFailure();
  return p;
}
export function checkedTripFxCopyOutcome(
  raw: unknown,
  original: TripFxCopyOriginal,
  currentScope?: ExpenseScope
): TripFxCopyOutcome {
  try {
    return checkedOutcome(raw, original, currentScope);
  } catch {
    throw tripFxCopyFailure();
  }
}
