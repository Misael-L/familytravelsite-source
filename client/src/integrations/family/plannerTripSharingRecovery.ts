import { originalCommandDomains } from '../../db/originalCommandArchive';
import { createAuthenticatedTripSharingWorkspace } from './authenticatedTripSharingWorkspace';
import { creationAffects } from './creationIntentQueue';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { RetainedRecoveryMessage } from './retainedRecoveryMessages';
import { checkedTripSharingEntry, readTripSharingJournal } from './tripSharingJournal';
import { tripSharingFailure } from './tripSharingOriginal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
const text = (
  part: 'recoveryPublic' | 'recoveryInvitation' | 'recoveryAcceptance' | 'recoveryConfirmed' | 'recoveryCancelled'
): RetainedRecoveryMessage => ({ key: `share.family.${part}` });
const actionText = (part: 'inspect' | 'cancelRequest' | 'withdraw' | 'unknown'): RetainedRecoveryMessage => ({
  key: `members.family.${part}`,
});
/** A held planner must let its owner inspect or stop the exact sharing original
 * before a complete Trip can load. Discovery never creates an authenticated
 * workspace, sends a command, rewrites scope or publishes a stale Trip. */
export function createPlannerTripSharingRecovery(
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
        'trip_sharing_recovery_changed',
        'The saved sharing recovery view changed. Reopen this trip; your original request remains saved.'
      )
  );
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!visible() || signal?.aborted) throw tripSharingFailure();
      };
      active();
      if (!tripSharingCommandsQualified() || c.layer !== 'published' || c.native === undefined) return null;
      const actor = await c.checkSession(() => {}),
        snapshot = await readTripSharingJournal(c.owner);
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
      const checked = checkedTripSharingEntry(entry),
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
      const name = text(
        command.format === 'family.trip-invitation-command.v1'
          ? 'recoveryAcceptance'
          : command.purpose === 'public_read'
            ? 'recoveryPublic'
            : 'recoveryInvitation'
      );
      const run = async (action: 'inspect' | 'cancel' | 'withdraw'): Promise<PlannerRecoveryResult> => {
        active();
        // The existing workspace owns live Auth/Family/Person/session fences,
        // exact-row comparison, locks, outcomes and durable terminal settlement.
        const workspace = await createAuthenticatedTripSharingWorkspace(
          repo,
          {
            source: env.source,
            disposed: () => !visible() || signal?.aborted === true || !env.current(),
            canDispatch: tripSharingCommandsQualified,
          },
          trip
        );
        active();
        const current = (await workspace.entries()).find((e) => e.id === entry.id);
        active();
        if (!current || !same(current, entry)) throw tripSharingFailure();
        const done = await workspace[action](current);
        active();
        const result = checkedTripSharingEntry(done).phase;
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
        checkLabel: actionText('inspect'),
        retryLabel: actionText(checked.phase === 'prepared' ? 'withdraw' : 'cancelRequest'),
        unresolvedMessage: actionText('unknown'),
        resultMessage: (result) => text(result === 'committed' ? 'recoveryConfirmed' : 'recoveryCancelled'),
        check: () => run('inspect'),
        // This surface never retries a sharing write. Explicit stop either
        // withdraws an unsent original or durably asks about cancellation.
        retry: () => run(checked.phase === 'prepared' ? 'withdraw' : 'cancel'),
      } satisfies RetainedTask;
    },
  };
}
