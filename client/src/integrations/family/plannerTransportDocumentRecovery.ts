import { creationAffects } from './creationIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository, type FamilySession } from './repository';
import type { TransportDocumentIntent } from './transportDocumentOperations';
import {
  parseTransportDocumentOriginal,
  transportDocumentArchiveSnapshot,
  transportDocumentOriginalIdentity,
} from './transportDocumentQueue';
import { createTransportDocumentRecovery } from './transportDocumentRecovery';

function belongsToActor(intent: TransportDocumentIntent, trip: string, source: string, actor: FamilySession) {
  const s = intent.command.scope;
  return (
    s.trip_id === trip &&
    intent.source_url.replace(/\/$/, '') === source.replace(/\/$/, '') &&
    s.user_id === actor.userId &&
    s.family_id === actor.familyId &&
    s.person_id === actor.personId
  );
}

/** Discover original transport work without publishing a Trip or sending a command. */
export function createPlannerTransportDocumentRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const changed = () =>
    new FamilyApiError(
      409,
      'booking_recovery_changed',
      'The original transport recovery view changed. Nothing was removed.'
    );
  const { owner, check, native, source, layer, checkSession } = capturePlannerSessionContext(
    repo,
    trip,
    environment,
    changed
  );
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        check();
        if (!visible() || signal?.aborted) throw changed();
      };
      active();
      const actor = await checkSession(() => {});
      const snapshot = await transportDocumentArchiveSnapshot(owner);
      active();
      if (native === undefined || layer !== 'published') return null;
      const affects = (row: Parameters<typeof creationAffects>[0]) => creationAffects(row, trip, native);
      const pending = snapshot.entries.filter((e) => e.state === 'pending' && affects(e.row));
      const rows = snapshot.rows.filter(affects);
      // A pending cancellation is discoverable even if only its durable original remains.
      if (pending.length > 1 || (!pending.length && rows.length !== 1)) return null;
      const row = structuredClone(pending[0]?.row ?? rows[0]);
      if (
        pending.length &&
        rows.some(
          (r) => r.id === row.id && transportDocumentOriginalIdentity(r) !== transportDocumentOriginalIdentity(row)
        )
      )
        throw changed();
      let intent;
      try {
        intent = parseTransportDocumentOriginal(row);
      } catch {
        if (pending.length || row.url.startsWith(`/trips/${trip}/family/transport-document/`)) throw changed();
        return null;
      }
      if (row.tripId !== native || !belongsToActor(intent, trip, source, actor)) return null;
      let engine: ReturnType<typeof createTransportDocumentRecovery> | undefined;
      const recovery = () => {
        active();
        return (engine ??= createTransportDocumentRecovery(repo, row, {
          owner,
          source: environment.source,
          disposed: () => !visible() || !environment.current(),
          signal,
        }));
      };
      const run = async (action: 'check' | 'retry' | 'cancel') => (await (await recovery())[action]()).status;
      return {
        domain: 'booking',
        name: 'Transport',
        action: intent.command.mode === 'create' ? 'create' : 'update',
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
        check: () => run('check'),
        retry: () => run(pending.length ? 'cancel' : 'retry'),
      } satisfies RetainedTask;
    },
  };
}
