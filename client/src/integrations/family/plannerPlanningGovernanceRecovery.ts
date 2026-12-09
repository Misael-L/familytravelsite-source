import { originalCommandDomains } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { createAuthenticatedPlanningGovernanceWorkspace } from './authenticatedPlanningGovernanceWorkspace';
import { creationAffects } from './creationIntentQueue';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { checkedPlanningGovernanceEntry, readPlanningGovernanceJournal } from './planningGovernanceJournal';
import { planningGovernanceFailure as fail } from './planningGovernanceOriginal';
import { planningGovernanceQualificationEnabled } from './planningGovernanceQualification';
import type { FamilyFrontendRepository } from './repository';
import { domainRecoveryMessage as message, type RetainedRecoveryMessage } from './retainedRecoveryMessages';
/** A cold, blocked planner may check or stop one exact original. It never dispatches a proposal or decision. */
export function createPlannerPlanningGovernanceRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const c = capturePlannerSessionContext(repo, trip, env, fail);
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!planningGovernanceQualificationEnabled() || !visible() || signal?.aborted || isNativeApp()) throw fail();
      };
      if (isNativeApp()) return null;
      active();
      if (c.layer !== 'published' || c.native === undefined) return null;
      const before = await readPlanningGovernanceJournal(c.owner);
      active();
      const domains = originalCommandDomains(before.meta);
      if (!domains) throw fail();
      const pending = Object.entries(domains).flatMap(([domain, entries]) =>
        entries
          .filter((e) => e.state === 'pending' && creationAffects(e.row, trip, c.native ?? 0))
          .map((entry) => ({ domain, entry }))
      );
      const live = before.rows.filter((row) => creationAffects(row, trip, c.native ?? 0));
      if (
        pending.length !== 1 ||
        pending[0].domain !== 'planning_governance' ||
        live.length !== 1 ||
        !same(live[0], pending[0].entry.row)
      )
        return null;
      let cursor = structuredClone(pending[0].entry);
      const original = checkedPlanningGovernanceEntry(cursor).original;
      if (cursor.row.tripId !== c.native || original.command.scope.trip_id !== trip || original.source_url !== c.source)
        return null;
      const workspace = await createAuthenticatedPlanningGovernanceWorkspace(
        repo,
        {
          source: env.source,
          disposed: () => {
            active();
            return false;
          },
          canDispatch: () => {
            active();
            return true;
          },
        },
        trip
      );
      active();
      const found = (await workspace.entries()).find((e) => e.id === cursor.id);
      if (!found || !same(found, cursor)) throw fail();
      let last: ReturnType<typeof checkedPlanningGovernanceEntry>['outcome'] = null;
      const run = async (kind: 'check' | 'cancel'): Promise<PlannerRecoveryResult> => {
        active();
        const next = kind === 'cancel' ? await workspace.cancel(cursor) : await workspace.inspect(cursor);
        cursor = next;
        const checked = checkedPlanningGovernanceEntry(next);
        last = checked.outcome;
        if (!last || last.status === 'unknown') return 'unknown';
        if (last.status !== 'cancelled')
          await workspace.confirm(next, () => {
            active();
          });
        return last.status;
      };
      const subject: RetainedRecoveryMessage = { key: 'costs.planningGovernance.title' };
      const task: RetainedTask = {
        domain: 'expense',
        name: subject,
        action:
          original.command.kind === 'review' ? (original.command.accept ? 'approve' : 'reject') : original.command.kind,
        checkLabel: message('checkSubject', { subject }),
        retryLabel: message('checkSubject', { subject }),
        ...(checkedPlanningGovernanceEntry(cursor).phase === 'cancellation_pending'
          ? { intent: 'cancel-command' as const }
          : {}),
        resultMessage: (status) => ({
          key:
            status === 'proposed'
              ? 'costs.planningGovernance.submitted'
              : status === 'superseded'
                ? 'costs.planningGovernance.superseded'
                : status === 'cancelled'
                  ? 'costs.planning.stopped'
                  : last?.acknowledgement?.decision === 'approved'
                    ? 'costs.planningGovernance.statusApproved'
                    : last?.acknowledgement?.decision === 'rejected'
                      ? 'costs.planningGovernance.statusRejected'
                      : 'costs.planningGovernance.statusWithdrawn',
        }),
        check: () => run('check'),
        retry: () => run('check'),
        creation: {
          operation_id: cursor.id,
          label: message('cancelSubject', { subject }),
          ariaLabel: message('decisionSubject', { subject }),
          description: { key: 'costs.planningGovernance.cancelHelp' },
          prepare: async () => {
            active();
            return {
              original: structuredClone(cursor.row),
              check: () => run('check'),
              cancel: async () => {
                const result = await run('cancel');
                if (result === 'unknown') throw fail();
                return result;
              },
            };
          },
        },
      };
      return task;
    },
  };
}
