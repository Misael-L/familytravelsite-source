import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  paymentAuthorFacts,
  paymentAuthorPublication,
  snapshotPaymentFormInput,
  type PaymentAuthorOriginal,
  type PaymentFormInput,
  type PaymentPublication,
} from './paymentFormContract';
import { paymentRecoveryFailure } from './paymentOriginal';
import type { PaymentRecoveryResult } from './paymentRecoverySession';
type Port = {
  trip: string;
  publication?: PaymentPublication;
  prepare: (input: PaymentFormInput, operation: string) => Promise<PaymentAuthorOriginal>;
  submit: (original: PaymentAuthorOriginal) => Promise<PaymentRecoveryResult>;
  check: () => void;
};
/** One review, one frozen request and one first-dispatch promise for this mounted draft. */
export function createSelectedPaymentDraft(port: Port) {
  const operation = crypto.randomUUID();
  let input: PaymentFormInput | undefined,
    prepared: PaymentAuthorOriginal | undefined,
    review: Promise<PaymentAuthorOriginal> | undefined,
    result: Promise<PaymentRecoveryResult> | undefined;
  let state: 'idle' | 'reviewing' | 'reviewed' | 'sending' | 'held' | 'complete' = 'idle';
  return {
    state: () => state,
    prepare(raw: PaymentFormInput) {
      try {
        port.check();
        const next = snapshotPaymentFormInput(raw, port.trip);
        if (input) {
          if (expenseIdentity(input) !== expenseIdentity(next) || review === undefined) throw paymentRecoveryFailure();
          return review;
        }
        input = next;
        state = 'reviewing';
        review = Promise.resolve().then(async () => {
          try {
            port.check();
            prepared = await port.prepare(next, operation);
            port.check();
            if (prepared.command.operation_id !== operation || prepared.command.scope.trip_id !== port.trip)
              throw paymentRecoveryFailure();
            if (paymentAuthorPublication(prepared) !== (port.publication ?? 'direct')) throw paymentRecoveryFailure();
            const facts = paymentAuthorFacts(prepared);
            if (next.kind === 'payment') {
              if (
                facts.kind !== 'payment' ||
                facts.payment_id !== next.payment_id ||
                expenseIdentity(facts.desired) !== expenseIdentity(next.desired)
              )
                throw paymentRecoveryFailure();
            } else if (
              facts.kind !== 'settlement' ||
              facts.mode !== next.mode ||
              expenseIdentity(facts.selection) !== expenseIdentity(next.selection) ||
              expenseIdentity(facts.metadata) !== expenseIdentity(next.metadata)
            )
              throw paymentRecoveryFailure();
            state = 'reviewed';
            return prepared;
          } catch (error) {
            state = 'held';
            throw error;
          }
        });
        return review;
      } catch (error) {
        return Promise.reject(error);
      }
    },
    submit() {
      try {
        port.check();
        if (result !== undefined) return result;
        if (!prepared || state !== 'reviewed') throw paymentRecoveryFailure();
        const original = prepared;
        state = 'sending';
        result = Promise.resolve().then(async () => {
          try {
            port.check();
            const outcome = await port.submit(original);
            port.check();
            state = outcome.status === 'unknown' ? 'held' : 'complete';
            return outcome;
          } catch (error) {
            state = 'held';
            throw error;
          }
        });
        return result;
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}
