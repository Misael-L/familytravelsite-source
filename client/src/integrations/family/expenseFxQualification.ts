import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
/** Explicit web cohort or local rehearsal; SQL rollout and current permission remain authoritative. */
export const expenseFxRecoveryQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseCommandQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION === 'local-original-v1'
  );
