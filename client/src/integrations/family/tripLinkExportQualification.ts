import { getSupabaseUrl } from '@family/backend/supabase/env';
import { isNativeApp } from '../../native/platform';
import { tripGovernanceQualificationEnabled } from './completeTripGovernanceProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { tripGovernanceFallbackQualified, tripGovernanceFallbackSelected } from './tripGovernanceFallbackProfile';
/** Read supported preserve-only artifacts independently of new-request admission. */
export const tripLinkExportReadQualified = () =>
  tripGovernanceFallbackSelected()
    ? tripGovernanceFallbackQualified()
    : tripGovernanceQualificationEnabled(() => !isNativeApp() && getSupabaseUrl() === 'http://127.0.0.1:58071');
export const tripLinkExportRequestQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripLinkExportReadQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_LINK_EXPORT_QUALIFICATION === 'local-preserve-v21' &&
      expenseFxRecoveryQualificationEnabled()
  );
