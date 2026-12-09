import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { ExpensePlanningDeleteProposal } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import { expenseCommandFailure as reviewFailure } from './expenseCommandOriginal';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
type Reviews = NonNullable<PlannerExpenseWorkspace['fx']>['reviews'];
export type FxReviewDetail = Awaited<ReturnType<Reviews['detail']>>;
export type FxReviewRow =
  | (Awaited<ReturnType<Reviews['list']>>['payload']['proposals'][number] & {
      deletion: boolean;
      planningRemoval?: false;
    })
  | (ExpensePlanningDeleteProposal & { deletion: true; planningRemoval: true; action: 'delete' });
export type FxReviewSelection =
  | { deletion: boolean; access: FxReviewDetail; planningRemoval?: false }
  | { deletion: true; planningRemoval: true; planningProposal: ExpensePlanningDeleteProposal; access?: never };
type Result =
  | Awaited<ReturnType<Reviews['command']>>
  | Awaited<ReturnType<NonNullable<PlannerExpenseWorkspace['planningRemoval']>['review']>>;
type Decision = 'approve' | 'reject' | 'withdraw';
function prepareReviewDecision(
  workspace: PlannerExpenseWorkspace,
  selection: FxReviewSelection,
  decision: Decision,
  note: string | null
) {
  let work: () => Promise<Result>;
  let operation: string;
  if (selection.planningRemoval) {
    const p = selection.planningProposal,
      removal = workspace.planningRemoval;
    if (!removal || p.resolution !== null || (decision === 'withdraw' ? !p.can_withdraw : !p.can_review))
      throw reviewFailure('This proposal is not available for a decision.');
    operation = crypto.randomUUID();
    work = () => removal.review(p, { operation_id: operation, decision, note });
  } else {
    const access = selection.access;
    if (
      decision === 'withdraw' ||
      access.payload.resolution !== null ||
      !access.payload.can_review ||
      !access.admission.commands
    )
      throw reviewFailure('This proposal is not available for a decision.');
    const fx = workspace.fx;
    if (!fx) throw expenseFxFailure();
    const review = selection.deletion ? fx.deletionReviews : fx.reviews,
      original = review.prepare(access, { accept: decision === 'approve', note });
    operation = original.command.operation_id;
    work = () => review.command(original, 'submit');
  }
  return { work, operation };
}
function assertReviewAcknowledgement(result: Result, operation: string, decision: Decision) {
  if (result.status === 'committed' && 'outcome' in result) {
    const ack = result.outcome.acknowledgement;
    if (
      !ack ||
      !('decision' in ack) ||
      expenseIdentity(ack.operation_id) !== expenseIdentity(operation) ||
      ack.decision !== (decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'withdrawn')
    )
      throw expenseFxFailure();
  }
}
async function selectReviewRow(
  workspace: PlannerExpenseWorkspace,
  row: FxReviewRow,
  planningMode: boolean,
  ready: () => void,
  port: (deletion: boolean) => Reviews
): Promise<FxReviewSelection> {
  if (row.planningRemoval) {
    const removal = workspace.planningRemoval;
    if (!planningMode || !removal) throw expenseFxFailure();
    const proposal = await removal.proposal(row.proposal_id);
    ready();
    if (proposal.command_sha256 !== row.command_sha256 || proposal.proposal_id !== row.proposal_id)
      throw reviewFailure('This proposal changed. Reload before reviewing.');
    return { deletion: true, planningRemoval: true, planningProposal: proposal };
  } else {
    const access = await port(row.deletion).detail(row.proposal_id);
    ready();
    if (access.payload.proposal_id !== row.proposal_id || access.payload.command_sha256 !== row.command_sha256)
      throw reviewFailure('This proposal changed. Reload the proposals before reviewing it.');
    return { deletion: row.deletion, access };
  }
}
/** One visible reviewer owns its observed dialect and one immutable decision; close never replaces a retained request. */
export function createFxExpenseReviewSession(workspace: PlannerExpenseWorkspace, checkView: () => void) {
  let closed = false,
    selected: FxReviewSelection | null = null;
  const planningMode = costsPlanningRemovalQualified();
  let attempt: {
    selected: FxReviewSelection;
    decision: 'approve' | 'reject' | 'withdraw';
    note: string | null;
    promise: Promise<Result>;
  } | null = null;
  const check = () => {
    checkView();
    if (
      closed ||
      !workspace.current() ||
      !workspace.fx ||
      !expenseFxRecoveryQualificationEnabled() ||
      planningMode !== costsPlanningRemovalQualified() ||
      (planningMode && !workspace.planningRemoval)
    )
      throw reviewFailure('This expense review ended. Reopen the current Trip.');
  };
  const ready = () => {
    check();
    if (attempt) throw reviewFailure('Check the original decision through Trip recovery.');
  };
  const port = (deletion: boolean) => {
    check();
    const fx = workspace.fx;
    if (!fx) throw expenseFxFailure();
    return deletion ? fx.deletionReviews : fx.reviews;
  };
  const decide = (
    selection: FxReviewSelection,
    decision: 'approve' | 'reject' | 'withdraw',
    note: string | null
  ): Promise<Result> => {
    try {
      check();
      if (attempt) {
        if (attempt.selected !== selection || attempt.decision !== decision || attempt.note !== note)
          throw reviewFailure('The original decision is held. Do not replace it.');
        return attempt.promise;
      }
      if (
        selection !== selected ||
        !(
          note === null ||
          (typeof note === 'string' &&
            new TextEncoder().encode(note).length <= (selection.planningRemoval ? 2000 : 20000))
        )
      )
        throw expenseFxFailure();
      const { work, operation } = prepareReviewDecision(workspace, selection, decision, note);
      const promise = Promise.resolve().then(async () => {
        check();
        const result = await work();
        check();
        assertReviewAcknowledgement(result, operation, decision);
        return result;
      });
      attempt = { selected: selection, decision, note, promise };
      return promise;
    } catch (error) {
      return Promise.reject(error);
    }
  };
  return {
    current() {
      try {
        check();
        return true;
      } catch {
        return false;
      }
    },
    close() {
      closed = true;
      workspace.close();
    },
    held: () => attempt !== null,
    async list(): Promise<FxReviewRow[]> {
      ready();
      selected = null;
      const [changes, removals, planning] = await Promise.all([
        port(false).list(),
        port(true).list(),
        planningMode ? workspace.planningRemoval?.proposals() : undefined,
      ]);
      ready();
      return [
        ...changes.payload.proposals.map((row) => ({ ...row, deletion: false })),
        ...removals.payload.proposals.map((row) => ({ ...row, deletion: true })),
        ...(planning?.proposals.map((row) => ({
          ...row,
          deletion: true as const,
          action: 'delete' as const,
          planningRemoval: true as const,
        })) ?? []),
      ];
    },
    async select(row: FxReviewRow) {
      ready();
      selected = null;
      selected = await selectReviewRow(workspace, row, planningMode, ready, port);
      return selected;
    },
    decide: (selection: FxReviewSelection, accept: boolean, note: string | null) =>
      typeof accept === 'boolean'
        ? decide(selection, accept ? 'approve' : 'reject', note)
        : Promise.reject(expenseFxFailure()),
    withdraw: (selection: FxReviewSelection, note: string | null) =>
      selection.planningRemoval ? decide(selection, 'withdraw', note) : Promise.reject(expenseFxFailure()),
  };
}
export type FxExpenseReviewSession = ReturnType<typeof createFxExpenseReviewSession>;
