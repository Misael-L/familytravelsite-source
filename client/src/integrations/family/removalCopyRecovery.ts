import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { RemovalCopyAck, RemovalCopyOriginal } from '@family/backend/lib/costs/removalCopy';
import type { RemovalCopyRecoveryOutcome } from '@family/backend/lib/costs/removalCopyCancellation';
import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { removalCopyJournal } from './removalCopyJournal';
import { removalCopyProtocol } from './removalCopyProtocol';
import {
  createRetainedCopyRecovery,
  type RetainedCopyClient,
  type RetainedCopyRecoveryEnvironment,
} from './retainedCopyRecovery';
/** Explicit candidate or local rehearsal; existing production and native controls stay closed. */
export const removalCopyQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseFxRecoveryQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_REMOVAL_COPY_JOURNAL_QUALIFICATION === 'local-journal-v2'
  );

export function createRemovalCopyRecovery(
  owner: OriginalStayOwner,
  scope: ExpenseScope,
  native: number,
  client: RetainedCopyClient<RemovalCopyOriginal, RemovalCopyAck, RemovalCopyRecoveryOutcome>,
  env: RetainedCopyRecoveryEnvironment
) {
  return createRetainedCopyRecovery(
    owner,
    scope,
    native,
    client,
    env,
    removalCopyProtocol,
    removalCopyJournal,
    removalCopyQualificationEnabled
  );
}
