import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { createPaymentClient } from '@family/backend/lib/costs/paymentCommand';
import { createPaymentGovernanceClient } from '@family/backend/lib/costs/paymentGovernance';
import { createSettlementBatchClient } from '@family/backend/lib/costs/settlementBatch';
import { createSettlementGovernanceClient } from '@family/backend/lib/costs/settlementGovernance';
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import {
  createExpenseFxRpc,
  paymentCommandPort,
  paymentGovernancePort,
  settlementBatchPort,
  settlementGovernancePort,
  type ExpenseFxRpc,
} from '@family/backend/supabase/expenseFxRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { captureExpenseWorkspaceOwner } from './authenticatedExpenseWorkspace';
import { costsPaymentControlsQualified } from './costsPaymentControlsQualification';
import { costsPaymentGovernanceQualified } from './costsPaymentGovernanceQualification';
import {
  assertPaymentFormObservation,
  snapshotPaymentFormInput,
  type PaymentAuthorOriginal,
  type PaymentFormInput,
  type PaymentPublication,
} from './paymentFormContract';
import { paymentRecoveryFailure, type RetainedPayment } from './paymentOriginal';
import {
  createPaymentProposalReviewSession,
  type FinancialProposalRow,
  type FinancialProposalSelection,
} from './paymentProposalReviewSession';
import { PaymentRecoverySession } from './paymentRecoverySession';
import type { PlannerBoundaryOwner } from './plannerBoundaryOwner';
import type { PlannerCohortReads } from './plannerCohortReads';
import { retainNewPaymentOriginal } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
import { createSelectedPaymentDraft } from './selectedPaymentDraft';
type Environment = {
  authoring?: boolean;
  governance?: boolean;
  source: () => string;
  disposed: () => boolean;
  boundary: () => PlannerBoundaryOwner;
  reads: () => PlannerCohortReads;
};
export type PlannerPaymentWorkspacePort = ReturnType<typeof createPlannerPaymentWorkspacePort>;
export type PlannerPaymentWorkspace = Awaited<ReturnType<PlannerPaymentWorkspacePort['open']>>;
export function createPlannerPaymentWorkspacePort(repo: FamilyFrontendRepository, env: Environment) {
  const directAllowed = () => env.authoring !== false && costsPaymentControlsQualified();
  const governanceAllowed = () => env.governance === true && costsPaymentGovernanceQualified();
  let epoch = 0;
  const sessions = new Set<() => void>();
  return {
    reset() {
      epoch++;
      for (const close of sessions) close();
      sessions.clear();
    },
    async open(selector: number | string) {
      const generation = epoch,
        boundary = env.boundary();
      let closed = false;
      const close = () => {
        closed = true;
        sessions.delete(close);
      };
      const check = () => {
        if (
          closed ||
          generation !== epoch ||
          env.disposed() ||
          env.boundary() !== boundary ||
          !(directAllowed() || governanceAllowed())
        )
          throw paymentRecoveryFailure();
      };
      check();
      sessions.add(close);
      try {
        const opening = boundary.get(),
          head = useTripStore.getState().familyCosts;
        if (!opening || opening.layer !== 'published' || !head || boundary.getProblem()) throw paymentRecoveryFailure();
        const capture = await captureExpenseWorkspaceOwner(
          repo,
          {
            source: env.source,
            disposed: () => {
              check();
              return false;
            },
          },
          selector
        );
        const snapshot = parseSettlementSnapshot(head.snapshot),
          { trip, scope, origin } = capture;
        const local = () => {
          check();
          capture.local();
        };
        const ready = () => {
          local();
          if (
            boundary.get() !== opening ||
            useTripStore.getState().familyCosts !== head ||
            opening.trip !== trip ||
            expenseIdentity(scope) !== expenseIdentity(snapshot.scope)
          )
            throw paymentRecoveryFailure();
        };
        ready();
        const rawRpc = createExpenseFxRpc(capture.opening),
          call: ExpenseFxRpc = (name, args) =>
            withFamilyOperationContext({ assertCurrent: local }, () => rawRpc(name, args));
        const owner = { source: () => origin, scope: () => scope, assertCurrent: local, surface: 'web' as const },
          payment = createPaymentClient(paymentCommandPort(call), owner),
          settlement = createSettlementBatchClient(settlementBatchPort(call), owner),
          paymentProposals = createPaymentGovernanceClient(paymentGovernancePort(call), owner),
          settlements = createSettlementGovernanceClient(settlementGovernancePort(call), owner),
          prepared = new WeakSet<object>();
        const prepare = async (raw: PaymentFormInput, operation: string, publication: PaymentPublication) => {
          ready();
          if (publication === 'direct' ? !directAllowed() : !governanceAllowed()) throw paymentRecoveryFailure();
          const input = snapshotPaymentFormInput(raw, trip);
          await capture.fence();
          ready();
          let original: PaymentAuthorOriginal;
          try {
            const query =
              input.kind === 'settlement'
                ? { trip_id: trip, mode: input.mode, selection: input.selection, metadata: input.metadata }
                : null;
            original =
              input.kind === 'payment'
                ? publication === 'direct'
                  ? await payment.prepare(trip, input.payment_id, input.desired, operation)
                  : await paymentProposals.prepare(trip, input.payment_id, input.desired, operation)
                : publication === 'direct'
                  ? await settlement.prepare(query!, operation)
                  : await settlements.prepare(query!, operation);
          } finally {
            await capture.fence();
            ready();
          }
          assertPaymentFormObservation(original, snapshot);
          prepared.add(original);
          return original;
        };
        const commandCheck = (original: RetainedPayment) => {
          local();
          const direct =
            original.format === 'family.payment-original.v1' ||
            original.format === 'family.settlement-batch-original.v1';
          if (direct ? !directAllowed() : !governanceAllowed()) throw paymentRecoveryFailure();
        };
        const submit = async (original: RetainedPayment) => {
          ready();
          if (!prepared.has(original)) throw paymentRecoveryFailure();
          commandCheck(original);
          await capture.fence();
          ready();
          const attempt = env
            .reads()
            .beginPaymentCommand(trip, !('kind' in original.command) ? 'direct' : 'governance');
          try {
            const retained = await retainNewPaymentOriginal(
              captureWriteSession(),
              { uuid: trip, native: repo.knownViews()!.ids.register('trip', trip) },
              original,
              async () => {
                commandCheck(original);
                await attempt.beforeRetain();
                commandCheck(original);
              }
            );
            local();
            const engine = new PaymentRecoverySession(
              repo,
              {
                source: env.source,
                disposed: () => {
                  commandCheck(original);
                  return false;
                },
                prepareCurrent: (current, _outcome, guard) => {
                  local();
                  return attempt.prepareCurrent(current, guard);
                },
              },
              original,
              {
                call: (name, args) => {
                  commandCheck(original);
                  return call(name, args);
                },
                expected: retained,
                readCurrent: () => call('get_family_settlement_snapshot_v1', { p_trip_id: trip }),
              }
            );
            const result = await engine.retry();
            local();
            if (result.status === 'unknown') attempt.hold();
            return result;
          } catch (error) {
            attempt.hold();
            throw error;
          }
        };
        return {
          trip,
          snapshot,
          close,
          current: () => {
            try {
              local();
              return true;
            } catch {
              return false;
            }
          },
          directAvailable: directAllowed(),
          proposalsAvailable: governanceAllowed(),
          draft: (publication: PaymentPublication = 'direct') => {
            ready();
            if (publication === 'direct' ? !directAllowed() : !governanceAllowed()) throw paymentRecoveryFailure();
            return createSelectedPaymentDraft({
              trip,
              publication,
              prepare: (input, operation) => prepare(input, operation, publication),
              submit,
              check: local,
            });
          },
          reviews: () => {
            ready();
            const allowed = () => {
              local();
              if (!governanceAllowed()) throw paymentRecoveryFailure();
            };
            const read = async <T>(work: () => Promise<T>) => {
              allowed();
              ready();
              await capture.fence();
              ready();
              try {
                return await work();
              } finally {
                await capture.fence();
                allowed();
                ready();
              }
            };
            const detail = (row: FinancialProposalRow): Promise<FinancialProposalSelection> =>
              read(async () =>
                row.kind === 'payment'
                  ? { kind: 'payment', proposal: await paymentProposals.detail(trip, row.proposal_id) }
                  : { kind: 'settlement', proposal: await settlements.detail(trip, row.proposal_id) }
              );
            allowed();
            return createPaymentProposalReviewSession({
              check: allowed,
              ready,
              list: () =>
                read(async () => {
                  const [a, b] = await Promise.all([paymentProposals.list(trip), settlements.list(trip)]);
                  return [
                    ...a.proposals.map((p) => ({
                      kind: 'payment' as const,
                      proposal_id: p.proposal_id as string,
                      command_sha256: p.command_sha256 as string,
                      author_person_id: p.author_person_id as string,
                      can_review: p.can_review as boolean,
                      label:
                        p.action === 'delete'
                          ? 'Remove payment'
                          : p.action === 'replace'
                            ? 'Change payment'
                            : 'New payment',
                    })),
                    ...b.proposals.map((p) => ({
                      kind: 'settlement' as const,
                      proposal_id: p.proposal_id as string,
                      command_sha256: p.command_sha256 as string,
                      author_person_id: p.author_person_id as string,
                      can_review: p.can_review as boolean,
                      label: p.mode === 'all' ? 'Settle all' : 'Settle transfer',
                    })),
                  ];
                }),
              detail,
              prepare: (selection, operation, choice) => {
                allowed();
                ready();
                const decision =
                  choice.action === 'withdraw' ? null : { accept: choice.action === 'approve', note: choice.note };
                const original =
                  selection.kind === 'payment'
                    ? paymentProposals.prepareDecision(selection.proposal, operation, decision)
                    : settlements.prepareDecision(selection.proposal, operation, decision);
                prepared.add(original);
                return original;
              },
              submit,
            });
          },
        };
      } catch (error) {
        close();
        throw error;
      }
    },
  };
}
