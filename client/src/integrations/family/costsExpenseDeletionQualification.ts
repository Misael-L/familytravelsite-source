import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { settlementReadQualificationEnabled } from './settlementRead';
/** Independent deletion qualification; existing editing/read admission does not enable removal. */
export const costsExpenseDeletionQualified = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION === 'local-exact-v1' &&
      !isNativeApp() &&
      settlementReadQualificationEnabled() &&
      expenseFxRecoveryQualificationEnabled()
  );
