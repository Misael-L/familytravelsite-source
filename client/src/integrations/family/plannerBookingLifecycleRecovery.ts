import {
  type BookingLifecycleIntent,
  bookingLifecycleUrl,
  isLifecycleReview,
  sameLifecycle,
} from './bookingLifecycleContract';
import { bookingLifecycleArchiveSnapshot, parseBookingLifecycleRow } from './bookingLifecycleQueue';
import { createBookingLifecycleRecovery } from './bookingLifecycleRecovery';
import { creationAffects } from './creationIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository, type FamilySession } from './repository';
/** Explicit candidate inspector; works before a complete planner read can proceed. */
export function createPlannerBookingLifecycleRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const changed = () =>
    new FamilyApiError(
      409,
      'booking_lifecycle_recovery',
      'The original booking recovery view ended. Nothing was removed.'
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
        snapshot = await bookingLifecycleArchiveSnapshot(owner);
      active();
      if (native === undefined || layer !== 'published') return null;
      const affects = (r: (typeof snapshot.rows)[number]) => creationAffects(r, trip, native),
        pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row)),
        rows = snapshot.rows.filter(affects);
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = pending[0]?.row ?? rows[0];
      if (!row || ![bookingLifecycleUrl(trip) + '/commands', bookingLifecycleUrl(trip) + '/reviews'].includes(row.url))
        return null;
      if (pending.length && rows.some((r) => r.id === row.id && !sameLifecycle(r, row))) throw changed();
      const p = parseBookingLifecycleRow(row);
      if (!matchesLifecycleScope(p, row, { native, trip, actor, source })) return null;
      let engine: ReturnType<typeof createBookingLifecycleRecovery> | undefined,
        last = 'unknown';
      const recovery = () =>
        (engine ??= createBookingLifecycleRecovery(repo, row, {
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
        return outcome.status === 'unknown' || (pending.length > 0 && outcome.status === 'proposed')
          ? ('unknown' as const)
          : outcome.status === 'cancelled'
            ? ('cancelled' as const)
            : ('committed' as const);
      };
      return {
        domain: 'booking',
        name: p.display_name ?? 'Original booking Trash or restore',
        action: isLifecycleReview(p) ? (p.command.accept ? 'approve' : 'reject') : p.command.action,
        ...(pending.length
          ? { intent: 'cancel-command' as const }
          : {
              creation: {
                operation_id: row.id,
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
            ? 'The booking proposal is submitted for Family review. Loading the current Trip…'
            : last === 'superseded'
              ? 'Another decision resolved this proposal. This review did not run. Loading the current Trip…'
              : last === 'rejected'
                ? 'The booking proposal was rejected. Loading the current Trip…'
                : last === 'cancelled'
                  ? 'The original lifecycle operation was cancelled or withdrawn. Loading the current Trip…'
                  : 'The original lifecycle decision is confirmed. Loading the current Trip…',
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}

function matchesLifecycleScope(
  p: BookingLifecycleIntent,
  row: { tripId: number },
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
