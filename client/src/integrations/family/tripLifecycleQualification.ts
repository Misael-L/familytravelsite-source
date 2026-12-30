import { isNativeApp } from '../../native/platform';
import {
  completeTripLifecycleProfileEnabled,
  tripLifecycleHostedProfileSelected,
} from './completeTripLifecycleProfile';
import { tripLifecycleExportQualified } from './tripLifecycleExportQualification';
/** Lifecycle writes stay off until their export prerequisite and full website cohort are explicitly selected. */
export function tripLifecycleCommandsQualified() {
  if (tripLifecycleHostedProfileSelected()) return completeTripLifecycleProfileEnabled();
  return (
    tripLifecycleExportQualified() && import.meta.env.VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION === 'local-original-v1'
  );
}

/** A selected cohort retains recovery controls even when new command admission fails. */
export function tripLifecycleControlsSelected() {
  return (
    !isNativeApp() &&
    (tripLifecycleHostedProfileSelected() || Boolean(import.meta.env.VITE_FAMILY_TRIP_LIFECYCLE_QUALIFICATION))
  );
}
