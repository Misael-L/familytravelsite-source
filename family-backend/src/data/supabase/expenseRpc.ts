import {
  expenseId,
  expenseIdentity,
  parseExpenseCommand,
  type ExpenseCommand,
} from '../../lib/costs/expenseContract';
import { parseExpenseReview, type ExpenseReview } from '../../lib/costs/expenseReview';
import type { ExpenseCommandPort } from '../../lib/costs/expenseCommandClient';
import { getSupabaseBrowserClient } from './client';
import { getSupabaseUrl } from './env';
import { captureFamilyOperation } from './operationContext';
import { stayAuthIdentity, type StayAuthIdentity } from './stayRpc';

export type ExpenseRpcArgs = {
  get_family_expense_command_context_v1: {
    p_trip_id: string;
    p_expense_id: string;
    p_currency_code: string;
    p_reservation_id: string | null;
  };
  save_family_expense_command_v1: { p_command: ExpenseCommand };
  get_family_expense_command_outcome_v1: { p_command: ExpenseCommand; p_cancel: boolean };
  review_family_expense_command_v1: { p_command: ExpenseReview };
  get_family_expense_review_outcome_v1: { p_command: ExpenseReview; p_cancel: boolean };
  get_family_expense_proposals_v1: { p_trip_id: string };
  get_family_expense_proposal_v1: { p_trip_id: string; p_proposal_id: string };
  get_family_expense_snapshot_v1: { p_trip_id: string };
};
export type ExpenseRpc = <N extends keyof ExpenseRpcArgs>(
  name: N,
  args: ExpenseRpcArgs[N]
) => Promise<unknown>;
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid exact expense RPC request');
}
function fields(value: unknown, keys: string) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value));
  const p = value as Record<string, unknown>;
  requireValue(Object.keys(p).sort().join(',') === keys);
  return p;
}
function request(name: keyof ExpenseRpcArgs, value: unknown) {
  let p: Record<string, unknown>;
  switch (name) {
    case 'save_family_expense_command_v1':
      p = fields(value, 'p_command');
      p = { p_command: parseExpenseCommand(p.p_command) };
      break;
    case 'get_family_expense_command_outcome_v1':
      p = fields(value, 'p_cancel,p_command');
      requireValue(typeof p.p_cancel === 'boolean');
      p = { p_command: parseExpenseCommand(p.p_command), p_cancel: p.p_cancel };
      break;
    case 'review_family_expense_command_v1':
      p = fields(value, 'p_command');
      p = { p_command: parseExpenseReview(p.p_command) };
      break;
    case 'get_family_expense_review_outcome_v1':
      p = fields(value, 'p_cancel,p_command');
      requireValue(typeof p.p_cancel === 'boolean');
      p = { p_command: parseExpenseReview(p.p_command), p_cancel: p.p_cancel };
      break;
    case 'get_family_expense_command_context_v1':
      p = fields(value, 'p_currency_code,p_expense_id,p_reservation_id,p_trip_id');
      expenseId(p.p_trip_id);
      expenseId(p.p_expense_id);
      requireValue(typeof p.p_currency_code === 'string' && /^[A-Z]{3}$/.test(p.p_currency_code));
      if (p.p_reservation_id !== null) expenseId(p.p_reservation_id);
      break;
    case 'get_family_expense_proposal_v1':
      p = fields(value, 'p_proposal_id,p_trip_id');
      expenseId(p.p_proposal_id);
      expenseId(p.p_trip_id);
      break;
    case 'get_family_expense_proposals_v1':
    case 'get_family_expense_snapshot_v1':
      p = fields(value, 'p_trip_id');
      expenseId(p.p_trip_id);
      break;
    default:
      throw Error('Unsupported expense RPC');
  }
  return structuredClone(p);
}
/** Current browser identity is a lifecycle fence. SQL validates Auth, MFA and Family authority. No token is retained. */
export function createExpenseRpc(expectedIdentity?: StayAuthIdentity): ExpenseRpc {
  const expected = expectedIdentity ? structuredClone(expectedIdentity) : undefined;
  return async (name, args) => {
    const input = request(name, args),
      owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient();
    const check = () => {
      owner.assertCurrent();
      if (getSupabaseUrl() !== source || getSupabaseBrowserClient() !== client)
        throw Error('Expense RPC source changed');
    };
    check();
    const opening = await owner.perform(() => stayAuthIdentity());
    check();
    if (expected && expenseIdentity(opening) !== expenseIdentity(expected))
      throw Error('Expense RPC sign-in changed');
    const command = input.p_command as ExpenseCommand | ExpenseReview | undefined;
    if (
      command &&
      (command.scope.user_id !== opening.user_id ||
        (['save_family_expense_command_v1', 'review_family_expense_command_v1'].includes(name) &&
          command.scope.session_id !== opening.session_id))
    )
      throw Error('Original expense sign-in required for dispatch');
    const fence = async () => {
      check();
      const current = await owner.perform(() => stayAuthIdentity());
      check();
      if (expenseIdentity(opening) !== expenseIdentity(current)) throw Error('Expense RPC sign-in changed');
    };
    await fence();
    let response;
    try {
      response = await owner.perform(() => client.rpc(name, input));
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    return response.data as unknown;
  };
}
export const expenseRpc: ExpenseRpc = createExpenseRpc();
/** Used by the actual observed-command client. It never calls legacy tables or staging. */
export function expenseCommandPort(call: ExpenseRpc = expenseRpc): ExpenseCommandPort {
  return {
    context: (q) =>
      call('get_family_expense_command_context_v1', {
        p_trip_id: q.trip_id,
        p_expense_id: q.expense_id,
        p_currency_code: q.currency_code,
        p_reservation_id: q.reservation_id,
      }),
    save: (c) => call('save_family_expense_command_v1', { p_command: c }),
    outcome: (c, cancel) => call('get_family_expense_command_outcome_v1', { p_command: c, p_cancel: cancel }),
  };
}
