import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { tripCoverEditorV2Qualified, tripCoverEditorV2Selected } from './tripCoverCommandQualification';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
/** Reviewed hosted metadata cohort or independent local qualification. */
export const tripMetadataCommandsQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_METADATA_COMMAND_QUALIFICATION === 'local-original-v1' &&
      import.meta.env.VITE_FAMILY_TRIP_METADATA_EXPORT_QUALIFICATION === 'local-preserve-v20'
  );

/** Selected editor cohorts fail closed; no legacy save fallback. Hosted admission
 * remains separate from these synthetic surface checks. */
export const tripMetadataEditorSelected = () =>
  tripGovernanceHostedProfileSelected() ||
  Boolean(import.meta.env.VITE_FAMILY_TRIP_METADATA_EDITOR_QUALIFICATION) ||
  tripCoverEditorV2Selected();
export const tripMetadataEditorQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripMetadataCommandsQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_METADATA_EDITOR_QUALIFICATION === 'local-reviewed-v1' &&
      (!tripCoverEditorV2Selected() || tripCoverEditorV2Qualified())
  );
