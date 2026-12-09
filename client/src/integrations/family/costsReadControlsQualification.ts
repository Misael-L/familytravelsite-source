import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { settlementReadQualificationEnabled } from './settlementRead';
/** Exact read interactions for a qualified cohort; this does not grant write authority. */
export const costsReadControlsQualified = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION === 'local-exact-v1' &&
      !isNativeApp() &&
      settlementReadQualificationEnabled()
  );
