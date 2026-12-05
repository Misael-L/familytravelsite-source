import type { QueuedMutation } from '../../db/offlineDb';
import { bookingUnitUrl } from './bookingUnitContract';
import type { BookingUnitIntent } from './bookingUnitProtocol';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { creationAffects } from './creationIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository, type FamilySession } from './repository';
/** Cold recovery must work while the complete planner load is held by this original. */
export function createPlannerBookingUnitRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const changed = () =>
    new FamilyApiError(409, 'booking_unit_recovery', 'The original booking recovery view ended. Nothing was removed.');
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
        snapshot = await bookingUnitArchiveSnapshot(owner);
      active();
      if (native === undefined || layer !== 'published') return null;
      const affects = (r: Parameters<typeof creationAffects>[0]) => creationAffects(r, trip, native);
      const pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row)),
        rows = snapshot.rows.filter(affects);
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = pending[0]?.row ?? rows[0];
      if (!row || row.url !== bookingUnitUrl(trip) + '/commands') return null;
      if (
        pending.length &&
        rows.some((r) => r.id === row.id && bookingUnitOriginalIdentity(r) !== bookingUnitOriginalIdentity(row))
      )
        throw changed();
      const p = parseBookingUnitRow(row);
      if (!matchesOriginalBookingScope(p, row, { native, trip, actor, source })) return null;
      let engine: ReturnType<typeof createBookingUnitRecovery> | undefined,
        last = 'unknown';
      const recovery = () =>
        (engine ??= createBookingUnitRecovery(repo, row, {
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
        domain: 'booking',
        name:
          p.format === 'family.booking-unit-intent.v7'
            ? p.command.document.header.title
            : (p.command.booking.title ??
              (p.format === 'family.booking-unit-intent.v6' ? 'Original booking conversion' : 'Original booking save')),
        action: p.command.action,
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
        settlementMessage: () => bookingUnitSettlementMessage(last),
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}

function bookingUnitSettlementMessage(status: string) {
  const messages: Record<string, string> = {
    proposed: 'The booking proposal is submitted for Family review. Loading the current Trip…',
    rejected: 'The booking proposal was rejected. Loading the current Trip…',
    cancelled: 'The original booking operation was cancelled or withdrawn. Loading the current Trip…',
  };
  return messages[status] ?? 'The original booking operation is confirmed. Loading the current Trip…';
}

function matchesOriginalBookingScope(
  p: BookingUnitIntent,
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
