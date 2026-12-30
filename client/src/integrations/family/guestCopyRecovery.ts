import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { GuestCopyAck, GuestCopyOriginal, GuestCopyOutcome } from './guestCopyContract';
import { guestCopyJournal } from './guestCopyJournal';
import { guestCopyProtocol } from './guestCopyProtocol';
import { guestCopyQualified } from './guestCopyQualification';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import {
  createRetainedCopyRecovery,
  type RetainedCopyClient,
  type RetainedCopyRecoveryEnvironment,
} from './retainedCopyRecovery';
export function createGuestCopyRecovery(
  owner: OriginalStayOwner,
  scope: ExpenseScope,
  native: number,
  client: RetainedCopyClient<GuestCopyOriginal, GuestCopyAck, GuestCopyOutcome>,
  env: RetainedCopyRecoveryEnvironment
) {
  return createRetainedCopyRecovery(
    owner,
    scope,
    native,
    client,
    env,
    guestCopyProtocol,
    guestCopyJournal,
    guestCopyQualified
  );
}
