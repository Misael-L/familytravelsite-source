/** Transient presentation only: never persisted in a command, journal or export. */
export const retainedRecoveryParts = [
  'title',
  'original',
  'check',
  'retry',
  'retryCancel',
  'inspect',
  'notRetryable',
  'unknownSave',
  'unknownCancel',
  'actionFailed',
  'proposed',
  'rejected',
  'superseded',
  'committed',
  'cancelBooking',
  'cancelPlanner',
  'cancelRestore',
  'cancelStay',
  'cancelPacking',
  'draftCancelled',
  'bookingDecision',
  'plannerDecision',
  'cancelBookingSave',
  'cancelPlannerSave',
  'bookingCancelHelp',
  'plannerCancelHelp',
  'confirmTitle',
  'keep',
  'confirm',
] as const;
export type RetainedRecoveryPart = (typeof retainedRecoveryParts)[number];
export const domainRecoveryParts = [
  'expenseReview',
  'fx',
  'fxReview',
  'receiptReview',
  'bundle',
  'bundleReview',
  'nameSubject',
  'checkSubject',
  'retrySubject',
  'retryCancelSubject',
  'cancelSubject',
  'decisionSubject',
  'confirmedSubject',
  'cancelledSubject',
  'reviewCancelled',
  'reviewApproved',
  'reviewRejected',
  'oldSession',
  'expenseReviewHelp',
  'expenseChangeHelp',
  'reviewHelp',
  'fxChangeHelp',
  'bundleChangeHelp',
  'receiptChangeHelp',
  'paymentCancelHelp',
  'paymentProposed',
  'paymentSuperseded',
  'paymentApproved',
  'paymentRejected',
  'paymentWithdrawn',
  'paymentCancelled',
  'paymentConfirmed',
  'packingTitle',
  'cancelBagQuestion',
  'cancelRestoreQuestion',
  'bagCancelled',
  'restoreCancelled',
  'bagCommitted',
  'restoreCommitted',
  'findParent',
  'noParent',
  'parentQuestion',
  'parentRestore',
  'childCommitted',
  'parentRestored',
  'parentUnknown',
  'cancelBagRestore',
  'cancelListRestore',
  'cancelBagChange',
  'cancelItemRestore',
  'newQuestion',
  'prepareNew',
  'prepareNewList',
  'prepareNewBag',
  'prepareNewItem',
  'more',
  'exportHelp',
  'keep',
  'refresh',
] as const;
export type DomainRecoveryPart = (typeof domainRecoveryParts)[number];
type CatalogueKey =
  | `share.family.${'recoveryPublic' | 'recoveryInvitation' | 'recoveryAcceptance' | 'recoveryConfirmed' | 'recoveryCancelled'}`
  | 'trip.settings.title'
  | `members.family.${'addGuest' | 'renameGuest' | 'ownership' | 'join' | 'retire' | 'inspect' | 'cancelRequest' | 'withdraw' | 'unknown' | 'saved' | 'cancelled'}`
  | 'costs.exact.expense'
  | 'costs.receipts.one'
  | 'costs.payment'
  | 'budget.settlement'
  | 'costs.planningGovernance.title'
  | 'costs.planningGovernance.cancelHelp'
  | 'costs.planningGovernance.submitted'
  | 'costs.planningGovernance.superseded'
  | 'costs.planningGovernance.statusApproved'
  | 'costs.planningGovernance.statusRejected'
  | 'costs.planningGovernance.statusWithdrawn'
  | 'costs.planning.stopped';
export type RecoveryParams = Record<string, string | number | RetainedRecoveryMessage>;
export type RetainedRecoveryMessage =
  | {
      key: `family.recovery.${RetainedRecoveryPart}` | `family.recovery.domain.${DomainRecoveryPart}` | CatalogueKey;
      params?: RecoveryParams;
    }
  | { literal: string };
export type RecoveryText = string | RetainedRecoveryMessage;
export const recoveryMessage = (part: RetainedRecoveryPart): RetainedRecoveryMessage => ({
  key: `family.recovery.${part}`,
});
export const domainRecoveryMessage = (part: DomainRecoveryPart, params?: RecoveryParams): RetainedRecoveryMessage => ({
  key: `family.recovery.domain.${part}`,
  ...(params ? { params } : {}),
});
export const literalRecoveryMessage = (literal: string): RetainedRecoveryMessage => ({ literal });
export const toRecoveryMessage = (text: RecoveryText): RetainedRecoveryMessage =>
  typeof text === 'string' ? literalRecoveryMessage(text) : text;
export function renderRecoveryMessage(
  message: RecoveryText,
  t: (key: string, params?: Record<string, string | number>) => string
): string {
  if (typeof message === 'string') return message;
  if ('literal' in message) return message.literal;
  const params =
    message.params &&
    Object.fromEntries(
      Object.entries(message.params).map(([name, value]) => [
        name,
        typeof value === 'object' ? renderRecoveryMessage(value, t) : value,
      ])
    );
  return t(message.key, params);
}
