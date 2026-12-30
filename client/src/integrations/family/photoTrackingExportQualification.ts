import {
  tripGovernanceHostedProfileSelected,
  tripGovernanceQualificationEnabled,
} from './completeTripGovernanceProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { tripLinkExportReadQualified } from './tripLinkExportQualification';
/** Selection is distinct from admission: a bad24 profile never queues an older archive. */
export const photoTrackingExportSelected = () =>
  tripGovernanceHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION);
export const photoTrackingExportRequestQualified = () =>
  tripGovernanceQualificationEnabled(
    () =>
      tripLinkExportReadQualified() &&
      import.meta.env.VITE_FAMILY_PHOTO_TRACKING_EXPORT_QUALIFICATION === 'local-preserve-v24' &&
      expenseFxRecoveryQualificationEnabled()
  );
