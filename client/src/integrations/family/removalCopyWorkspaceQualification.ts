import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { planningCopyQualificationEnabled } from './planningCopyQualification';
import { removalCopyQualificationEnabled } from './removalCopyRecovery';
/** Separate qualified cohort; the server still checks current scope and rollout. */
export const removalCopyWorkspaceQualified = () =>
  costsQualificationEnabled(
    () =>
      !isNativeApp() &&
      planningCopyQualificationEnabled() &&
      removalCopyQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_REMOVAL_COPY_WORKSPACE_QUALIFICATION === 'local-workspace-v2'
  );
