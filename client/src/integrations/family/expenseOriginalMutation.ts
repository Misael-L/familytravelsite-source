import { parseExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import { expenseCommandFailure } from './expenseCommandOriginal';
import {
  ExpenseCommandSession,
  type ExpenseCommandDependencies,
  type ExpenseCommandEnvironment,
} from './expenseCommandSession';
import type { FamilyFrontendRepository } from './repository';
import type { TripResourceMutationState } from './tripResourceMutations';
/** Explicit qualification adapter. No number-based desired conversion, legacy writer, staging or default RPC. */
export function createExpenseOriginalMutation(
  repo: FamilyFrontendRepository,
  env: ExpenseCommandEnvironment,
  dependencies: (s: TripResourceMutationState) => ExpenseCommandDependencies
) {
  return async (s: TripResourceMutationState, route: RegExpMatchArray) => {
    if (
      s.repo !== repo ||
      Object.keys(s.b).sort().join(',') !== 'family_expense_action,family_expense_original'
    )
      throw expenseCommandFailure('Complete expense original/action required.');
    const original = parseExpenseOriginal(s.b.family_expense_original),
      c = original.command,
      action = s.b.family_expense_action;
    if (
      typeof action !== 'string' ||
      !['submit', 'retry', 'inspect', 'cancel'].includes(action) ||
      c.scope.trip_id !== s.tripId ||
      (route[1] ? s.id('expense', route[1]) !== c.expense_id : c.action !== 'create') ||
      s.m !== (c.action === 'create' ? 'POST' : c.action === 'replace' ? 'PUT' : 'DELETE')
    )
      throw expenseCommandFailure('Expense route and original do not match.');
    const runtime = new ExpenseCommandSession(repo, env, original, dependencies(s));
    if (action === 'submit') return runtime.submit();
    if (action === 'retry') return runtime.retry();
    return runtime.reconcile(action === 'cancel');
  };
}
