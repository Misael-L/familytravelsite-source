import { parseExpenseSnapshot, type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import sql from '../../../family-backend/tests/expenseSnapshotFixture.json';
import type { CompleteTripV5Data } from '../../src/integrations/family/completeTripV5';
import { completeId } from './familyCompleteTrip';
import { coherentTripCapture, coherentTripData } from './familyCompleteTripV4';
export function exactTripData(large = false): CompleteTripV5Data {
  const base = coherentTripData(),
    s = base.core.planner.scope;
  const expenses = structuredClone(sql.snapshot) as ExpenseSnapshot;
  expenses.scope = { ...s, version: 1, layer: 'published', session_id: completeId(888) };
  expenses.trip_revision = base.core.trip_revision;
  for (const e of expenses.entries) e.state.trip_id = s.trip_id;
  if (!large) {
    expenses.entries.splice(1);
    expenses.counts = { expenses: 1, shares: 2, payers: 0, items: 1, item_participants: 2 };
  }
  const { expenses: _e, shares: _s, payers: _p, ...companions } = base.companions;
  return { ...base, companions, expenses: parseExpenseSnapshot(expenses) };
}
export function exactTripCapture(large = false) {
  return { ...coherentTripCapture(), data: exactTripData(large) };
}
