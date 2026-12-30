import { tripGovernanceQualificationEnabled } from './completeTripGovernanceProfile';
import { expenseReadQualificationEnabled } from './expenseReadQualification';
import { tripPeopleReadQualified } from './tripPeopleReadQualification';
/** Coherent people snapshots use the reviewed hosted cohort or exact local qualification. */
export const tripPeopleSavedQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripPeopleReadQualified() &&
      expenseReadQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_TRIP_PEOPLE_SAVED_QUALIFICATION === 'local-v6'
  );
