import { originalCommandDomains } from '../../db/originalCommandArchive';
import { createAuthenticatedExpensePlanningDeleteWorkspace } from './authenticatedExpensePlanningDeleteWorkspace';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import { creationAffects } from './creationIntentQueue';
import { checkedExpensePlanningDeleteEntry, readExpensePlanningDeleteJournal } from './expensePlanningDeleteJournal';
import { expensePlanningDeleteFailure as fail } from './expensePlanningDeleteOriginal';
import type { ExpensePlanningDeleteWorkspaceEnvironment } from './expensePlanningDeleteWorkspaceOwner';
import { financialRecoveryText as financial, financialRecoveryResult } from './financialRecoveryMessages';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import type { FamilyFrontendRepository } from './repository';
import { domainRecoveryMessage as message, recoveryMessage } from './retainedRecoveryMessages';
type Environment = PlannerSessionEnvironment & {
  preparePlanningRemoval?: ExpensePlanningDeleteWorkspaceEnvironment['prepareCurrent'];
};
/** Shared blocked/cold planner recovery checks or explicitly stops v2 work; it never retries a save/review. */
export function createPlannerPlanningRemovalRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: Environment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const c = capturePlannerSessionContext(repo, trip, env, fail);
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!costsPlanningRemovalQualified() || !visible() || signal?.aborted) throw fail();
      };
      active();
      if (c.layer !== 'published' || c.native === undefined) return null;
      const before = await readExpensePlanningDeleteJournal(c.owner);
      active();
      const domains = originalCommandDomains(before.meta);
      if (!domains) throw fail();
      const pending = Object.entries(domains).flatMap(([domain, entries]) =>
        entries
          .filter((e) => e.state === 'pending' && creationAffects(e.row, trip, c.native ?? 0))
          .map((entry) => ({ domain, entry }))
      );
      if (
        pending.length > 1 ||
        pending.some((e) => !['expense_planning_deletions', 'expense_planning_delete_reviews'].includes(e.domain))
      )
        return null;
      const own = before.entries
        .filter(
          (e) =>
            e.row.tripId === c.native &&
            checkedExpensePlanningDeleteEntry(e).original.command.scope.trip_id === trip &&
            checkedExpensePlanningDeleteEntry(e).phase !== 'withdrawn'
        )
        .sort((a, b) => b.row.createdAt - a.row.createdAt);
      const selected = pending[0]?.entry ?? own[0];
      if (!selected || before.rows.some((r) => r.id !== selected.id && creationAffects(r, trip, c.native ?? 0)))
        return null;
      let cursor = structuredClone(selected);
      const workspace = await createAuthenticatedExpensePlanningDeleteWorkspace(
        repo,
        {
          source: env.source,
          disposed: () => {
            active();
            return false;
          },
          canDispatch: () => true,
          recovery: { current: () => c.owner.current() && visible() && !signal?.aborted },
          beforeRetain: async () => {
            throw fail();
          },
          prepareCurrent: env.preparePlanningRemoval,
        },
        trip
      );
      active();
      const current = (await workspace.entries()).find((e) => e.id === cursor.id);
      if (!current || !same(current, cursor)) throw fail();
      const run = async (kind: 'check' | 'cancel'): Promise<PlannerRecoveryResult> => {
        active();
        const next = kind === 'cancel' ? await workspace.cancel(cursor) : await workspace.inspect(cursor);
        cursor = next;
        const checked = checkedExpensePlanningDeleteEntry(next);
        if (!checked.outcome) return 'unknown';
        const status = checked.outcome.status;
        if (status === 'unknown') return status;
        await workspace.confirm(next); // Successful completion deliberately retires this recovery owner.
        return status;
      };
      const checked = checkedExpensePlanningDeleteEntry(cursor),
        review = checked.original.format === 'family.expense-fx-delete-review-intent.v2',
        subject = review ? 'fxReview' : 'fx';
      const task: RetainedTask = {
        domain: 'expense',
        name: financial('nameSubject', subject),
        action:
          checked.original.format === 'family.expense-fx-delete-review-intent.v2'
            ? checked.original.command.decision
            : 'delete',
        checkLabel: financial('checkSubject', subject),
        retryLabel: financial('checkSubject', subject),
        resultMessage: (status) =>
          status === 'proposed'
            ? recoveryMessage('proposed')
            : financialRecoveryResult(subject, status === 'cancelled' ? 'cancelled' : 'committed'),
        settlementMessage: (status) => financialRecoveryResult(subject, status),
        ...(checked.phase === 'cancellation_pending' ? { intent: 'cancel-command' as const } : {}),
        check: () => run('check'),
        retry: () => run('check'),
        creation: {
          operation_id: cursor.id,
          label: financial('cancelSubject', subject),
          ariaLabel: financial('decisionSubject', subject),
          description: message(review ? 'reviewHelp' : 'fxChangeHelp'),
          prepare: async () => ({
            original: structuredClone(cursor.row),
            check: () => run('check'),
            cancel: async () => {
              const result = await run('cancel');
              if (result === 'unknown') throw fail();
              return result;
            },
          }),
        },
      };
      return task;
    },
  };
}
