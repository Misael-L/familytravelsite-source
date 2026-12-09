import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { PaymentGovernanceOriginal, PaymentProposal } from '@family/backend/lib/costs/paymentGovernance';
import type { SettlementGovernanceOriginal, SettlementProposal } from '@family/backend/lib/costs/settlementGovernance';
import { expenseCommandFailure as reviewFailure } from './expenseCommandOriginal';
import { paymentRecoveryFailure } from './paymentOriginal';
import type { PaymentRecoveryResult } from './paymentRecoverySession';
export type FinancialProposalOriginal = PaymentGovernanceOriginal | SettlementGovernanceOriginal;
export type FinancialProposalRow = {
  kind: 'payment' | 'settlement';
  proposal_id: string;
  command_sha256: string;
  author_person_id: string;
  can_review: boolean;
  label: string;
};
export type FinancialProposalSelection =
  { kind: 'payment'; proposal: PaymentProposal } | { kind: 'settlement'; proposal: SettlementProposal };
export type FinancialProposalChoice = { action: 'approve' | 'reject' | 'withdraw'; note: string | null };
type Port = {
  ready: () => void;
  check: () => void;
  list: () => Promise<FinancialProposalRow[]>;
  detail: (row: FinancialProposalRow) => Promise<FinancialProposalSelection>;
  prepare: (
    selection: FinancialProposalSelection,
    operation: string,
    choice: FinancialProposalChoice
  ) => FinancialProposalOriginal;
  submit: (original: FinancialProposalOriginal) => Promise<PaymentRecoveryResult>;
};
/** One mounted list/detail view, one freshly checked immutable decision and one retained dispatch. */
export function createPaymentProposalReviewSession(port: Port) {
  let closed = false,
    generation = 0,
    rows: FinancialProposalRow[] = [],
    selected: FinancialProposalSelection | undefined,
    chosen: FinancialProposalChoice | undefined,
    reviewed: Promise<FinancialProposalOriginal> | undefined,
    original: FinancialProposalOriginal | undefined,
    result: Promise<PaymentRecoveryResult> | undefined;
  let state: 'idle' | 'reviewing' | 'reviewed' | 'sending' | 'held' | 'complete' = 'idle';
  const operation = crypto.randomUUID();
  const check = () => {
    port.check();
    if (closed) throw paymentRecoveryFailure();
  };
  const ready = () => {
    check();
    port.ready();
    if (chosen) throw reviewFailure('The original decision is held. Close this panel and check Trip recovery.');
  };
  return {
    close() {
      closed = true;
      generation++;
    },
    state: () => state,
    async list() {
      ready();
      const request = ++generation;
      selected = undefined;
      const value = await port.list();
      ready();
      if (request !== generation) throw paymentRecoveryFailure();
      rows = value;
      return rows;
    },
    async select(row: FinancialProposalRow) {
      ready();
      if (!rows.includes(row)) throw paymentRecoveryFailure();
      const request = ++generation;
      selected = undefined;
      const value = await port.detail(row);
      ready();
      if (
        request !== generation ||
        value.kind !== row.kind ||
        value.proposal.proposal_id !== row.proposal_id ||
        value.proposal.command_sha256 !== row.command_sha256 ||
        value.proposal.author_person_id !== row.author_person_id
      )
        throw reviewFailure('This proposal changed. Reload the proposals before reviewing it.');
      selected = value;
      return value;
    },
    review(selection: FinancialProposalSelection, raw: FinancialProposalChoice) {
      try {
        check();
        if (
          !raw ||
          Object.keys(raw).sort().join(',') !== 'action,note' ||
          !['approve', 'reject', 'withdraw'].includes(raw.action) ||
          !(
            raw.note === null ||
            (typeof raw.note === 'string' && new TextEncoder().encode(raw.note).length <= 20000)
          ) ||
          (raw.action === 'withdraw' && raw.note !== null)
        )
          throw paymentRecoveryFailure();
        if (chosen) {
          if (selection !== selected || expenseIdentity(chosen) !== expenseIdentity(raw) || reviewed === undefined)
            throw paymentRecoveryFailure();
          return reviewed;
        }
        ready();
        if (selection !== selected) throw paymentRecoveryFailure();
        const p = selection.proposal,
          self = p.author_person_id === p.scope.person_id;
        if (p.resolution !== null || (raw.action === 'withdraw' ? !self : self || !p.can_review))
          throw reviewFailure('This proposal is not available for that decision.');
        chosen = Object.freeze({ ...raw });
        const choice = chosen,
          captured = selection;
        state = 'reviewing';
        reviewed = Promise.resolve().then(async () => {
          try {
            check();
            port.ready();
            const row = rows.find((r) => r.kind === captured.kind && r.proposal_id === captured.proposal.proposal_id);
            if (!row) throw paymentRecoveryFailure();
            const fresh = await port.detail(row);
            check();
            port.ready();
            if (expenseIdentity(fresh) !== expenseIdentity(captured))
              throw reviewFailure('This proposal changed. Close and reload before deciding.');
            const prepared = port.prepare(fresh, operation, choice),
              command = prepared.command;
            if (
              command.kind === 'propose' ||
              command.operation_id !== operation ||
              command.proposal_id !== p.proposal_id ||
              command.command_sha256 !== p.command_sha256 ||
              expenseIdentity(command.scope) !== expenseIdentity(p.scope) ||
              expenseIdentity(prepared.proposal) !== expenseIdentity(fresh.proposal) ||
              (choice.action === 'withdraw'
                ? command.kind !== 'withdraw'
                : command.kind !== 'review' ||
                  command.accept !== (choice.action === 'approve') ||
                  command.note !== choice.note)
            )
              throw paymentRecoveryFailure();
            original = prepared;
            state = 'reviewed';
            return prepared;
          } catch (error) {
            state = 'held';
            throw error;
          }
        });
        return reviewed;
      } catch (error) {
        return Promise.reject(error);
      }
    },
    submit() {
      try {
        check();
        if (result !== undefined) return result;
        if (!original || state !== 'reviewed') throw paymentRecoveryFailure();
        port.ready();
        const prepared = original;
        state = 'sending';
        result = Promise.resolve().then(async () => {
          try {
            check();
            port.ready();
            const outcome = await port.submit(prepared);
            check();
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
export type PaymentProposalReviewSession = ReturnType<typeof createPaymentProposalReviewSession>;
