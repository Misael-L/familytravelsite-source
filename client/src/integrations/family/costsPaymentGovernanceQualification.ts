import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { paymentRetryQualificationEnabled } from './paymentQualification';
import { settlementReadQualificationEnabled } from './settlementRead';
/** Explicit proposal/review cohort; reads or direct controls alone do not enable governance. */
export const costsPaymentGovernanceQualified = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION === 'local-exact-v1' &&
      !isNativeApp() &&
      settlementReadQualificationEnabled() &&
      paymentRetryQualificationEnabled()
  );
