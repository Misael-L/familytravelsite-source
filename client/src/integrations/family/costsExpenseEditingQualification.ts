import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { settlementReadQualificationEnabled } from './settlementRead';
/** Qualified product cohort; permission still comes from the observed authenticated context. */
export const costsExpenseEditingQualified = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION === 'local-exact-v1' &&
      !isNativeApp() &&
      settlementReadQualificationEnabled() &&
      expenseFxRecoveryQualificationEnabled()
  );
