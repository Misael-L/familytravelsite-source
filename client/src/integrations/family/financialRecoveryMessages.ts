import {
  domainRecoveryMessage as message,
  type DomainRecoveryPart,
  type RetainedRecoveryMessage,
} from './retainedRecoveryMessages';
export type FinancialRecoverySubject =
  | 'expense'
  | 'expenseReview'
  | 'fx'
  | 'fxReview'
  | 'receipt'
  | 'receiptReview'
  | 'bundle'
  | 'bundleReview'
  | 'payment'
  | 'settlement';
const catalogue = {
  expense: 'costs.exact.expense',
  receipt: 'costs.receipts.one',
  payment: 'costs.payment',
  settlement: 'budget.settlement',
} as const;
export function financialRecoverySubject(subject: FinancialRecoverySubject): RetainedRecoveryMessage {
  return subject === 'expense' || subject === 'receipt' || subject === 'payment' || subject === 'settlement'
    ? { key: catalogue[subject] }
    : message(subject);
}
export const financialRecoveryText = (
  part: DomainRecoveryPart,
  subject: FinancialRecoverySubject
): RetainedRecoveryMessage => message(part, { subject: financialRecoverySubject(subject) });
export const financialRecoveryResult = (
  subject: FinancialRecoverySubject,
  status: 'committed' | 'cancelled'
): RetainedRecoveryMessage =>
  financialRecoveryText(status === 'cancelled' ? 'cancelledSubject' : 'confirmedSubject', subject);
