import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import type {
  ExpensePlanningDeleteAnyOriginal,
  ExpensePlanningDeleteOutcome,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
/** Synthetic full financial read; the typed reader independently checks every field/count. */
export function planningRemovalSnapshot(
  p: ExpensePlanningDeleteAnyOriginal,
  outcome: ExpensePlanningDeleteOutcome,
  scope: ExpenseScope
): ExpenseFxSnapshot {
  const c = p.format === 'family.expense-fx-delete-intent.v2' ? p.command.context : p.proposal.context,
    ack = outcome.acknowledgement;
  const present = !ack?.removed;
  const s = c.money.state;
  if (!s || !c.fx_state) throw Error('Synthetic source expense and FX required');
  return {
    format: 'family.expense-snapshot.v3',
    scope: { ...scope },
    trip_revision: ack?.trip_revision_after ?? c.money.observation.trip_revision,
    collection_revision: ack?.collection_revision_after ?? c.observation.expense_collection_revision,
    trip_currency_code: c.fx_state.target.currency_code,
    complete: true,
    admission: { commands: false, native_controls: false },
    counts: {
      expenses: present ? 1 : 0,
      fx_facts: present ? 1 : 0,
      receipts: present ? c.receipts.length : 0,
      shares: present ? s.shares.length : 0,
      payers: present ? s.payers.length : 0,
      items: present ? s.items.length : 0,
      item_participants: present ? s.items.reduce((n, i) => n + i.person_ids.length, 0) : 0,
    },
    entries: present
      ? [{ created_at: '2026-12-01T00:00:00.000000Z', state: structuredClone(s), fx: structuredClone(c.fx_state) }]
      : [],
    receipts: present ? structuredClone(c.receipts) : [],
  };
}
