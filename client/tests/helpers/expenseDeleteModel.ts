/** Modeled UI/session contracts only: real strict preparation, status-only results, no Auth/RPC/journal write acceptance. */
import { parseExpenseFxApiAccess } from '@family/backend/lib/costs/expenseFxClient';
import {
  parseExpenseFxDeleteContext,
  prepareExpenseFxDeleteOriginal,
  type ExpenseFxDeleteContext,
} from '@family/backend/lib/costs/expenseFxDelete';
import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import wire from '../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import type { createAuthenticatedExpenseFxWorkspace } from '../../src/integrations/family/authenticatedExpenseFxWorkspace';
import type { ExpenseFxCommandResult } from '../../src/integrations/family/expenseFxCommandSession';
import type { RetainedExpenseFx } from '../../src/integrations/family/expenseFxOriginal';
import { createSelectedFxExpenseDeleteSession } from '../../src/integrations/family/selectedFxExpenseDeleteSession';
export function deleteBaseline(context: ExpenseFxDeleteContext) {
  const state = context.money.state;
  if (!state) throw Error('Expense fixture missing');
  const snapshot = parseExpenseFxSnapshot({
    ...wire.records.direct_delete_snapshot,
    scope: context.money.scope,
    trip_revision: context.money.observation.trip_revision,
    entries: [{ state, fx: context.fx_state, created_at: '2026-01-01T00:00:00.000000Z' }],
    receipts: context.receipts,
    counts: {
      expenses: 1,
      fx_facts: 1,
      receipts: context.receipts.length,
      payers: state.payers.length,
      shares: state.shares.length,
      items: state.items.length,
      item_participants: state.items.reduce((n, i) => n + i.person_ids.length, 0),
    },
  });
  return { snapshot, expense_id: state.id };
}
export function expenseDeleteModel(
  options: {
    proposeOnly?: boolean;
    amount?: 'wide' | 'three';
    status?: ExpenseFxCommandResult['status'];
    fail?: boolean;
    receipts?: 1 | 2;
  } = {}
) {
  const raw = structuredClone(wire.records.direct_delete_access);
  if (options.proposeOnly) raw.payload.money.authority.direct = false;
  const state = raw.payload.money.state;
  if (options.amount === 'wide') {
    state.total_minor = '9007199254740993';
    state.payers[0].amount_minor = state.total_minor;
    state.shares[0].effective_minor = state.total_minor;
  }
  if (options.amount === 'three') {
    state.currency_code = 'KWD';
    state.currency_minor_unit = 3;
    raw.payload.money.targets.currency_code = 'KWD';
    raw.payload.money.observation.currency_minor_unit = 3;
    raw.payload.fx_state.source = { currency_code: 'KWD', minor_unit: 3 };
  }

  for (let i = 0; i < (options.receipts ?? 0); i++)
    raw.payload.receipts.push({
      expense_id: state.id,
      file_id: crypto.randomUUID(),
      attached_at: '2026-01-01T00:00:00.000000Z',
    });
  const access = parseExpenseFxApiAccess(raw, parseExpenseFxDeleteContext),
    baseline = deleteBaseline(access.payload);
  let live = true;
  const reviews: string[] = [],
    attempts: RetainedExpenseFx[] = [];
  const check = () => {
    if (!live) throw Error('Modeled removal owner retired.');
  };
  const workspace = {
    deletion: {
      observe: async (id: string) => {
        check();
        reviews.push(id);
        return access;
      },
      prepare: (observed: typeof access, args: { operation_id: string; publication: 'direct' | 'propose' }) => {
        check();
        return prepareExpenseFxDeleteOriginal({
          ...args,
          source_url: 'http://127.0.0.1:58071',
          context: observed.payload,
        });
      },
    },
    command: async (original: RetainedExpenseFx) => {
      check();
      if (original.format !== 'family.expense-fx-delete-intent.v1') throw Error('Removal fixture only');
      attempts.push(original);
      if (options.fail) throw Error('Modeled reply lost.');
      return {
        status: options.status ?? (original.command.publication === 'propose' ? 'proposed' : 'committed'),
      } as ExpenseFxCommandResult;
    },
  } as unknown as Awaited<ReturnType<typeof createAuthenticatedExpenseFxWorkspace>>;
  const controls = {
    trip: baseline.snapshot.scope.trip_id,
    ready: check,
    check,
    submit: async <T>(work: () => Promise<T>) => work(),
  };
  return {
    access,
    baseline,
    workspace,
    controls,
    draft: () => createSelectedFxExpenseDeleteSession(workspace, controls, baseline),
    close: () => {
      live = false;
    },
    current: () => live,
    model: () => ({
      reviews,
      attempts,
      workspace_modeled: true,
      status_results_modeled: true,
      real_services: false,
      durable_business_writes: false,
    }),
  };
}
