import type { QueuedMutation } from '../../db/offlineDb';
import type { BookingUnitReviewIntent } from './bookingUnitReviewContract';
import { bookingUnitReviewOriginalIdentity, bookingUnitReviewUrl } from './bookingUnitReviewContract';
import { bookingUnitReviewArchiveSnapshot, parseBookingUnitReviewRow } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { creationAffects } from './creationIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository, type FamilySession } from './repository';
/** Cold recovery must work while the complete planner load is held by this original. */
export function createPlannerBookingUnitReviewRecovery(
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
        snapshot = await bookingUnitReviewArchiveSnapshot(owner);
      active();
      if (native === undefined || layer !== 'published') return null;
      const affects = (r: Parameters<typeof creationAffects>[0]) => creationAffects(r, trip, native);
      const pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row)),
        rows = snapshot.rows.filter(affects);
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = pending[0]?.row ?? rows[0];
      if (!row || row.url !== bookingUnitReviewUrl(trip) + '/commands') return null;
      if (
        pending.length &&
        rows.some(
          (r) => r.id === row.id && bookingUnitReviewOriginalIdentity(r) !== bookingUnitReviewOriginalIdentity(row)
        )
      )
        throw changed();
      const p = parseBookingUnitReviewRow(row);
      if (!matchesOriginalBookingScope(p, row, { native, trip, actor, source })) return null;
      let engine: ReturnType<typeof createBookingUnitReviewRecovery> | undefined,
        last = 'unknown';
      const recovery = () =>
        (engine ??= createBookingUnitReviewRecovery(repo, row, {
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
        checkLabel: 'Check original review result',
        retryLabel: pending.length ? 'Retry review cancellation' : 'Retry original review attempt',
        name:
          p.format === 'family.booking-unit-review-intent.v6'
            ? 'Original booking conversion review'
            : 'Original booking review',
        action: p.command.accept ? 'approve' : 'reject',
        ...(pending.length
          ? { intent: 'cancel-command' as const }
          : {
              creation: {
                operation_id: row.id,
                label: 'Cancel original booking review…',
                ariaLabel: 'Original booking review decision',
                description:
                  'Cancel this original review attempt? A completed Family decision stays completed. If this attempt was never received, the proposal remains pending for a fresh review. Its original is kept for export.',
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
        settlementMessage: () => bookingUnitReviewSettlementMessage(last),
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}

function bookingUnitReviewSettlementMessage(status: string) {
  if (status === 'cancelled')
    return 'The original booking review attempt was cancelled. This attempt did not decide the proposal. Loading the current Trip…';
  if (status === 'superseded')
    return 'Another Family decision already settled this proposal. Loading the current Trip…';
  return 'The original Family booking review is confirmed. Loading the current Trip…';
}

function matchesOriginalBookingScope(
  p: BookingUnitReviewIntent,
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
