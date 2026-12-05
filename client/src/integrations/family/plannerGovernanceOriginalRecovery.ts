import type { QueuedMutation } from '../../db/offlineDb';
import { creationAffects } from './creationIntentQueue';
import type { GovernanceOriginalIntent } from './governanceOriginalDispatch';
import { governanceOriginalIdentity, governanceOriginalUrl } from './governanceOriginalDispatch';
import { governanceOriginalArchiveSnapshot, parseGovernanceOriginalRow } from './governanceOriginalQueue';
import { createGovernanceOriginalRecovery } from './governanceOriginalRecovery';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository, type FamilySession } from './repository';
/** Cold recovery must work while the complete planner load is held by this original. */
export function createPlannerGovernanceOriginalRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const changed = () =>
    new FamilyApiError(
      409,
      'governance_original_recovery',
      'The original governance recovery view ended. Nothing was removed.'
    );
  const { owner, check, native, source, checkSession } = capturePlannerSessionContext(repo, trip, environment, changed);
  return {
    inspect: async (visible = () => true, signal) => {
      const active = () => {
        check();
        if (!visible() || signal?.aborted) throw changed();
      };
      active();
      const actor = await checkSession(() => {}),
        snapshot = await governanceOriginalArchiveSnapshot(owner);
      active();
      if (native === undefined) return null;
      const affects = (r: Parameters<typeof creationAffects>[0]) => creationAffects(r, trip, native);
      const pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row)),
        rows = snapshot.rows.filter(affects);
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = pending[0]?.row ?? rows[0];
      if (!row || row.url !== governanceOriginalUrl(trip) + '/commands') return null;
      if (
        pending.length &&
        rows.some((r) => r.id === row.id && governanceOriginalIdentity(r) !== governanceOriginalIdentity(row))
      )
        throw changed();
      const p = parseGovernanceOriginalRow(row);
      if (!matchesOriginalGovernanceScope(p, row, { native, trip, actor, source })) return null;
      let engine: ReturnType<typeof createGovernanceOriginalRecovery> | undefined,
        last = 'unknown';
      const recovery = () =>
        (engine ??= createGovernanceOriginalRecovery(repo, row, {
          owner,
          source: environment.source,
          disposed: () => !visible() || !environment.current(),
          signal,
        }));
      const run = async (action: 'check' | 'retry' | 'cancel') => {
        active();
        const outcome = await (await recovery())[action]();
        active();
        last = outcome.status;
        return outcome.status === 'unknown'
          ? ('unknown' as const)
          : outcome.status === 'cancelled'
            ? ('cancelled' as const)
            : ('committed' as const);
      };
      return {
        domain: 'planner',
        checkLabel: 'Check original governance result',
        retryLabel: pending.length ? 'Retry governance cancellation' : 'Retry original governance attempt',
        name: p.command.action === 'submit' ? 'Original private draft submission' : 'Original Family proposal review',
        action: p.command.action === 'submit' ? 'submit' : p.command.parameters.accept ? 'approve' : 'reject',
        ...(pending.length
          ? { intent: 'cancel-command' as const }
          : {
              creation: {
                operation_id: row.id,
                label: 'Cancel original governance attempt…',
                ariaLabel: 'Original governance decision',
                description:
                  'Cancel this original governance attempt? A completed Family decision stays completed. If this attempt was never received, your saved draft or proposal remains available for a fresh decision. Its original is kept for export.',
                prepare: async () => {
                  active();
                  return {
                    original: structuredClone(row),
                    check: () => run('check'),
                    cancel: async () => {
                      const result = await run('cancel');
                      if (result === 'unknown') throw changed();
                      return result;
                    },
                  };
                },
              },
            }),
        settlementMessage: () => governanceOriginalSettlementMessage(last),
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}

function governanceOriginalSettlementMessage(status: string) {
  if (status === 'cancelled')
    return 'The original governance attempt was cancelled. Your saved draft or proposal remains available. Loading the current Trip…';
  return 'The original Family governance review is confirmed. Loading the current Trip…';
}

function matchesOriginalGovernanceScope(
  p: GovernanceOriginalIntent,
  row: QueuedMutation,
  target: { native: number; trip: string; actor: FamilySession; source: string }
) {
  const s = p.command.scope,
    { native, trip, actor, source } = target;
  return (
    row.tripId === native &&
    s.trip_id === trip &&
    s.user_id === actor.userId &&
    s.family_id === actor.familyId &&
    s.person_id === actor.personId &&
    p.source_url.replace(/\/$/, '') === source.replace(/\/$/, '')
  );
}
