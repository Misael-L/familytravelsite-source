import { costsQualificationEnabled } from './completeCostsProfile';
import { expensePlanningQualificationEnabled } from './expensePlanningQualification';
/** Independent qualification; direct controls never imply proposal/review admission. */
export const planningGovernanceQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expensePlanningQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION === 'local-original-v1'
  );
