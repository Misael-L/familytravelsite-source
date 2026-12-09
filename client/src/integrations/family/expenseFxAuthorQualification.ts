import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
/** Schema303 website candidate only; native and existing production profiles remain closed. */
export const expenseFxAuthorQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      !isNativeApp() &&
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_AUTHOR_RECOVERY_QUALIFICATION === 'local-author-v1'
  );
