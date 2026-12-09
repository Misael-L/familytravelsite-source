import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { PaymentAck } from '@family/backend/lib/costs/paymentCommand';
import type { SettlementBatchAck } from '@family/backend/lib/costs/settlementBatch';
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import {
  checkedPaymentResult,
  parseRetainedPayment,
  paymentRecoveryFailure,
  type RetainedPayment,
} from './paymentOriginal';
export function paymentObservation(p: RetainedPayment) {
  if (p.format === 'family.payment-original.v1' || p.format === 'family.settlement-batch-original.v1')
    return p.command.context.observation;
  if (p.command.kind === 'propose') return p.command.context.business.observation;
  if (!p.proposal) throw paymentRecoveryFailure();
  return p.proposal.original_business.observation;
}
function businessAck(o: ReturnType<typeof checkedPaymentResult>): PaymentAck | SettlementBatchAck | null {
  const a = o.acknowledgement;
  if (!a) return null;
  if (a.format === 'family.payment-ack.v1' || a.format === 'family.settlement-batch-ack.v1') return a;
  return a.result;
}
/** A receipt is historical evidence. A complete current cohort must reach all observed clocks and checked effects. */
export function checkedPaymentCurrent(raw: unknown, result: unknown, original: RetainedPayment, scope: ExpenseScope) {
  const p = parseRetainedPayment(original),
    o = checkedPaymentResult(result, p),
    current = parseSettlementSnapshot(raw),
    observed = paymentObservation(p),
    ack = businessAck(o);
  if (
    o.status === 'unknown' ||
    expenseIdentity(o.current_scope) !== expenseIdentity(scope) ||
    expenseIdentity(current.scope) !== expenseIdentity(scope) ||
    current.trip_revision < observed.trip_revision ||
    current.trip_revision < (ack?.trip_revision_after ?? 0) ||
    BigInt(current.expenses.collection_revision) < BigInt(observed.expense_collection_revision) ||
    BigInt(current.payment_collection_revision) < BigInt(observed.payment_collection_revision)
  )
    throw paymentRecoveryFailure();
  if (ack) checkPaymentEffects(current, ack);
  return current;
}
function checkPaymentEffects(
  current: ReturnType<typeof parseSettlementSnapshot>,
  ack: PaymentAck | SettlementBatchAck
) {
  if (
    BigInt(current.payment_collection_revision) < BigInt(ack.payment_collection_revision_after) ||
    (ack.format === 'family.settlement-batch-ack.v1' &&
      BigInt(current.expenses.collection_revision) < BigInt(ack.expense_collection_revision))
  )
    throw paymentRecoveryFailure();
  const exactGeneration = current.payment_collection_revision === ack.payment_collection_revision_after;
  if (ack.format === 'family.payment-ack.v1' && !ack.state_after) {
    if (exactGeneration && current.payments.some((v) => v.id === ack.payment_id)) throw paymentRecoveryFailure();
    return;
  }
  const effects = ack.format === 'family.payment-ack.v1' ? (ack.state_after ? [ack.state_after] : []) : ack.payments;
  for (const expected of effects) {
    const actual = current.payments.find((v) => v.id === expected.id);
    if (
      (exactGeneration && expenseIdentity(actual ?? null) !== expenseIdentity(expected)) ||
      (actual &&
        (BigInt(actual.revision) < BigInt(expected.revision) ||
          (actual.revision === expected.revision && expenseIdentity(actual) !== expenseIdentity(expected))))
    )
      throw paymentRecoveryFailure();
  }
}
