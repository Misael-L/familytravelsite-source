import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
/** Separate qualified cohort; current SQL rollout/session/permission checks remain authoritative. */
export const planningCopyQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_PLANNING_COPY_QUALIFICATION === 'local-original-v1'
  );
