import { isNativeApp } from '../../native/platform';
import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { getSupabaseUrl } from './legacy/data/supabase/env';
/** Reviewed hosted cohort or exact local read qualification; neither grants server permission. */
export const tripPeopleReadQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      !isNativeApp() &&
      import.meta.env.VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION === 'local-read-v1' &&
      getSupabaseUrl() === 'http://127.0.0.1:58071'
  );

/** A selected but unqualified cohort must not fall back to legacy roster semantics. */
export const tripPeopleReadSelected = () =>
  tripGovernanceHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION);
