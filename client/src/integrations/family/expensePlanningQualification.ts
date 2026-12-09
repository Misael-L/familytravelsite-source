import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
/** Explicit web or loopback qualification; SQL and current Direct authority remain authoritative. */
export const expensePlanningQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION === 'local-original-v1'
  );
