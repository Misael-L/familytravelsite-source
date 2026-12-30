import { tripGovernanceQualificationEnabled } from './completeTripGovernanceProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { tripLinkExportReadQualified } from './tripLinkExportQualification';
/** Reviewed hosted or local version22 request admission; existing downloads have separate qualification. */
export const tripExternalCoverExportRequestQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripLinkExportReadQualified() &&
      import.meta.env.VITE_FAMILY_TRIP_EXTERNAL_COVER_EXPORT_QUALIFICATION === 'local-preserve-v22' &&
      expenseFxRecoveryQualificationEnabled()
  );
