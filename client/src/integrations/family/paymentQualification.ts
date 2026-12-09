import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
/** Recovery in the selected web cohort or local rehearsal; native and existing production profiles stay closed. */
export const paymentRecoveryQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION === 'local-original-v1' &&
      getSupabaseUrl() === 'http://127.0.0.1:58071'
  );
export const paymentRetryQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      paymentRecoveryQualificationEnabled() &&
      expenseCommandQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION === 'local-original-v1'
  );
