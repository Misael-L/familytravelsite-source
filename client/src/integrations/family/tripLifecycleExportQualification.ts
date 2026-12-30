import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import {
  completeTripLifecycleProfileEnabled,
  tripLifecycleHostedProfileSelected,
} from './completeTripLifecycleProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
/** Explicit qualification only until the complete lifecycle website cohort is accepted. */
export function tripLifecycleExportQualified(): boolean {
  if (tripLifecycleHostedProfileSelected()) return completeTripLifecycleProfileEnabled();
  return (
    !isNativeApp() &&
    import.meta.env.VITE_FAMILY_TRIP_LIFECYCLE_EXPORT_QUALIFICATION === 'local-preserve-v18' &&
    costsQualificationEnabled(() => expenseFxRecoveryQualificationEnabled())
  );
}
