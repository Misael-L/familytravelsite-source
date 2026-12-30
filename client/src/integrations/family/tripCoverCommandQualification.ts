import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
/** Reviewed v2 command surface. Hosted source/site qualification and local fixtures
 * remain separate; this never upgrades a v1 original. */
export const tripCoverCommandsV2Qualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_COVER_COMMAND_QUALIFICATION === 'local-original-v2' &&
      import.meta.env.VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION === 'local-preserve-v22'
  );

/** Binary dispatch is independently qualified; it never enables a website control. */
export const tripCoverUploadsV2Qualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripCoverCommandsV2Qualified() &&
      import.meta.env.VITE_FAMILY_TRIP_COVER_UPLOAD_QUALIFICATION === 'local-inspected-v2'
  );

/** Metadata verification is independently admitted and never enables a picker. */
export const tripCoverPhotoSelectionQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripCoverCommandsV2Qualified() &&
      import.meta.env.VITE_FAMILY_TRIP_COVER_SELECTION_QUALIFICATION === 'local-verified-v1'
  );

/** Reviewed editor opt-in; it does not upgrade a v1 original or independently admit New Trip. */
export const tripCoverEditorV2Selected = () =>
  tripGovernanceHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION);
export const tripCoverEditorV2Qualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripCoverUploadsV2Qualified() &&
      tripCoverPhotoSelectionQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_COVER_EDITOR_QUALIFICATION === 'local-reviewed-v2'
  );
