import { createBookingCreationRecovery } from './bookingCreationRecovery';
import type { BookingCreationIntent } from './bookingCreationContract';
import { bookingArchiveSnapshot, bookingOriginalIdentity, parseBookingOriginal } from './bookingCreationQueue';
import { creationAffects } from './creationIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository, type FamilySession } from './repository';

function belongsToActor(intent: BookingCreationIntent, trip: string, source: string, actor: FamilySession) {
  const s = intent.command.scope;
  return s.trip_id === trip && intent.source_url.replace(/\/$/, '') === source.replace(/\/$/, '') &&
    s.user_id === actor.userId && s.family_id === actor.familyId && s.person_id === actor.personId;
}

/** Discover original booking work without publishing a Trip or sending a command. */
export function createPlannerBookingCreationRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const changed = () => new FamilyApiError(409, 'booking_recovery_changed',
    'The original booking recovery view changed. Nothing was removed.');
  const { owner, check, native, source, layer, checkSession } =
    capturePlannerSessionContext(repo, trip, environment, changed);
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        check();
        if (!visible() || signal?.aborted) throw changed();
      };
      active();
      const actor = await checkSession(() => {});
      const snapshot = await bookingArchiveSnapshot(owner);
      active();
      if (native === undefined || layer !== 'published') return null;
      const affects = (row: Parameters<typeof creationAffects>[0]) => creationAffects(row, trip, native);
      const pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row));
      const rows = snapshot.rows.filter(affects);
      // A pending cancellation is discoverable even if only its durable original remains.
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = structuredClone(pending[0]?.row ?? rows[0]);
      if (pending.length && rows.some((r) => r.id === row.id && bookingOriginalIdentity(r) !== bookingOriginalIdentity(row)))
        throw changed();
      let intent;
      try { intent = parseBookingOriginal(row); } catch {
        if (pending.length || row.url === `/trips/${trip}/family/booking-create`) throw changed();
        return null;
      }
      const p = intent.command;
      if (row.tripId !== native || !belongsToActor(intent, trip, source, actor)) return null;
      let engine: ReturnType<typeof createBookingCreationRecovery> | undefined;
      const recovery = () => {
        active();
        return engine ??= createBookingCreationRecovery(repo, row, {
          owner, source: environment.source, disposed: () => !visible() || !environment.current(), signal,
        });
      };
      const run = async (action: 'check' | 'retry' | 'cancel') => (await (await recovery())[action]()).status;
      return {
        domain: 'booking', name: p.booking.title, action: 'create',
        ...(pending.length ? { intent: 'cancel-command' as const } : {
          creation: {
            operation_id: row.id,
            prepare: async () => {
              active();
              return { original: structuredClone(row), check: () => run('check'), cancel: async () => {
                const result = await run('cancel');
                if (result === 'unknown') throw changed();
                return result;
              } };
            },
          },
        }),
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}
