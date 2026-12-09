import { costsQualificationEnabled } from './completeCostsProfile';
import { costsExpenseDeletionQualified } from './costsExpenseDeletionQualification';
import { expensePlanningDeleteWorkspaceQualified } from './expensePlanningDeleteWorkspaceOwner';
/** A distinct UI cohort; preparing the host port does not select a financial profile. */
export const costsPlanningRemovalQualified = () =>
  costsQualificationEnabled(
    () =>
      costsExpenseDeletionQualified() &&
      expensePlanningDeleteWorkspaceQualified() &&
      import.meta.env.VITE_FAMILY_COSTS_PLANNING_REMOVAL_QUALIFICATION === 'local-controls-v2'
  );
