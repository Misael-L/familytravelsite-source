import { creationAffects } from './creationIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { isStayReview } from './stayManagementProtocol';
import { parseStayManagementRow, stayManagementArchiveSnapshot } from './stayManagementQueue';
import { createStayManagementRecovery } from './stayManagementRecovery';
/** Recovery also serves a cold planner whose complete load is held by an original stay command. */
export function createPlannerStayWebsiteRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const changed = () =>
    new FamilyApiError(
      409,
      'stay_recovery_view_changed',
      'The original lodging recovery view ended. Nothing was removed.'
    );
  const { owner, check, native, source, layer, checkSession } = capturePlannerSessionContext(
    repo,
    trip,
    environment,
    changed
  );
  return {
    inspect: async (visible = () => true, signal) => {
      const active = () => {
        check();
        if (!visible() || signal?.aborted) throw changed();
      };
      active();
      const actor = await checkSession(() => {}),
        snapshot = await stayManagementArchiveSnapshot(owner);
      active();
      if (native === undefined || layer !== 'published') return null;
      const affects = (r: Parameters<typeof creationAffects>[0]) => creationAffects(r, trip, native);
      const pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row)),
        rows = snapshot.rows.filter(affects);
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = pending[0]?.row ?? rows[0];
      if (!row || row.url !== `/trips/${trip}/family/stay-management/commands`) return null;
      const p = parseStayManagementRow(row),
        s = p.command.scope;
      if (
        row.tripId !== native ||
        s.trip_id !== trip ||
        s.user_id !== actor.userId ||
        s.family_id !== actor.familyId ||
        s.person_id !== actor.personId ||
        p.source_url.replace(/\/$/, '') !== source.replace(/\/$/, '')
      )
        return null;
      let engine: ReturnType<typeof createStayManagementRecovery> | undefined,
        last = 'unknown';
      const recovery = () => {
        active();
        return (engine ??= createStayManagementRecovery(repo, row, {
          owner,
          source: environment.source,
          disposed: () => !visible() || !environment.current(),
          signal,
        }));
      };
      const run = async (action: 'check' | 'retry' | 'cancel') => {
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
        domain: 'stay',
        name: isStayReview(p) ? 'Original Family lodging review' : 'Original lodging save',
        action: 'update',
        ...(pending.length
          ? { intent: 'cancel-command' as const }
          : {
              creation: {
                operation_id: row.id,
                ...(isStayReview(p)
                  ? {
                      label: 'Cancel original review attempt…',
                      ariaLabel: 'Original lodging review attempt',
                      description:
                        'Cancel this original review attempt? An already completed Family decision stays completed. If the attempt was never received, the proposal remains pending so you can start a fresh review. The original remains available for export.',
                    }
                  : {}),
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
        settlementMessage: () =>
          last === 'proposed'
            ? 'The lodging proposal is submitted for Family review. Loading the current Trip…'
            : last === 'rejected'
              ? 'The lodging proposal was rejected. Loading the current Trip…'
              : last === 'superseded'
                ? 'Another Family decision resolved this proposal. Loading the current Trip…'
                : last === 'cancelled'
                  ? isStayReview(p)
                    ? 'The original review attempt was cancelled. The Family proposal was not decided by this cancellation. Loading the current Trip…'
                    : 'The original lodging operation was withdrawn. Loading the current Trip…'
                  : 'The original lodging operation is confirmed. Loading the current Trip…',
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}
