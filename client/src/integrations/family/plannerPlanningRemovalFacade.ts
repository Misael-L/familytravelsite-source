import type {
  ExpensePlanningDeleteProposal,
  ExpensePlanningDeleteReview,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import type { ExpensePlanningDeleteContext } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import type { createAuthenticatedExpensePlanningDeleteWorkspace } from './authenticatedExpensePlanningDeleteWorkspace';
import { checkedExpensePlanningDeleteEntry } from './expensePlanningDeleteJournal';
import { expensePlanningDeleteFailure } from './expensePlanningDeleteOriginal';
type Workspace = Awaited<ReturnType<typeof createAuthenticatedExpensePlanningDeleteWorkspace>>;
type Controls = {
  read<T>(work: () => Promise<T>): Promise<T>;
  submit<T extends { status: string }>(work: () => Promise<T>): Promise<T>;
  check(): void;
};
/** One author/reviewer action retains, dispatches once, then stages the complete current planner. */
export function createPlannerPlanningRemovalFacade(workspace: Workspace, controls: Controls) {
  const command = (prepare: () => Promise<Parameters<Workspace['submit']>[0]>) =>
    controls.submit(async () => {
      const retained = await prepare(),
        entry = await workspace.submit(retained),
        checked = checkedExpensePlanningDeleteEntry(entry);
      if (!checked.outcome) throw expensePlanningDeleteFailure();
      await workspace.confirm(entry);
      return { status: checked.outcome.status, outcome: checked.outcome, entry };
    });
  return {
    observe: (id: string) => controls.read(() => workspace.observe(id)),
    proposals: () => controls.read(() => workspace.proposals()),
    proposal: (id: string) => controls.read(() => workspace.proposal(id)),
    remove: (
      context: ExpensePlanningDeleteContext,
      args: { operation_id: string; publication: 'direct' | 'propose' }
    ) => {
      const owned = structuredClone(args);
      return command(() => workspace.prepareRemoval(context, owned));
    },
    review: (
      proposal: ExpensePlanningDeleteProposal,
      args: { operation_id: string; decision: ExpensePlanningDeleteReview['decision']; note: string | null }
    ) => {
      const owned = structuredClone(args);
      return command(() => workspace.prepareReview(proposal, owned));
    },
  };
}
export type PlannerPlanningRemovalFacade = ReturnType<typeof createPlannerPlanningRemovalFacade>;
