import { originalCommandDomains } from '../../db/originalCommandArchive';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { createAuthenticatedTripCoverWorkspaceV2 } from './authenticatedTripCoverWorkspace';
import { creationAffects } from './creationIntentQueue';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { recoveryMessage, type RetainedRecoveryMessage } from './retainedRecoveryMessages';
import { tripCoverCommandsV2Qualified } from './tripCoverCommandQualification';
import { checkedTripCoverEntryV2, readTripMetadataJournal, withdrawPreparedTripMetadata } from './tripMetadataJournal';
import { tripMetadataFailure } from './tripMetadataOriginal';
const text = (
  part:
    | 'addGuest'
    | 'renameGuest'
    | 'ownership'
    | 'join'
    | 'retire'
    | 'inspect'
    | 'cancelRequest'
    | 'withdraw'
    | 'unknown'
    | 'saved'
    | 'cancelled'
): RetainedRecoveryMessage => ({ key: `members.family.${part}` });
/** A held planner must let its owner inspect or stop the exact header/cover original
 * before a complete Trip can load. Discovery never creates an authenticated
 * workspace, sends a command, rewrites scope or publishes a stale Trip. */
export function createPlannerTripCoverRecoveryV2(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const c = capturePlannerSessionContext(
    repo,
    trip,
    env,
    () =>
      new FamilyApiError(
        409,
        'trip_metadata_recovery_changed',
        'The saved header or cover recovery view changed. Reopen this trip; your original request remains saved.'
      )
  );
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!visible() || signal?.aborted) throw tripMetadataFailure();
      };
      active();
      if (!tripCoverCommandsV2Qualified() || c.layer !== 'published' || c.native === undefined) return null;
      const actor = await c.checkSession(() => {}),
        snapshot = await readTripMetadataJournal(c.owner);
      active();
      const domains = originalCommandDomains(snapshot.meta);
      if (!domains || snapshot.imports) return null;
      const affects = (row: (typeof snapshot.rows)[number]) => creationAffects(row, trip, c.native!);
      const pending = Object.values(domains)
        .flat()
        .filter((e) => e.state === 'pending' && affects(e.row));
      const rows = snapshot.rows.filter(affects);
      if (pending.length !== 1 || rows.length !== 1 || rows[0].status === 'syncing') return null;
      const entry = snapshot.entries.find((e) => e.id === pending[0].id);
      if (!entry || !same(entry.row, rows[0])) return null;
      if ((entry.row.body as { format?: unknown } | null)?.format !== 'family.trip-metadata-original.v2') return null;
      const checked = await checkedTripCoverEntryV2(entry),
        p = checked.original,
        s = p.command.scope;
      if (
        entry.row.tripId !== c.native ||
        p.source_url !== c.source ||
        s.trip_id !== trip ||
        s.family_id !== actor.familyId ||
        s.person_id !== actor.personId ||
        s.user_id !== actor.userId
      )
        return null;
      const command = p.command;
      const name: RetainedRecoveryMessage = { key: 'trip.settings.title' };
      const run = async (action: 'inspect' | 'cancel' | 'withdraw'): Promise<PlannerRecoveryResult> => {
        active();
        if (action === 'withdraw') {
          const release = await acquireLocalOriginalLock(c.owner);
          try {
            active();
            if (!release) throw tripMetadataFailure();
            const journal = await readTripMetadataJournal(c.owner);
            active();
            const current = journal.entries.find((e) => e.id === entry.id);
            if (!current || !same(current, entry)) throw tripMetadataFailure();
            await withdrawPreparedTripMetadata(c.owner, current);
            active();
            repo.invalidate(trip);
            return 'cancelled';
          } finally {
            release?.();
          }
        }
        // The existing workspace owns live Auth/Family/Person/session fences,
        // exact-row comparison, locks, outcomes and durable terminal settlement.
        const workspace = await createAuthenticatedTripCoverWorkspaceV2(
          repo,
          {
            source: env.source,
            disposed: () => !visible() || signal?.aborted === true || !env.current(),
            canDispatch: tripCoverCommandsV2Qualified,
          },
          trip
        );
        active();
        const current = (await workspace.entries()).find((e) => e.id === entry.id);
        active();
        if (!current || !same(current, entry)) throw tripMetadataFailure();
        const done = await workspace[action](current);
        active();
        const result = (await checkedTripCoverEntryV2(done)).phase;
        if (result === 'committed' || result === 'cancelled' || result === 'withdrawn') {
          repo.invalidate(trip);
          return result === 'committed' ? 'committed' : 'cancelled';
        }
        return 'unknown';
      };
      return {
        domain: 'planner',
        action: command.format,
        name,
        intent: 'cancel-command',
        checkLabel: text('inspect'),
        retryLabel: text(checked.phase === 'prepared' ? 'withdraw' : 'cancelRequest'),
        unresolvedMessage: text('unknown'),
        resultMessage: (result) => (result === 'committed' ? recoveryMessage('committed') : text('cancelled')),
        check: () => run('inspect'),
        // This surface never retries a header/cover write. Explicit stop either
        // withdraws an unsent original or durably asks about cancellation.
        retry: () => run(checked.phase === 'prepared' ? 'withdraw' : 'cancel'),
      } satisfies RetainedTask;
    },
  };
}
