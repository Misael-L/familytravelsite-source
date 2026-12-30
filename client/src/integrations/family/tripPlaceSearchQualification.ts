import { isNativeApp } from '../../native/platform';
import { tripGovernanceQualificationEnabled } from './completeTripGovernanceProfile';
import { getSupabaseUrl } from './legacy/data/supabase/env';
/** Reviewed hosted search or exact local read qualification; database scope remains authoritative. */
export const tripPlaceSearchQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      !isNativeApp() &&
      import.meta.env.VITE_FAMILY_TRIP_SEARCH_QUALIFICATION === 'local-read-v1' &&
      getSupabaseUrl() === 'http://127.0.0.1:58071'
  );
