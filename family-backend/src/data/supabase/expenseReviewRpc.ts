import type { ExpenseReviewPort } from '../../lib/costs/expenseReviewClient';
import { expenseRpc, type ExpenseRpc } from './expenseRpc';
/** Exact public wrappers only; actor/Family authority is never supplied outside the original scope. */
export function expenseReviewPort(call: ExpenseRpc = expenseRpc): ExpenseReviewPort {
  return {
    list: (trip) => call('get_family_expense_proposals_v1', { p_trip_id: trip }),
    detail: (trip, proposal) =>
      call('get_family_expense_proposal_v1', { p_trip_id: trip, p_proposal_id: proposal }),
    review: (command) => call('review_family_expense_command_v1', { p_command: command }),
    outcome: (command, cancel) =>
      call('get_family_expense_review_outcome_v1', { p_command: command, p_cancel: cancel }),
  };
}
