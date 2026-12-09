import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parsePlanningGovernanceOriginal as parseOriginal,
  parsePlanningGovernanceOutcome,
  type PlanningGovernanceOriginal,
  type PlanningGovernanceOutcome,
} from '@family/backend/lib/costs/expensePlanningGovernance';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type { PlanningGovernanceOriginal } from '@family/backend/lib/costs/expensePlanningGovernance';
export const samePlanningGovernanceOutcome = (a: PlanningGovernanceOutcome, b: PlanningGovernanceOutcome) =>
  expenseIdentity({ ...a, current_scope: { ...a.current_scope, session_id: null } }) ===
  expenseIdentity({ ...b, current_scope: { ...b.current_scope, session_id: null } });
export const planningGovernanceFailure = () =>
  new FamilyApiError(
    409,
    'planning_governance_original',
    'The original planning proposal or decision has changed or is unavailable. Its saved request was preserved.'
  );
export function parsePlanningGovernanceOriginal(raw: unknown): PlanningGovernanceOriginal {
  try {
    return parseOriginal(raw);
  } catch {
    throw planningGovernanceFailure();
  }
}
export const planningGovernanceOriginalUrl = (p: PlanningGovernanceOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/planning-governance/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(
  parsePlanningGovernanceOriginal,
  planningGovernanceOriginalUrl,
  'planning proposal or decision'
);
// No unproved acknowledge/delete path is exposed for this protocol.
export const planningGovernanceQueue = { matches: queue.matches };
export function assertPlanningGovernanceOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parsePlanningGovernanceOriginal(raw),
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
    throw planningGovernanceFailure();
  return p;
}
export function checkedPlanningGovernanceOutcome(
  raw: unknown,
  original: PlanningGovernanceOriginal,
  currentScope?: ExpenseScope
): PlanningGovernanceOutcome {
  try {
    const result = parsePlanningGovernanceOutcome(raw, original);
    if (currentScope && expenseIdentity(result.current_scope) !== expenseIdentity(currentScope))
      throw planningGovernanceFailure();
    return result;
  } catch {
    throw planningGovernanceFailure();
  }
}
