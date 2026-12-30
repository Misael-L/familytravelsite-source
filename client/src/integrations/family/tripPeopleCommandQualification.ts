import { tripGovernanceQualificationEnabled } from './completeTripGovernanceProfile';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
/** Reviewed hosted cohort or independently qualified local management commands. */
export const tripPeopleCommandsQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() && import.meta.env.VITE_FAMILY_TRIP_PEOPLE_COMMAND_QUALIFICATION === 'local-original-v1'
  );
