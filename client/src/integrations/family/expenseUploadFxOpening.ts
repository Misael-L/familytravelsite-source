import type {
  ExpenseBundleUploadPreflight,
  ExpenseBundleUploadQuery,
} from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import {
  expenseIdentity,
  type ExactExpenseDesired,
  type ExpenseScope,
} from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxApiAccess } from '@family/backend/lib/costs/expenseFxClient';
import {
  parseExpenseFxContext,
  parseExpenseFxSelection,
  type ExpenseFxSelection,
} from '@family/backend/lib/costs/expenseFxObservation';
import { sameExpenseFxRate } from '@family/backend/lib/costs/expenseFxSnapshot';
import { requireValue } from './expenseUploadSelectionContract';
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
/** Fresh read evidence for local draft preservation. This creates no executable
 * financial original, registration request, historical FX fact or native grant. */
export const checkedExpenseUploadFxOpening = {
  selection(raw: unknown, desired: ExactExpenseDesired, unit: number) {
    const selection = parseExpenseFxSelection(raw);
    requireValue(selection.mode === 'replace');
    requireValue(
      selection.source.currency_code === desired.currency_code &&
        selection.source.minor_unit === unit &&
        sameExpenseFxRate(selection.rate, desired.exchange_rate)
    );
    return selection;
  },
  context(
    raw: unknown,
    expected: {
      scope: ExpenseScope;
      query: ExpenseBundleUploadQuery;
      desired: ExactExpenseDesired;
      selection: ExpenseFxSelection;
      preflight: ExpenseBundleUploadPreflight;
    }
  ) {
    const access = parseExpenseFxApiAccess(raw, parseExpenseFxContext),
      context = access.payload;
    requireValue(
      access.admission.commands &&
        context.money.state === null &&
        context.fx_state === null &&
        same(context.money.scope, expected.scope) &&
        context.money.expense_id === expected.query.expense_id &&
        context.money.authority[expected.query.publication === 'direct' ? 'direct' : 'propose'] &&
        same(context.money.targets, expected.preflight.targets) &&
        same(context.money.observation, expected.preflight.observation) &&
        same(context.desired, expected.desired) &&
        same(context.selection, expected.selection) &&
        context.receipts.length === 0 &&
        context.receipt_files.length === 0
    );
    return context;
  },
};
