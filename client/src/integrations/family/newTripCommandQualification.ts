import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
/** Reviewed hosted web cohort or independent local qualification; server admission stays separate. */
export const newTripCommandsQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() &&
      import.meta.env.VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION === 'local-original-v1' &&
      import.meta.env.VITE_FAMILY_NEW_TRIP_EXPORT_QUALIFICATION === 'local-preserve-v23'
  );
export const newTripUploadsQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      newTripCommandsQualified() && import.meta.env.VITE_FAMILY_NEW_TRIP_UPLOAD_QUALIFICATION === 'local-inspected-v1'
  );

export const newTripPhotosQualified = () =>
  tripGovernanceQualificationEnabled(
    () => newTripCommandsQualified() && import.meta.env.VITE_FAMILY_NEW_TRIP_PHOTO_QUALIFICATION === 'local-verified-v1'
  );
export const newTripDialogSelected = () =>
  tripGovernanceHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_NEW_TRIP_DIALOG_QUALIFICATION);
export const newTripDialogQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      newTripUploadsQualified() &&
      newTripPhotosQualified() &&
      import.meta.env.VITE_FAMILY_NEW_TRIP_DIALOG_QUALIFICATION === 'local-retained-v1'
  );
