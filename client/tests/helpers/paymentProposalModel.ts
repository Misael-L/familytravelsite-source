/** Real strict proposal DTOs and decision preparation, modeled list/detail and status results. No RPC/journal write acceptance. */
import { createPaymentGovernanceClient, parsePaymentProposal } from '@family/backend/lib/costs/paymentGovernance';
import {
  createSettlementGovernanceClient,
  parseSettlementProposal,
} from '@family/backend/lib/costs/settlementGovernance';
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import paymentWire from '../../../family-backend/tests/paymentGovernanceSqlFixture.json';
import batchWire from '../../../family-backend/tests/settlementBatchesSqlFixture.json';
import settlementWire from '../../../family-backend/tests/settlementGovernanceSqlFixture.json';
import { costsPaymentGovernanceQualified } from '../../src/integrations/family/costsPaymentGovernanceQualification';
import {
  createPaymentProposalReviewSession,
  type FinancialProposalChoice,
  type FinancialProposalOriginal,
  type FinancialProposalRow,
  type FinancialProposalSelection,
} from '../../src/integrations/family/paymentProposalReviewSession';
import type { PaymentRecoveryResult } from '../../src/integrations/family/paymentRecoverySession';
export function paymentProposalModel(
  kind: 'payment' | 'settlement' = 'payment',
  options: { author?: boolean; status?: 'committed' | 'unknown' | 'cancelled' | 'superseded'; fail?: boolean } = {}
) {
  const selection: FinancialProposalSelection =
    kind === 'payment'
      ? {
          kind: 'payment',
          proposal: parsePaymentProposal(
            structuredClone(paymentWire.records[options.author ? 'withdraw_proposal' : 'proposal'])
          ),
        }
      : {
          kind: 'settlement',
          proposal: parseSettlementProposal(
            structuredClone(settlementWire.records[options.author ? 'withdraw_proposal' : 'proposal'])
          ),
        };
  const p = selection.proposal,
    scope = p.scope;
  const business = p.original_business;
  const raw = structuredClone(
    selection.kind === 'settlement'
      ? settlementWire.cohorts.before_quick.snapshot
      : batchWire.cohorts.after_quick.snapshot
  );
  raw.scope = raw.expenses.scope = scope;
  for (const entry of raw.expenses.entries) {
    entry.state.trip_id = scope.trip_id;
    entry.fx.trip_id = scope.trip_id;
  }
  for (const payment of raw.payments) payment.trip_id = scope.trip_id;
  raw.trip_revision = raw.expenses.trip_revision = business.observation.trip_revision;
  raw.expenses.collection_revision = business.observation.expense_collection_revision;
  raw.payment_collection_revision = business.observation.payment_collection_revision;
  if (selection.kind === 'payment') {
    raw.expenses.entries = [];
    raw.expenses.receipts = [];
    raw.expenses.counts = {
      expenses: 0,
      shares: 0,
      payers: 0,
      items: 0,
      item_participants: 0,
      receipts: 0,
      fx_facts: 0,
    };
    raw.payments = selection.proposal.current_state ? [selection.proposal.current_state] : [];
    raw.payment_count = raw.payments.length;
  }
  const snapshot = parseSettlementSnapshot(raw);

  let live = true,
    ready = true;
  const reads: string[] = [],
    attempts: FinancialProposalOriginal[] = [];
  const check = () => {
    if (!live || !costsPaymentGovernanceQualified()) throw Error('Proposal view retired.');
  };
  const owner = {
      source: () => 'http://127.0.0.1:58071',
      scope: () => scope,
      assertCurrent: check,
      surface: 'web' as const,
    },
    payment = createPaymentGovernanceClient({} as never, owner),
    settlement = createSettlementGovernanceClient({} as never, owner);
  const row: FinancialProposalRow = {
    kind,
    proposal_id: p.proposal_id,
    command_sha256: p.command_sha256,
    author_person_id: p.author_person_id,
    can_review: p.can_review,
    label: kind === 'payment' ? 'New payment' : 'Settle transfer',
  };
  const port = {
    check,
    ready: () => {
      check();
      if (!ready) throw Error('Financial head changed.');
    },
    list: async () => {
      check();
      reads.push('list');
      return [row];
    },
    detail: async () => {
      check();
      reads.push('detail');
      return selection;
    },
    prepare: (s: FinancialProposalSelection, operation: string, choice: FinancialProposalChoice) =>
      s.kind === 'payment'
        ? payment.prepareDecision(
            s.proposal,
            operation,
            choice.action === 'withdraw' ? null : { accept: choice.action === 'approve', note: choice.note }
          )
        : settlement.prepareDecision(
            s.proposal,
            operation,
            choice.action === 'withdraw' ? null : { accept: choice.action === 'approve', note: choice.note }
          ),
    submit: async (original: FinancialProposalOriginal) => {
      check();
      attempts.push(original);
      if (options.fail) throw Error('Modeled reply lost.');
      const status = options.status ?? 'committed',
        c = original.command;
      const acknowledgement =
        status === 'committed' && c.kind !== 'propose'
          ? {
              format: kind === 'payment' ? 'family.payment-governance-ack.v1' : 'family.settlement-governance-ack.v1',
              operation_id: c.operation_id,
              proposal_id: c.proposal_id,
              decision: c.kind === 'withdraw' ? 'withdrawn' : c.accept ? 'approved' : 'rejected',
            }
          : null;
      return { status, outcome: { acknowledgement } } as PaymentRecoveryResult;
    },
  };
  return {
    kind,
    scope,
    snapshot,
    selection,
    row,
    port,
    session: () => createPaymentProposalReviewSession(port),
    current: () => live,
    close: () => {
      live = false;
    },
    changeHead: () => {
      ready = false;
    },
    model: () => ({
      reads,
      attempts,
      workspace_modeled: true,
      status_results_modeled: true,
      real_services: false,
      durable_business_write_qualified: false,
    }),
  };
}
