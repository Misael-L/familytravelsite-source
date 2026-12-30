import {
  parseTripLifecycleAck,
  parseTripLifecycleContext,
  parseTripLifecycleScope,
  prepareTripLifecycleCommand,
  type TripLifecycleAction,
  type TripLifecycleContext,
  type TripLifecycleScope,
} from '@family/backend/lib/trips/lifecycle';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { createTripLifecycleRpc, tripLifecyclePort } from '@family/backend/supabase/tripLifecycleRpc';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireLocalOriginalLock, acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { dependencyIdentity } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';
import {
  checkedTripLifecycleEntry,
  markTripLifecycleAttempted,
  markTripLifecycleCancellationPending,
  preserveTripLifecycleOutcome,
  readTripLifecycleJournal,
  retainTripLifecycle,
  withdrawPreparedTripLifecycle,
} from './tripLifecycleJournal';
import { parseTripLifecycleOriginal, tripLifecycleFailure } from './tripLifecycleOriginal';
import { tripLifecycleCommandsQualified } from './tripLifecycleQualification';
type Environment = { source(): string; disposed(): boolean; canDispatch(): boolean };
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
type LifecycleFrame = {
  owner: ReturnType<typeof captureWriteSession>;
  port: ReturnType<typeof tripLifecyclePort>;
  scope: TripLifecycleScope;
  trip: string;
  native: number;
  origin: string;
  check(): void;
  online(): void;
  dispatch(): void;
  fence(): Promise<void>;
  exact(entry: OriginalCommandEntry): Promise<OriginalCommandEntry>;
  beforeSend(operation: string): Promise<void>;
};
type LifecycleRun = (
  key: string,
  local: boolean,
  work: () => Promise<OriginalCommandEntry>
) => Promise<OriginalCommandEntry>;
/** No selected-Trip store, active-parent header assumption, automatic send, or cache replacement. */
export async function createAuthenticatedTripLifecycleWorkspace(
  repo: FamilyFrontendRepository,
  env: Environment,
  selector: string | number
) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = env.source();
  const checkActor = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (env.disposed() || isNativeApp() || env.source() !== origin || getSupabaseUrl() !== origin)
      throw tripLifecycleFailure();
  };
  checkActor();
  const opening = await withFamilyOperationContext({ assertCurrent: checkActor }, () => stayAuthIdentity());
  checkActor();
  const session = await repo.session();
  checkActor();
  const trip = await repo.tripUuid(selector),
    ids = (await repo.views()).ids;
  checkActor();
  const native = ids.register('trip', trip),
    context = repo.captureContext(trip, { revision: false });
  const scope = parseTripLifecycleScope({
    version: 1,
    layer: 'published',
    trip_id: trip,
    family_id: session.familyId,
    user_id: session.userId,
    person_id: session.personId,
    session_id: opening.session_id,
  });
  const check = () => {
    checkActor();
    context.assertCurrent();
    if (opening.user_id !== scope.user_id || repo.knownViews()?.ids !== ids || repo.getLayer(trip) !== 'published')
      throw tripLifecycleFailure();
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw tripLifecycleFailure();
  };
  const dispatch = () => {
    online();
    if (!tripLifecycleCommandsQualified() || !env.canDispatch()) throw tripLifecycleFailure();
  };
  const fence = async () => {
    check();
    const now = await withFamilyOperationContext({ assertCurrent: check }, () => stayAuthIdentity());
    check();
    const current = await repo.session();
    check();
    if (
      !same(now, opening) ||
      current.userId !== scope.user_id ||
      current.familyId !== scope.family_id ||
      current.personId !== scope.person_id
    )
      throw tripLifecycleFailure();
  };
  await fence();
  const bound = createTripLifecycleRpc(opening);
  const port = tripLifecyclePort((name, args) =>
    withFamilyOperationContext({ assertCurrent: check }, () => bound(name, args))
  );
  const exact = async (raw: OriginalCommandEntry) => {
    check();
    const before = await readTripLifecycleJournal(owner),
      entry = before.entries.find((e) => e.id === raw.id);
    check();
    if (!entry || !same(entry, raw)) throw tripLifecycleFailure();
    const p = checkedTripLifecycleEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw tripLifecycleFailure();
    return entry;
  };
  const pending = async (operation: string) => {
    check();
    const before = await readTripLifecycleJournal(owner),
      domains = originalCommandDomains(before.meta),
      creation = await owner.db.syncMeta.get(CREATION_TERMINAL_ARCHIVE_KEY),
      packing = await owner.db.syncMeta.get(PACKING_TERMINAL_ARCHIVE_KEY);
    check();
    if (
      !domains ||
      before.imports ||
      before.rows.some((r) => r.id !== operation && creationAffects(r, trip, native)) ||
      Object.values(domains)
        .flat()
        .some((e) => e.id !== operation && e.state === 'pending') ||
      creationTerminalBlocks(creation, trip, operation) ||
      hasPendingPackingTerminal(packing, trip)
    )
      throw tripLifecycleFailure();
    const files = await openTripFileUploadStore(repo, trip);
    check();
    await files.assertSettled();
    check();
  };
  const beforeSend = lifecycleBeforeSend({ dispatch, fence, pending });
  return createLifecycleControls({
    owner,
    port,
    scope,
    trip,
    native,
    origin,
    check,
    online,
    dispatch,
    fence,
    exact,
    beforeSend,
  });
}
function lifecycleBeforeSend(frame: {
  dispatch(): void;
  fence(): Promise<void>;
  pending(operation: string): Promise<void>;
}) {
  return async (operation: string) => {
    frame.dispatch();
    await frame.fence();
    await frame.pending(operation);
    await frame.fence();
    frame.dispatch();
  };
}
function createLifecycleCommand(frame: LifecycleFrame, run: LifecycleRun) {
  const { scope, exact, online, fence, owner, beforeSend, dispatch, port } = frame;
  return (kind: Action, raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedTripLifecycleEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), kind === 'withdraw', async () => {
      let entry = await exact(expected);
      const checked = checkedTripLifecycleEntry(entry);
      if (kind === 'withdraw') return withdrawPreparedTripLifecycle(owner, entry);
      online();
      await fence();
      if (
        kind === 'submit'
          ? checked.phase !== 'prepared'
          : kind === 'retry'
            ? checked.phase !== 'attempted'
            : checked.phase === 'withdrawn'
      )
        throw tripLifecycleFailure();
      if (kind === 'submit' || kind === 'retry') {
        if (!same(checked.original.command.scope, scope)) throw tripLifecycleFailure();
        await beforeSend(entry.id);
        if (kind === 'submit') entry = await markTripLifecycleAttempted(owner, entry, scope);
        await beforeSend(entry.id);
        await exact(entry);
      } else if (kind === 'cancel') {
        dispatch();
        if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
          entry = await markTripLifecycleCancellationPending(owner, entry);
      }
      await fence();
      await exact(entry);
      let outcome;
      if (kind === 'submit' || kind === 'retry') {
        dispatch();
        const ack = parseTripLifecycleAck(await port.save(checked.original.command), checked.original.command);
        outcome = {
          format: 'family.trip-lifecycle-outcome.v1',
          operation_id: entry.id,
          current_scope: scope,
          status: ack.status,
          acknowledgement: ack,
        };
      } else outcome = await port.outcome(checked.original.command, kind === 'cancel');
      await fence();
      const done = await preserveTripLifecycleOutcome(owner, entry, outcome, scope);
      await fence();
      return done;
    });
  };
}
function createLifecycleControls(frame: LifecycleFrame) {
  const { owner, port, scope, trip, native, origin, check, online, fence, exact, beforeSend } = frame;
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, local: boolean, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) return flight.key === key ? flight.promise : Promise.reject(tripLifecycleFailure());
    const promise = (async () => {
      const release = local ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw tripLifecycleFailure();
        return await work();
      } finally {
        release?.();
      }
    })();
    flight = { key, promise };
    const clear = () => {
      if (flight?.promise === promise) flight = undefined;
    };
    void promise.then(clear, clear);
    return promise;
  };
  const observe = async () => {
    online();
    await fence();
    const current = parseTripLifecycleContext(await port.context(trip));
    await fence();
    if (!same(current.scope, scope)) throw tripLifecycleFailure();
    return current;
  };
  const command = createLifecycleCommand(frame, run);

  return {
    observe,
    async entries() {
      check();
      const all = await readTripLifecycleJournal(owner);
      check();
      return all.entries.filter((e) => {
        const p = checkedTripLifecycleEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw tripLifecycleFailure();
        return true;
      });
    },
    prepare(args: { operation_id: string; action: TripLifecycleAction; context: TripLifecycleContext }) {
      if (Object.keys(args).sort().join(',') !== 'action,context,operation_id') throw tripLifecycleFailure();
      const original = parseTripLifecycleOriginal({
        format: 'family.trip-lifecycle-original.v1',
        source_url: origin,
        command: prepareTripLifecycleCommand(args.context, args.action, args.operation_id),
      });
      const observed = parseTripLifecycleContext(args.context);
      if (!same(original.command.scope, scope)) throw tripLifecycleFailure();
      return run('prepare:' + dependencyIdentity(original, true), false, async () => {
        await beforeSend(original.command.operation_id);
        const current = await observe();
        if (!same(current, observed)) throw tripLifecycleFailure();
        await beforeSend(original.command.operation_id);
        const entry = await retainTripLifecycle(owner, original, native);
        await fence();
        return entry;
      });
    },
    async readCurrent(raw: OriginalCommandEntry) {
      const expected = structuredClone(raw);
      check();
      await exact(expected);
      const current = await observe();
      await exact(expected);
      return current;
    },
    submit: (e: OriginalCommandEntry) => command('submit', e),
    retry: (e: OriginalCommandEntry) => command('retry', e),
    inspect: (e: OriginalCommandEntry) => command('inspect', e),
    cancel: (e: OriginalCommandEntry) => command('cancel', e),
    withdraw: (e: OriginalCommandEntry) => command('withdraw', e),
  };
}
