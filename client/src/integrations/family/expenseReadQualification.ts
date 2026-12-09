import { costsQualificationEnabled } from './completeCostsProfile';
import { getSupabaseUrl } from './legacy/data/supabase/env';
/** Qualified read cohort only; command permission and current SQL scope remain separate. */
export const expenseReadQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      import.meta.env.VITE_FAMILY_EXPENSE_READ_QUALIFICATION === 'local-v5' &&
      getSupabaseUrl() === 'http://127.0.0.1:58071'
  );

/** Explicit original-command cohort; no SQL grant or native financial admission. */
export const expenseCommandQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseReadQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION === 'local-original-v1'
  );

/** Receipt recovery for the selected web cohort or legacy local rehearsal. */
export const receiptRecoveryQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseCommandQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_RECEIPT_RECOVERY_QUALIFICATION === 'local-original-v1'
  );
