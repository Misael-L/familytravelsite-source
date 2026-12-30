import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { tripLinkExportReadQualified } from './tripLinkExportQualification';
import { tripPeopleReadQualified, tripPeopleReadSelected } from './tripPeopleReadQualification';
export const tripSharingCommandsQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_SHARING_QUALIFICATION === 'local-original-v1' &&
      import.meta.env.VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION === 'local-preserve-v25'
  );
export const tripInvitationExportSelected = () =>
  tripGovernanceHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION);
export const tripInvitationExportRequestQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripLinkExportReadQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_INVITATION_EXPORT_QUALIFICATION === 'local-preserve-v25' &&
      expenseFxRecoveryQualificationEnabled()
  );

/** A selected Family sharing cohort never falls back to legacy link writes. */
export const tripSharingEditorSelected = () =>
  tripGovernanceHostedProfileSelected() ||
  tripPeopleReadSelected() ||
  Boolean(import.meta.env.VITE_FAMILY_TRIP_SHARING_QUALIFICATION);
