import { expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  createTripPlanningCopyClient,
  parseTripPlanningCopyWriteContext,
  prepareTripPlanningCopyOriginal,
} from '@family/backend/lib/costs/tripPlanningCopy';
import { createTripPlanningCopyCancellationClient } from '@family/backend/lib/costs/tripPlanningCopyCancellation';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import {
  createPlanningCopyRpc,
  planningCopyPort,
  type PlanningCopyRpc,
} from '@family/backend/supabase/planningCopyRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireLocalOriginalLock, acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { dependencyIdentity } from './packingBagDependencyContract';
import { planningCopyQualificationEnabled } from './planningCopyQualification';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';
import {
  checkedTripPlanningCopyEntry,
  markTripPlanningCopyAttempted,
  markTripPlanningCopyCancellationPending,
  preserveTripPlanningCopyOutcome,
  readTripPlanningCopyJournal,
  retainTripPlanningCopy,
  withdrawPreparedTripPlanningCopy,
} from './tripPlanningCopyJournal';
import { tripPlanningCopyFailure } from './tripPlanningCopyOriginal';

type Environment = {
  source(): string;
  disposed(): boolean;
  /** Client admission only. Current SQL session, permission and rollout checks remain authoritative. */
  canDispatch(): boolean;
};
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);

/** Explicit local qualification only. No selected-Trip store, optimistic destination, automatic send or replacement operation. */
export async function createAuthenticatedTripPlanningCopyWorkspace(
  repo: FamilyFrontendRepository,
  env: Environment,
  selector: number | string
) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = env.source(),
    nativeSurface = isNativeApp();
  const checkActor = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (
      !planningCopyQualificationEnabled() ||
      env.disposed() ||
      env.source() !== origin ||
      getSupabaseUrl() !== origin ||
      isNativeApp() !== nativeSurface
    )
      throw tripPlanningCopyFailure();
  };
  const online = () => {
    if (isEffectivelyOffline()) throw tripPlanningCopyFailure();
  };
  checkActor();
  online();
  const opening = await withFamilyOperationContext({ assertCurrent: checkActor }, () => stayAuthIdentity());
  checkActor();
  const session = await repo.session();
  checkActor();
  const trip = await repo.tripUuid(selector);
  checkActor();
  const ids = (await repo.views()).ids;
  checkActor();
  const context = repo.captureContext(trip, { revision: false }),
    native = ids.register('trip', trip),
    scope = Object.freeze(
      parseExpenseScope({
        version: 1,
        layer: 'published',
        trip_id: trip,
        family_id: session.familyId,
        user_id: session.userId,
        person_id: session.personId,
        session_id: opening.session_id,
      })
    );
  const check = () => {
    checkActor();
    context.assertCurrent();
    if (opening.user_id !== scope.user_id || repo.knownViews()?.ids !== ids || repo.getLayer(trip) !== 'published')
      throw tripPlanningCopyFailure();
  };
  const fence = async () => {
    check();
    const current = await withFamilyOperationContext({ assertCurrent: check }, () => stayAuthIdentity());
    check();
    const actor = await repo.session();
    check();
    if (
      expenseIdentity(opening) !== expenseIdentity(current) ||
      actor.userId !== scope.user_id ||
      actor.familyId !== scope.family_id ||
      actor.personId !== scope.person_id
    )
      throw tripPlanningCopyFailure();
  };
  const dispatch = () => {
    check();
    online();
    if (nativeSurface || !env.canDispatch()) throw tripPlanningCopyFailure();
  };
  const header = async () => {
    check();
    online();
    repo.retireTripHeaderRead(trip);
    const current = await withFamilyOperationContext({ assertCurrent: check }, () => repo.tripHeader(trip));
    check();
    if (current.id !== trip || current.family_id !== scope.family_id) throw tripPlanningCopyFailure();
  };
  await fence();
  const rpc = createPlanningCopyRpc(opening),
    call: PlanningCopyRpc = (name, args) => withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args)),
    port = planningCopyPort(call);
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readTripPlanningCopyJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected)) throw tripPlanningCopyFailure();
    const p = checkedTripPlanningCopyEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw tripPlanningCopyFailure();
    return { before, entry };
  };
  const pending = async (operation: string) => {
    check();
    const before = await readTripPlanningCopyJournal(owner),
      domains = originalCommandDomains(before.meta),
      terminal = await owner.db.syncMeta.get(CREATION_TERMINAL_ARCHIVE_KEY),
      packing = await owner.db.syncMeta.get(PACKING_TERMINAL_ARCHIVE_KEY);
    check();
    if (
      !domains ||
      before.imports ||
      before.rows.some((r) => r.id !== operation && creationAffects(r, trip, native)) ||
      Object.values(domains)
        .flat()
        .some((e) => e.id !== operation && e.state === 'pending') ||
      creationTerminalBlocks(terminal, trip, operation) ||
      hasPendingPackingTerminal(packing, trip)
    )
      throw tripPlanningCopyFailure();
  };
  const beforeSend = async (operation: string) => {
    dispatch();
    await fence();
    await header();
    await pending(operation);
    const files = await openTripFileUploadStore(repo, trip);
    check();
    await files.assertSettled();
    check();
    await fence();
    await pending(operation);
    dispatch();
  };
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) {
      if (flight.key !== key) return Promise.reject(tripPlanningCopyFailure());
      return flight.promise;
    }
    const promise = work();
    flight = { key, promise };
    const clear = () => {
      if (flight?.promise === promise) flight = undefined;
    };
    void promise.then(clear, clear);
    return promise;
  };
  const command = (kind: Action, raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedTripPlanningCopyEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw tripPlanningCopyFailure();
        let { entry } = await exact(expected);
        const checked = checkedTripPlanningCopyEntry(entry);
        if (kind === 'withdraw') {
          if (checked.phase !== 'prepared') throw tripPlanningCopyFailure();
          return await withdrawPreparedTripPlanningCopy(owner, entry);
        }
        online();
        await fence();
        if (
          kind === 'submit'
            ? checked.phase !== 'prepared'
            : kind === 'retry'
              ? checked.phase !== 'attempted'
              : checked.phase === 'withdrawn'
        )
          throw tripPlanningCopyFailure();
        if (kind === 'submit' || kind === 'retry') {
          await beforeSend(entry.id);
          if (kind === 'submit') entry = await markTripPlanningCopyAttempted(owner, entry, scope);
        } else if (kind === 'cancel') {
          dispatch();
          await header();
          await exact(entry);
          if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
            entry = await markTripPlanningCopyCancellationPending(owner, entry);
        }
        const clientOwner = {
          source: () => origin,
          scope: () => scope,
          surface: nativeSurface ? ('native' as const) : ('web' as const),
          assertCurrent: check,
        };
        const recovery = createTripPlanningCopyCancellationClient(
          {
            outcome: async (p, cancel) => {
              online();
              await fence();
              await header();
              await exact(entry);
              if (cancel) dispatch();
              return port.outcome(p, cancel);
            },
          },
          clientOwner
        );
        let outcome;
        if (kind === 'submit' || kind === 'retry') {
          const client = createTripPlanningCopyClient(
            {
              writeContext: port.writeContext,
              save: async (p) => {
                await beforeSend(entry.id);
                await exact(entry);
                dispatch();
                return port.save(p);
              },
              outcome: async () => {
                throw tripPlanningCopyFailure();
              },
            },
            clientOwner
          );
          const ack = await client.save(checked.original);
          outcome = {
            format: 'family.trip-planning-copy-outcome.v2',
            operation_id: entry.id,
            current_scope: scope,
            status: 'committed',
            acknowledgement: ack,
            cancellation: null,
          };
        } else
          outcome =
            kind === 'cancel' ? await recovery.cancel(checked.original) : await recovery.inspect(checked.original);
        await fence();
        const done = await preserveTripPlanningCopyOutcome(owner, entry, outcome, scope);
        await fence();
        return done;
      } finally {
        release?.();
      }
    });
  };
  return {
    async entries() {
      check();
      const snapshot = await readTripPlanningCopyJournal(owner);
      check();
      return snapshot.entries.filter((e) => {
        const p = checkedTripPlanningCopyEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw tripPlanningCopyFailure();
        return true;
      });
    },
    prepare(args: { operation_id: string; title: string }) {
      check();
      dispatch();
      return run('prepare:' + dependencyIdentity(args, true), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw tripPlanningCopyFailure();
          await beforeSend(args.operation_id);
          const write_context = await port.writeContext(trip);
          await fence();
          const original = prepareTripPlanningCopyOriginal({
            source_url: origin,
            operation_id: args.operation_id,
            title: args.title,
            write_context: parseTripPlanningCopyWriteContext(write_context),
          });
          if (expenseIdentity(original.command.scope) !== expenseIdentity(scope)) throw tripPlanningCopyFailure();
          await beforeSend(original.command.operation_id);
          const entry = await retainTripPlanningCopy(owner, original, native);
          await fence();
          return entry;
        } finally {
          release?.();
        }
      });
    },
    /** Read current destination and a fresh list before any caller exposes success. No new copy or original rewrite. */
    confirm(
      raw: OriginalCommandEntry,
      publish: (result: Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>) => void
    ) {
      const expected = structuredClone(raw);
      return run('confirm:' + dependencyIdentity(expected, true), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw tripPlanningCopyFailure();
          online();
          await fence();
          const { entry } = await exact(expected),
            checked = checkedTripPlanningCopyEntry(entry);
          if (checked.phase !== 'committed') throw tripPlanningCopyFailure();
          const destination = checked.outcome!.acknowledgement!.destination_trip_id,
            destinationContext = repo.captureContext(destination, { revision: false });
          repo.retireTripHeaderRead(destination);
          const current = await withFamilyOperationContext({ assertCurrent: check }, () =>
            repo.tripHeader(destination)
          );
          check();
          destinationContext.assertCurrent();
          if (current.id !== destination || current.family_id !== scope.family_id) throw tripPlanningCopyFailure();
          // Do not join a list request that began before the copy committed.
          repo.invalidate(destination);
          const result = await withFamilyOperationContext({ assertCurrent: check }, () => repo.listTrips(false));
          check();
          destinationContext.assertCurrent();
          const destinationId = ids.register('trip', destination);
          if (result.trips.filter((t) => t.id === destinationId).length !== 1) throw tripPlanningCopyFailure();
          await exact(entry);
          await fence();
          destinationContext.assertCurrent();
          publish(result);
          return entry;
        } finally {
          release?.();
        }
      });
    },
    submit: (entry: OriginalCommandEntry) => command('submit', entry),
    retry: (entry: OriginalCommandEntry) => command('retry', entry),
    inspect: (entry: OriginalCommandEntry) => command('inspect', entry),
    cancel: (entry: OriginalCommandEntry) => command('cancel', entry),
    withdraw: (entry: OriginalCommandEntry) => command('withdraw', entry),
  };
}
