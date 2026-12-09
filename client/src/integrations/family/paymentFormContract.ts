import { expenseId, expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parsePaymentDesired,
  type PaymentDesired,
  type PaymentOriginal,
} from '@family/backend/lib/costs/paymentCommand';
import type { PaymentGovernanceOriginal } from '@family/backend/lib/costs/paymentGovernance';
import { parseSettlementContextQuery, type SettlementBatchOriginal } from '@family/backend/lib/costs/settlementBatch';
import type { SettlementGovernanceOriginal } from '@family/backend/lib/costs/settlementGovernance';
import {
  calculateSettlementSnapshot,
  parseSettlementSnapshot,
  type SettlementSnapshot,
} from '@family/backend/lib/costs/settlementSnapshot';
import { paymentRecoveryFailure } from './paymentOriginal';
export type DirectPaymentOriginal = PaymentOriginal | SettlementBatchOriginal;
export type PaymentAuthorOriginal = DirectPaymentOriginal | PaymentGovernanceOriginal | SettlementGovernanceOriginal;
export type PaymentPublication = 'direct' | 'propose';
/** Business facts only. This never manufactures Direct authority from a proposal. */
export function paymentAuthorFacts(original: PaymentAuthorOriginal) {
  if (original.format === 'family.payment-original.v1')
    return { kind: 'payment' as const, ...original.command.context };
  if (original.format === 'family.settlement-batch-original.v1')
    return { kind: 'settlement' as const, ...original.command.context };
  if (original.command.kind !== 'propose') throw paymentRecoveryFailure();
  if (original.format === 'family.payment-governance-original.v1')
    return { kind: 'payment' as const, ...original.command.context.business };
  return { kind: 'settlement' as const, ...original.command.context.business };
}
export function paymentAuthorPublication(original: PaymentAuthorOriginal): PaymentPublication {
  return original.format === 'family.payment-original.v1' || original.format === 'family.settlement-batch-original.v1'
    ? 'direct'
    : 'propose';
}
export type PaymentFormInput =
  | { kind: 'payment'; payment_id: string; desired: PaymentDesired | null }
  | {
      kind: 'settlement';
      mode: 'quick' | 'all';
      selection: { from_person_id: string; to_person_id: string } | null;
      metadata: { settled_on: string | null; note: string | null };
    };
export function snapshotPaymentFormInput(raw: PaymentFormInput, trip: string): PaymentFormInput {
  if (!raw || typeof raw !== 'object') throw paymentRecoveryFailure();
  if (raw.kind === 'payment') {
    if (Object.keys(raw).sort().join(',') !== 'desired,kind,payment_id') throw paymentRecoveryFailure();
    return Object.freeze({
      kind: 'payment',
      payment_id: expenseId(raw.payment_id),
      desired: parsePaymentDesired(raw.desired),
    });
  }
  if (raw.kind !== 'settlement' || Object.keys(raw).sort().join(',') !== 'kind,metadata,mode,selection')
    throw paymentRecoveryFailure();
  const q = parseSettlementContextQuery({
    trip_id: expenseId(trip),
    mode: raw.mode,
    selection: raw.selection,
    metadata: raw.metadata,
  });
  return Object.freeze({ kind: 'settlement', mode: q.mode, selection: q.selection, metadata: q.metadata });
}
/** A mounted form cannot silently adopt a different full financial generation. */
export function assertPaymentFormObservation(original: PaymentAuthorOriginal, raw: SettlementSnapshot) {
  const s = parseSettlementSnapshot(raw),
    c = paymentAuthorFacts(original),
    o = c.observation;
  if (
    expenseIdentity(original.command.scope) !== expenseIdentity(s.scope) ||
    o.trip_revision !== s.trip_revision ||
    o.expense_collection_revision !== s.expenses.collection_revision ||
    o.payment_collection_revision !== s.payment_collection_revision
  )
    throw paymentRecoveryFailure();
  if (c.kind === 'payment') {
    const prior = s.payments.find((p) => p.id === c.payment_id),
      state = c.state;
    if ((state === null) !== !prior || (state && prior && state.revision !== prior.revision))
      throw paymentRecoveryFailure();
    const desired = c.desired;
    if (
      desired?.fx_selection.mode === 'replace' &&
      expenseIdentity(desired.fx_selection.target) !== expenseIdentity(s.currency)
    )
      throw paymentRecoveryFailure();
  } else {
    const summary = calculateSettlementSnapshot(s),
      expected = {
        format: 'family.settlement-money.v1',
        currency: summary.currency,
        status: summary.status,
        reasons: summary.reasons,
        money: summary.money,
      };
    if (
      expenseIdentity(c.money) !== expenseIdentity(expected) ||
      !('context' in original.command && original.command.context.admission.commands) ||
      c.blockers.length
    )
      throw paymentRecoveryFailure();
  }
  return original;
}
