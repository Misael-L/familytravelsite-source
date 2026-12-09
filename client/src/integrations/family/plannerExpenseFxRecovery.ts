import { createExpenseFxRpc, type ExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { creationAffects } from './creationIntentQueue';
import { expenseFxArchiveSnapshot } from './expenseFxArchive';
import { ExpenseFxCommandSession } from './expenseFxCommandSession';
import {
  expenseFxFailure,
  expenseFxQueue,
  expenseFxReviewOriginal,
  parseRetainedExpenseFx,
  type RetainedExpenseFx,
} from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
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
  prepareFinancialFx?: import('./expenseFxCommandSession').ExpenseFxCommandEnvironment['prepareCurrent'];
};
type Capture = ReturnType<typeof capturePlannerSessionContext>;
type Candidate = { row: QueuedMutation; original: RetainedExpenseFx; journal?: OriginalCommandEntry };
async function discover(c: Capture, trip: string, active: () => void) {
  const native = c.native;
  if (native === undefined || c.layer !== 'published') return null;
  const actor = await c.checkSession(() => {});
  active();
  const before = await expenseFxArchiveSnapshot(c.owner);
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
    pending.some(
      (e) =>
        !['expense_fx_commands', 'expense_fx_deletions', 'expense_fx_reviews', 'expense_fx_delete_reviews'].includes(
          e.domain
        )
    )
  )
    return null;
  const proposals = before.entries.filter((e) => e.state === 'proposed' && creationAffects(e.row, trip, native));
  if (!pending.length && !live.length && proposals.length > 1) return null;
  const row = pending[0]?.entry.row ?? live[0] ?? proposals[0]?.row;
  if (!row || row.status === 'syncing' || (live.length && !same(live[0], row))) return null;
  let original: RetainedExpenseFx;
  try {
    original = parseRetainedExpenseFx(row.body);
    if (!expenseFxQueue.matches(row, original, native)) return null;
  } catch {
    return null;
  }
  const s = original.command.scope;
  if (!belongs(original, trip, c.source, actor)) return null;
  const opening = await stayAuthIdentity();
  active();
  if (opening.user_id !== s.user_id) throw expenseFxFailure();
  const stable = await expenseFxArchiveSnapshot(c.owner);
  active();
  if (!same(stable, before)) throw expenseFxFailure();
  return { opening, candidate: { row, original, journal: before.entries.find((e) => e.id === row.id) } as Candidate };
}
function belongs(
  p: RetainedExpenseFx,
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
    review = expenseFxReviewOriginal(original),
    cancellation = journal?.state === 'pending',
    retry = !journal && original.command.scope.session_id === session;
  return {
    domain: 'expense',
    name: financial('nameSubject', review ? 'fxReview' : 'fx'),
    action: !expenseFxReviewOriginal(original)
      ? original.command.action
      : original.command.accept
        ? 'approve'
        : 'reject',
    checkLabel: financial('checkSubject', review ? 'fxReview' : 'fx'),
    retryLabel: financial(
      cancellation ? 'retryCancelSubject' : retry ? 'retrySubject' : 'checkSubject',
      review ? 'fxReview' : 'fx'
    ),
    ...(!retry && !cancellation ? { unresolvedMessage: message('oldSession') } : {}),
    ...(cancellation ? { intent: 'cancel-command' as const } : {}),
    settlementMessage: (status) => financialResult(review ? 'fxReview' : 'fx', status),
    creation: {
      operation_id: row.id,
      label: financial('cancelSubject', review ? 'fxReview' : 'fx'),
      ariaLabel: financial('decisionSubject', review ? 'fxReview' : 'fx'),
      description: message(review ? 'reviewHelp' : 'fxChangeHelp'),
      prepare: async () => ({
        original: structuredClone(row),
        check: () => run('check'),
        cancel: async () => {
          const result = await run('cancel');
          if (result === 'unknown') throw expenseFxFailure();
          return result;
        },
      }),
    },
    check: () => run('check'),
    retry: () => run(cancellation ? 'cancel' : retry ? 'retry' : 'check'),
  };
}
/** Ordinary discovery identifies an exact retained FX expenses; inspection never dispatches a save/review. */
export function createPlannerExpenseFxRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: Environment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const c = capturePlannerSessionContext(repo, trip, env, expenseFxFailure);
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!expenseFxRecoveryQualificationEnabled() || !visible() || signal?.aborted) throw expenseFxFailure();
      };
      active();
      const found = await discover(c, trip, active);
      if (!found) return null;
      const { candidate, opening } = found,
        rpc = createExpenseFxRpc(opening),
        call: ExpenseFxRpc = (name, args) =>
          withFamilyOperationContext({ assertCurrent: active }, () => rpc(name, args));
      const fxPrepare = env.prepareFinancialFx;
      const engine = new ExpenseFxCommandSession(
        repo,
        {
          source: env.source,
          disposed: () => {
            active();
            return false;
          },
          prepareCurrent: fxPrepare,
        },
        candidate.original,
        {
          call,
          expected: candidate.row,
          cold: true,
          readCurrent: () =>
            withFamilyOperationContext({ assertCurrent: active }, () =>
              call('get_family_expense_snapshot_v3', { p_trip_id: trip })
            ),
        }
      );
      const task = recoveryTask(candidate, opening.session_id, async (action) => {
          active();
          const current = await stayAuthIdentity();
          active();
          if (!same(current, opening)) throw expenseFxFailure();
          const result = action === 'retry' ? await engine.retry() : await engine.reconcile(action === 'cancel');
          if (result.status === 'none') throw expenseFxFailure();
          return result.status;
        }),
        creation = task.creation;
      if (!creation) throw expenseFxFailure();
      const prepare = creation.prepare;
      creation.prepare = async () => {
        active();
        return prepare();
      };
      return task;
    },
  };
}
