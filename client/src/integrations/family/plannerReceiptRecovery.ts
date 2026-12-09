import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createReceiptRpc, type ReceiptRpc } from '@family/backend/supabase/receiptRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { creationAffects } from './creationIntentQueue';
import type { ExpenseFinancialCurrentEnvironment } from './expenseFinancialCurrent';
import {
  financialRecoveryText as financial,
  financialRecoveryResult as financialResult,
} from './financialRecoveryMessages';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { receiptArchiveSnapshot } from './receiptArchive';
import { ReceiptCommandSession } from './receiptCommandSession';
import { parseRetainedReceipt, receiptFailure, receiptQueue, type RetainedReceipt } from './receiptOriginal';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import type { FamilyFrontendRepository } from './repository';
import { domainRecoveryMessage as message } from './retainedRecoveryMessages';

type Environment = PlannerSessionEnvironment & {
  expenseFx?: boolean;
  prepareFinancialFxCurrent?: ExpenseFinancialCurrentEnvironment['prepareFxCurrent'];
  prepareFinancialReceipt?: import('./expenseCommandSession').ExpenseCommandEnvironment['prepareReceiptCurrent'];
};
type Capture = ReturnType<typeof capturePlannerSessionContext>;
type Candidate = { row: QueuedMutation; original: RetainedReceipt; journal?: OriginalCommandEntry };
async function discover(c: Capture, trip: string, active: () => void) {
  const native = c.native;
  if (native === undefined || c.layer !== 'published') return null;
  const actor = await c.checkSession(() => {});
  active();
  const before = await receiptArchiveSnapshot(c.owner);
  active();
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
    pending.some((e) => !['receipt_commands', 'receipt_reviews'].includes(e.domain))
  )
    return null;
  const row = pending[0]?.entry.row ?? live[0];
  if (!row || row.status === 'syncing' || (live.length && !same(live[0], row))) return null;
  let original: RetainedReceipt;
  try {
    original = parseRetainedReceipt(row.body);
    if (!receiptQueue.matches(row, original, native)) return null;
  } catch {
    return null;
  }
  const s = original.command.scope;
  if (!belongs(original, trip, c.source, actor)) return null;
  const opening = await stayAuthIdentity();
  active();
  if (opening.user_id !== s.user_id) throw receiptFailure();
  const stable = await receiptArchiveSnapshot(c.owner);
  active();
  if (!same(stable, before)) throw receiptFailure();
  return { opening, candidate: { row, original, journal: before.entries.find((e) => e.id === row.id) } as Candidate };
}
function belongs(
  p: RetainedReceipt,
  trip: string,
  source: string,
  actor: { userId: string; personId: string; familyId: string }
) {
  const s = p.command.scope;
  return (
    p.source_url === source &&
    s.trip_id === trip &&
    s.user_id === actor.userId &&
    s.person_id === actor.personId &&
    s.family_id === actor.familyId
  );
}
function recoveryTask(
  candidate: Candidate,
  session: string,
  run: (action: 'check' | 'retry' | 'cancel') => Promise<PlannerRecoveryResult>
): RetainedTask {
  const { row, original, journal } = candidate,
    review = original.format === 'family.expense-receipt-review-intent.v1',
    cancellation = journal?.state === 'pending',
    retry = !journal && original.command.scope.session_id === session;
  return {
    domain: 'expense',
    name: financial('nameSubject', review ? 'receiptReview' : 'receipt'),
    action:
      original.format === 'family.expense-receipt-intent.v1'
        ? original.command.action
        : original.command.accept
          ? 'approve'
          : 'reject',
    checkLabel: financial('checkSubject', review ? 'receiptReview' : 'receipt'),
    retryLabel: financial(
      cancellation ? 'retryCancelSubject' : retry ? 'retrySubject' : 'checkSubject',
      review ? 'receiptReview' : 'receipt'
    ),
    ...(cancellation ? { intent: 'cancel-command' as const } : {}),
    settlementMessage: (status) => financialResult(review ? 'receiptReview' : 'receipt', status),
    creation: {
      operation_id: row.id,
      label: financial('cancelSubject', review ? 'receiptReview' : 'receipt'),
      ariaLabel: financial('decisionSubject', review ? 'receiptReview' : 'receipt'),
      description: message(review ? 'reviewHelp' : 'receiptChangeHelp'),
      prepare: async () => ({
        original: structuredClone(row),
        check: () => run('check'),
        cancel: async () => {
          const result = await run('cancel');
          if (result === 'unknown') throw receiptFailure();
          return result;
        },
      }),
    },
    check: () => run('check'),
    retry: () => run(cancellation ? 'cancel' : retry ? 'retry' : 'check'),
  };
}
/** Ordinary discovery identifies an exact retained receipt; inspection never dispatches a save/review. */
export function createPlannerReceiptRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: Environment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const c = capturePlannerSessionContext(repo, trip, env, receiptFailure);
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!receiptRecoveryQualificationEnabled() || !visible() || signal?.aborted) throw receiptFailure();
      };
      active();
      const found = await discover(c, trip, active);
      if (!found) return null;
      const { candidate, opening } = found,
        rpc = createReceiptRpc(opening),
        call: ReceiptRpc = (name, args) => withFamilyOperationContext({ assertCurrent: active }, () => rpc(name, args));
      const receiptPrepare = env.prepareFinancialReceipt;
      const engine = new ReceiptCommandSession(
        repo,
        {
          source: env.source,
          expenseFx: env.expenseFx,
          prepareFxCurrent: env.prepareFinancialFxCurrent,
          disposed: () => {
            active();
            return false;
          },
          prepareCurrent: receiptPrepare ? (current, _outcome, guard) => receiptPrepare(current, guard) : undefined,
        },
        candidate.original,
        { call, expected: candidate.row, cold: true }
      );
      const task = recoveryTask(candidate, opening.session_id, async (action) => {
          active();
          const current = await stayAuthIdentity();
          active();
          if (!same(current, opening)) throw receiptFailure();
          const result = action === 'retry' ? await engine.retry() : await engine.reconcile(action === 'cancel');
          if (result.status === 'none') throw receiptFailure();
          return result.status;
        }),
        creation = task.creation;
      if (!creation) throw receiptFailure();
      const prepare = creation.prepare;
      creation.prepare = async () => {
        active();
        return prepare();
      };
      return task;
    },
  };
}
