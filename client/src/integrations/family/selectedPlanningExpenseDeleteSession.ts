import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { ExpensePlanningDeleteContext } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import type { ExpenseEditBaseline } from './existingExpenseForm';
import { checkedExpenseEditBaseline } from './existingExpenseForm';
import { expensePlanningDeleteFailure as fail } from './expensePlanningDeleteOriginal';
import type { PlannerPlanningRemovalFacade } from './plannerPlanningRemovalFacade';
import { assertExpenseDeleteObservation } from './selectedFxExpenseDeleteSession';
export function createSelectedPlanningExpenseDeleteSession(
  workspace: PlannerPlanningRemovalFacade,
  controls: { check(): void; ready(): unknown; trip: string },
  raw: ExpenseEditBaseline,
  initial: ExpensePlanningDeleteContext
) {
  const baseline = checkedExpenseEditBaseline(raw),
    operation = crypto.randomUUID(),
    openingContext = structuredClone(initial);
  let selected: 'direct' | 'propose' | undefined,
    observed: ExpensePlanningDeleteContext | undefined,
    reviewing: Promise<ExpensePlanningDeleteContext> | undefined,
    sending: ReturnType<PlannerPlanningRemovalFacade['remove']> | undefined;
  const check = () => {
    controls.check();
    if (!costsPlanningRemovalQualified() || baseline.snapshot.scope.trip_id !== controls.trip) throw fail();
  };
  return {
    review(choice: 'direct' | 'propose') {
      try {
        check();
        if (!['direct', 'propose'].includes(choice)) throw fail();
        if (reviewing !== undefined) {
          if (selected !== choice) throw fail();
          return reviewing;
        }
        controls.ready();
        selected = choice;
        reviewing = (async () => {
          const context = await workspace.observe(baseline.expense_id);
          check();
          controls.ready();
          assertExpenseDeleteObservation(context, baseline);
          if (expenseIdentity(context) !== expenseIdentity(openingContext) || !context.money.authority[choice])
            throw fail();
          observed = context;
          return context;
        })();
        return reviewing;
      } catch (error) {
        return Promise.reject(error);
      }
    },
    submit() {
      try {
        check();
        if (sending !== undefined) return sending;
        if (!observed || !selected) throw fail();
        controls.ready();
        sending = workspace.remove(observed, { operation_id: operation, publication: selected });
        return sending;
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}
