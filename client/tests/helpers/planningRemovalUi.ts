import { parseExpensePlanningDeleteProposal } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import {
  parseExpensePlanningDeleteContext,
  prepareExpensePlanningDeleteOriginal,
} from '@family/backend/lib/costs/expensePlanningDeleteContext';
import wire from '../../../family-backend/tests/expensePlanningDeleteCommandSqlFixture.json';
import { checkedExpenseEditBaseline } from '../../src/integrations/family/existingExpenseForm';
import type { PlannerPlanningRemovalFacade } from '../../src/integrations/family/plannerPlanningRemovalFacade';
import { createSelectedPlanningExpenseDeleteSession } from '../../src/integrations/family/selectedPlanningExpenseDeleteSession';
import { planningRemovalSnapshot } from './planningRemoval';
/** Real typed observations/session; modeled terminal results only. No Auth, server or durable write qualification. */
export function planningRemovalUiModel(options: { proposeOnly?: boolean; unknown?: boolean; author?: boolean } = {}) {
  const r = wire.records,
    scope = options.author ? r.proposal_original.scope : r.proposal_detail.current_scope;
  const context = parseExpensePlanningDeleteContext({
    ...structuredClone(r.planned_original.context),
    money: {
      ...r.planned_original.context.money,
      scope: { ...scope },
      authority: { ...r.planned_original.context.money.authority, direct: !options.proposeOnly },
    },
  });
  const original = prepareExpensePlanningDeleteOriginal({
    source_url: 'http://127.0.0.1:58071',
    operation_id: r.planned_original.operation_id,
    publication: options.proposeOnly ? 'propose' : 'direct',
    context,
  });
  const snapshot = planningRemovalSnapshot(
    original,
    {
      format: 'family.expense-fx-delete-outcome.v2',
      operation_id: original.command.operation_id,
      expense_id: original.command.expense_id,
      current_scope: context.money.scope,
      status: 'unknown',
      acknowledgement: null,
    },
    context.money.scope
  );
  const baseline = checkedExpenseEditBaseline({ snapshot, expense_id: context.money.expense_id });
  const proposal = parseExpensePlanningDeleteProposal(
    {
      ...structuredClone(r.proposal_detail),
      current_scope: { ...scope },
      can_review: !options.author,
      can_withdraw: !!options.author,
    },
    { trip_id: scope.trip_id, proposal_id: r.proposal_detail.proposal_id }
  );
  let live = true;
  const attempts: unknown[] = [],
    reviews: unknown[] = [],
    observations: string[] = [];
  const check = () => {
    if (!live) throw Error('Original UI owner ended');
  };
  const port: PlannerPlanningRemovalFacade = {
    observe: async (id) => {
      check();
      observations.push(id);
      return context;
    },
    proposals: async () => ({
      format: 'family.expense-fx-delete-proposals.v2',
      current_scope: context.money.scope,
      proposals: [proposal],
    }),
    proposal: async () => {
      check();
      return proposal;
    },
    remove: async (c, args) => {
      check();
      const p = prepareExpensePlanningDeleteOriginal({ source_url: original.source_url, context: c, ...args });
      attempts.push(p);
      const status = options.unknown ? 'unknown' : args.publication === 'propose' ? 'proposed' : 'committed';
      const outcome = {
        format: 'family.expense-fx-delete-outcome.v2' as const,
        current_scope: c.money.scope,
        operation_id: p.command.operation_id,
        expense_id: p.command.expense_id,
        status,
        acknowledgement:
          status === 'unknown'
            ? null
            : {
                ...r.direct_ack,
                operation_id: p.command.operation_id,
                status: status === 'proposed' ? ('proposed' as const) : ('committed' as const),
                removed: status !== 'proposed',
              },
      };
      return { status, outcome, entry: {} as never };
    },
    review: async (p, args) => {
      check();
      reviews.push({ p, args });
      const decision = args.decision === 'approve' ? 'approved' : args.decision === 'reject' ? 'rejected' : 'withdrawn';
      return {
        status: 'committed',
        outcome: {
          ...r.approve_outcome,
          current_scope: context.money.scope,
          operation_id: args.operation_id,
          acknowledgement: {
            ...r.approve_ack,
            operation_id: args.operation_id,
            decision,
            removed: decision === 'approved',
          },
        },
        entry: {} as never,
      };
    },
  };
  return {
    context,
    baseline,
    proposal,
    port,
    attempts,
    reviews,
    observations,
    current: () => live,
    close: () => {
      live = false;
    },
    draft: () =>
      createSelectedPlanningExpenseDeleteSession(port, { check, ready: check, trip: scope.trip_id }, baseline, context),
  };
}
