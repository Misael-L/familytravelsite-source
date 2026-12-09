import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { paymentRetryQualificationEnabled } from './paymentQualification';
import { settlementReadQualificationEnabled } from './settlementRead';
/** Qualified direct payment/settlement authoring; never implied by the complete read toggle. */
export const costsPaymentControlsQualified = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION === 'local-exact-v1' &&
      !isNativeApp() &&
      settlementReadQualificationEnabled() &&
      paymentRetryQualificationEnabled()
  );
