import { parseExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import { parseExpenseReviewOriginal } from '@family/backend/lib/costs/expenseReviewClient';
import { expenseReviewPort } from '@family/backend/supabase/expenseReviewRpc';
import { createExpenseRpc, expenseCommandPort } from '@family/backend/supabase/expenseRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createReceiptRpc } from '@family/backend/supabase/receiptRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { creationAffects } from './creationIntentQueue';
import { expenseArchiveSnapshot } from './expenseCommandArchive';
import { expenseCommandFailure, expenseCommandQueue } from './expenseCommandOriginal';
import { ExpenseCommandSession, type ExpenseCommandEnvironment } from './expenseCommandSession';
import type { ExpenseFinancialCurrentEnvironment } from './expenseFinancialCurrent';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import { expenseReviewArchiveSnapshot } from './expenseReviewArchive';
import { expenseReviewQueue } from './expenseReviewOriginal';
import { ExpenseReviewSession, type ExpenseReviewEnvironment } from './expenseReviewSession';
import {
  financialRecoveryText as financial,
  financialRecoveryResult as financialResult,
} from './financialRecoveryMessages';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import type { FamilyFrontendRepository } from './repository';
import { domainRecoveryMessage as message } from './retainedRecoveryMessages';

type Environment = PlannerSessionEnvironment & {
  expenseFx?: boolean;
  prepareFinancialFxCurrent?: ExpenseFinancialCurrentEnvironment['prepareFxCurrent'];
  prepareExpense?: ExpenseCommandEnvironment['prepareCurrent'];
  receiptCommands?: boolean;
  prepareFinancialReceipt?: ExpenseCommandEnvironment['prepareReceiptCurrent'];
  prepareExpenseReview?: ExpenseReviewEnvironment['prepareCurrent'];
};
type Capture = ReturnType<typeof capturePlannerSessionContext>;
type ExpenseOriginal = ReturnType<typeof parseExpenseOriginal>;
type ReviewOriginal = ReturnType<typeof parseExpenseReviewOriginal>;
type Candidate = {
  row: QueuedMutation;
  original: ExpenseOriginal | ReviewOriginal;
  reviewing: boolean;
  journal?: OriginalCommandEntry;
};
async function queueSnapshot(c: Capture) {
  const { owner } = c;
  return owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY),
  }));
}
function selectRow(before: Awaited<ReturnType<typeof queueSnapshot>>, trip: string, native: number) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) return null;
  const pending = Object.entries(domains).flatMap(([domain, entries]) =>
    entries
      .filter((e) => e.state === 'pending' && creationAffects(e.row, trip, native))
      .map((entry) => ({ domain, entry }))
  );
  const live = before.rows.filter((r) => creationAffects(r, trip, native));
  if (
    live.length > 1 ||
    pending.length > 1 ||
    (!live.length && !pending.length) ||
    pending.some((e) => !['expense_commands', 'expense_reviews'].includes(e.domain))
  )
    return null;
  const row = pending[0]?.entry.row ?? live[0];
  if (!row || typeof row.url !== 'string' || (live.length && !same(live[0], row)) || row.status === 'syncing')
    return null;
  return row;
}
function parseCandidate(row: QueuedMutation, native: number): Candidate | null {
  try {
    const reviewing = row.url.includes('/family/expense-reviews/');
    const original = reviewing ? parseExpenseReviewOriginal(row.body) : parseExpenseOriginal(row.body);
    const matches = reviewing
      ? expenseReviewQueue.matches(row, original as ReviewOriginal, native)
      : expenseCommandQueue.matches(row, original as ExpenseOriginal, native);
    return matches ? { row, original, reviewing } : null;
  } catch {
    return null;
  }
}
async function discover(c: Capture, trip: string, active: () => void) {
  const { native, layer, source, owner } = c;
  if (native === undefined || layer !== 'published') return null;
  const actor = await c.checkSession(() => {});
  active();
  const before = await queueSnapshot(c);
  active();
  const row = selectRow(before, trip, native),
    candidate = row && parseCandidate(row, native);
  if (!candidate) return null;
  const s = candidate.original.command.scope;
  if (
    candidate.original.source_url !== source ||
    s.trip_id !== trip ||
    s.user_id !== actor.userId ||
    s.family_id !== actor.familyId ||
    s.person_id !== actor.personId
  )
    return null;
  const archive = candidate.reviewing ? await expenseReviewArchiveSnapshot(owner) : await expenseArchiveSnapshot(owner);
  active();
  if (!same(archive.rows, before.rows) || !same(archive.meta, before.meta)) throw expenseCommandFailure();
  const opening = await stayAuthIdentity();
  active();
  if (opening.user_id !== s.user_id) throw expenseCommandFailure();
  const stable = await queueSnapshot(c);
  active();
  if (!same(stable, before)) throw expenseCommandFailure();
  return { candidate: { ...candidate, journal: archive.entries.find((e) => e.id === row.id) }, opening };
}
function recoveryEngine(
  repo: FamilyFrontendRepository,
  env: Environment,
  candidate: Candidate,
  call: ReturnType<typeof createExpenseRpc>,
  disposed: () => boolean
) {
  const { original, row, reviewing, journal } = candidate;
  const common = {
      source: env.source,
      disposed,
      expenseFx: env.expenseFx,
      prepareFxCurrent: env.prepareFinancialFxCurrent,
    },
    financialRead = () =>
      env.receiptCommands
        ? withFamilyOperationContext(
            {
              assertCurrent: () => {
                if (disposed()) throw expenseCommandFailure();
              },
            },
            () => createReceiptRpc()('get_family_expense_snapshot_v2', { p_trip_id: original.command.scope.trip_id })
          )
        : call('get_family_expense_snapshot_v1', { p_trip_id: original.command.scope.trip_id });
  if (reviewing)
    return new ExpenseReviewSession(
      repo,
      { ...common, prepareCurrent: env.prepareExpenseReview, prepareReceiptCurrent: env.prepareFinancialReceipt },
      original as ReviewOriginal,
      { reviews: expenseReviewPort(call), readCurrent: financialRead, expected: row, cold: true }
    );
  const prepareCurrent =
    env.prepareExpense &&
    (async (...args: Parameters<NonNullable<Environment['prepareExpense']>>) => {
      if (journal?.state === 'pending' && args[1].status === 'proposed')
        throw expenseCommandFailure(
          'The expense proposal is still awaiting withdrawal. The cancellation remains retained.'
        );
      return env.prepareExpense(...args);
    });
  return new ExpenseCommandSession(
    repo,
    { ...common, prepareCurrent, prepareReceiptCurrent: env.prepareFinancialReceipt },
    original as ExpenseOriginal,
    {
      commands: expenseCommandPort(call),
      readCurrent: financialRead,
      expected: row,
      cold: true,
    }
  );
}
type RecoveryRun = (action: 'check' | 'retry' | 'cancel') => Promise<PlannerRecoveryResult>;

function recoveryTask(c: Candidate, session: string, run: RecoveryRun): RetainedTask {
  const { original: p, row, reviewing, journal } = c,
    cancellation = journal?.state === 'pending',
    retry = !journal && session === p.command.scope.session_id;
  const review = reviewing ? (p as ReviewOriginal) : null,
    command = reviewing ? null : (p as ExpenseOriginal).command;
  return {
    domain: 'expense',
    name:
      review?.proposal.original.desired?.name ??
      command?.desired?.name ??
      financial('nameSubject', reviewing ? 'expenseReview' : 'expense'),
    action: review ? (review.command.accept ? 'approve' : 'reject') : command.action,
    checkLabel: financial('checkSubject', reviewing ? 'expenseReview' : 'expense'),
    retryLabel: financial(
      cancellation ? 'retryCancelSubject' : retry ? 'retrySubject' : 'checkSubject',
      reviewing ? 'expenseReview' : 'expense'
    ),
    ...(cancellation ? { intent: 'cancel-command' as const } : {}),
    settlementMessage: (status) =>
      reviewing
        ? status === 'cancelled'
          ? message('reviewCancelled')
          : financial(review.command.accept ? 'reviewApproved' : 'reviewRejected', 'expenseReview')
        : financialResult('expense', status),
    creation: {
      operation_id: row.id,
      label: financial('cancelSubject', reviewing ? 'expenseReview' : 'expense'),
      ariaLabel: financial('decisionSubject', reviewing ? 'expenseReview' : 'expense'),
      description: message(reviewing ? 'expenseReviewHelp' : 'expenseChangeHelp'),
      prepare: async () => ({
        original: structuredClone(row),
        check: () => run('check'),
        cancel: async () => {
          const result = await run('cancel');
          if (result === 'unknown')
            throw expenseCommandFailure('Cancellation remains unresolved. Its original is retained.');
          return result;
        },
      }),
    },
    check: () => run('check'),
    retry: () => run(cancellation ? 'cancel' : retry ? 'retry' : 'check'),
  };
}
/** Discovery never sends a business command and does not need an already published native Trip. */
export function createPlannerExpenseRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: Environment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const captured = capturePlannerSessionContext(repo, trip, env, () => expenseCommandFailure());
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        captured.check();
        if (!expenseCommandQualificationEnabled() || !visible() || signal?.aborted) throw expenseCommandFailure();
      };
      active();
      const found = await discover(captured, trip, active);
      if (!found) return null;
      const { candidate, opening } = found,
        rpc = createExpenseRpc(opening);
      const call: typeof rpc = (name, args) =>
        withFamilyOperationContext({ assertCurrent: active }, () => rpc(name, args));
      const engine = recoveryEngine(repo, env, candidate, call, () => {
        try {
          active();
          return false;
        } catch {
          return true;
        }
      });
      const run: RecoveryRun = async (action) => {
        active();
        const auth = await stayAuthIdentity();
        active();
        if (!same(auth, opening)) throw expenseCommandFailure();
        const result = action === 'retry' ? await engine.retry() : await engine.reconcile(action === 'cancel');
        if (result.status === 'none') throw expenseCommandFailure();
        return result.status;
      };
      const task = recoveryTask(candidate, opening.session_id, run),
        prepare = task.creation.prepare;
      task.creation.prepare = async () => {
        active();
        return prepare();
      };
      return task;
    },
  };
}
