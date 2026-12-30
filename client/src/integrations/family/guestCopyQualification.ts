import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { removalCopyWorkspaceQualified } from './removalCopyWorkspaceQualification';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
/** Reviewed web Copy cohort or exact local qualification. This grants no SQL permission. */
export const guestCopyQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() &&
      removalCopyWorkspaceQualified() &&
      import.meta.env.VITE_FAMILY_GUEST_COPY_QUALIFICATION === 'local-original-v3'
  );
export const guestCopySelected = () =>
  tripGovernanceHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_GUEST_COPY_QUALIFICATION);
