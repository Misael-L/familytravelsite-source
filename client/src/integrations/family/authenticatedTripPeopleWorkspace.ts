import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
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
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { dependencyIdentity } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';
import {
  parseTripPeopleAck,
  parseTripPeopleContext,
  parseTripPeopleScope,
  prepareTripPeopleCommand,
  tripPeopleKind,
  tripPeopleSubject,
  type TripPeopleContext,
  type TripPeopleDesired,
  type TripPeopleKind,
  type TripPeopleScope,
} from './tripPeopleCommandContract';
import { tripPeopleCommandsQualified } from './tripPeopleCommandQualification';
import {
  checkedTripPeopleEntry,
  markTripPeopleAttempted,
  markTripPeopleCancellationPending,
  preserveTripPeopleOutcome,
  readTripPeopleJournal,
  retainTripPeople,
  withdrawPreparedTripPeople,
} from './tripPeopleJournal';
import { parseTripPeopleOriginal, tripPeopleFailure } from './tripPeopleOriginal';
import { createTripPeopleRpc, tripPeoplePort } from './tripPeopleRpc';
type Environment = { source(): string; disposed(): boolean; canDispatch(): boolean };
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
type PeopleFrame = {
  owner: ReturnType<typeof captureWriteSession>;
  port: ReturnType<typeof tripPeoplePort>;
  scope: TripPeopleScope;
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
type PeopleRun = (
  key: string,
  local: boolean,
  work: () => Promise<OriginalCommandEntry>
) => Promise<OriginalCommandEntry>;
/** No selected-Trip store, active-parent header assumption, automatic send, or cache replacement. */
export async function createAuthenticatedTripPeopleWorkspace(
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
      throw tripPeopleFailure();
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
  const scope = parseTripPeopleScope({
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
      throw tripPeopleFailure();
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw tripPeopleFailure();
  };
  const dispatch = () => {
    online();
    if (!tripPeopleCommandsQualified() || !env.canDispatch()) throw tripPeopleFailure();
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
      throw tripPeopleFailure();
  };
  await fence();
  const bound = createTripPeopleRpc(opening);
  const port = tripPeoplePort((name, args) =>
    withFamilyOperationContext({ assertCurrent: check }, () => bound(name, args))
  );
  const exact = async (raw: OriginalCommandEntry) => {
    check();
    const before = await readTripPeopleJournal(owner),
      entry = before.entries.find((e) => e.id === raw.id);
    check();
    if (!entry || !same(entry, raw)) throw tripPeopleFailure();
    const p = checkedTripPeopleEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw tripPeopleFailure();
    return entry;
  };
  const pending = async (operation: string) => {
    check();
    const before = await readTripPeopleJournal(owner),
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
      throw tripPeopleFailure();
    const files = await openTripFileUploadStore(repo, trip);
    check();
    await files.assertSettled();
    check();
  };
  const beforeSend = peopleBeforeSend({ dispatch, fence, pending });
  return createPeopleControls({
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
function peopleBeforeSend(frame: {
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
function createPeopleCommand(frame: PeopleFrame, run: PeopleRun) {
  const { scope, exact, online, fence, owner, beforeSend, dispatch, port } = frame;
  return (kind: Action, raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedTripPeopleEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), kind === 'withdraw', async () => {
      let entry = await exact(expected);
      const checked = checkedTripPeopleEntry(entry);
      if (kind === 'withdraw') return withdrawPreparedTripPeople(owner, entry);
      online();
      await fence();
      if (
        kind === 'submit'
          ? checked.phase !== 'prepared'
          : kind === 'retry'
            ? checked.phase !== 'attempted'
            : checked.phase === 'withdrawn'
      )
        throw tripPeopleFailure();
      if (kind === 'submit' || kind === 'retry') {
        if (!same(checked.original.command.scope, scope)) throw tripPeopleFailure();
        await beforeSend(entry.id);
        if (kind === 'submit') entry = await markTripPeopleAttempted(owner, entry, scope);
        await beforeSend(entry.id);
        await exact(entry);
      } else if (kind === 'cancel') {
        dispatch();
        if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
          entry = await markTripPeopleCancellationPending(owner, entry);
      }
      await fence();
      await exact(entry);
      let outcome;
      if (kind === 'submit' || kind === 'retry') {
        dispatch();
        const ack = parseTripPeopleAck(await port.save(checked.original.command), checked.original.command);
        outcome = {
          format: `family.trip-${tripPeopleKind(checked.original.command)}-outcome.v1`,
          operation_id: entry.id,
          current_scope: scope,
          status: ack.status,
          acknowledgement: ack,
        };
      } else outcome = await port.outcome(checked.original.command, kind === 'cancel');
      await fence();
      const done = await preserveTripPeopleOutcome(owner, entry, outcome, scope);
      await fence();
      return done;
    });
  };
}
function createPeopleControls(frame: PeopleFrame) {
  const { owner, port, scope, trip, native, origin, check, online, fence, exact, beforeSend } = frame;
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, local: boolean, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) return flight.key === key ? flight.promise : Promise.reject(tripPeopleFailure());
    const promise = (async () => {
      const release = local ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw tripPeopleFailure();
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
  const observe = async (kind: TripPeopleKind, person: string | null) => {
    online();
    await fence();
    const current = parseTripPeopleContext(await port.context(kind, trip, person), kind, scope, person);
    await fence();
    if (!same(current.scope, scope)) throw tripPeopleFailure();
    return current;
  };
  const command = createPeopleCommand(frame, run);

  return {
    observe,
    async entries() {
      check();
      const all = await readTripPeopleJournal(owner);
      check();
      return all.entries.filter((e) => {
        const p = checkedTripPeopleEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw tripPeopleFailure();
        return true;
      });
    },
    prepare(args: { operation_id: string; desired: TripPeopleDesired; context: TripPeopleContext }) {
      if (Object.keys(args).sort().join(',') !== 'context,desired,operation_id') throw tripPeopleFailure();
      const original = parseTripPeopleOriginal({
        format: 'family.trip-people-original.v1',
        source_url: origin,
        command: prepareTripPeopleCommand(args.context, args.desired, args.operation_id, scope),
      });
      const kind = tripPeopleKind(original.command),
        person = tripPeopleSubject(original.command);
      const observed = parseTripPeopleContext(args.context, kind, scope, person);
      if (!same(original.command.scope, scope)) throw tripPeopleFailure();
      return run('prepare:' + dependencyIdentity(original, true), false, async () => {
        await beforeSend(original.command.operation_id);
        const current = await observe(kind, person);
        if (!same(current, observed)) throw tripPeopleFailure();
        await beforeSend(original.command.operation_id);
        const entry = await retainTripPeople(owner, original, native);
        await fence();
        return entry;
      });
    },
    async readCurrent(raw: OriginalCommandEntry) {
      const expected = structuredClone(raw);
      check();
      await exact(expected);
      const checked = checkedTripPeopleEntry(expected),
        c = checked.original.command;
      const result = checked.outcome?.acknowledgement;
      const subject =
        result?.format === 'family.trip-guest-ack.v1' && result.status === 'committed'
          ? result.guest_person_id
          : tripPeopleSubject(c);
      const current = await observe(tripPeopleKind(c), subject);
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
