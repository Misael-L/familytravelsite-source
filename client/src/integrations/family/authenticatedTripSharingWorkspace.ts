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
import { parseTripInvitationContext } from './tripInvitationContext';
import { parseTripLinkContext, type TripLinkPurpose } from './tripLinkLifecycleContract';
import {
  parseTripSharingAck,
  parseTripSharingCommand,
  parseTripSharingScope,
  type TripSharingCommand,
  type TripSharingScope,
} from './tripSharingCommandContract';
import {
  checkedTripSharingEntry,
  markTripSharingAttempted,
  markTripSharingCancellationPending,
  preserveTripSharingOutcome,
  readTripSharingJournal,
  retainTripSharing,
  withdrawPreparedTripSharing,
} from './tripSharingJournal';
import { parseTripSharingOriginal, tripSharingFailure } from './tripSharingOriginal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
import { createTripSharingRpc, tripSharingPort } from './tripSharingRpc';
type Environment = { source(): string; disposed(): boolean; canDispatch(): boolean };
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
type SharingFrame = {
  owner: ReturnType<typeof captureWriteSession>;
  port: ReturnType<typeof tripSharingPort>;
  scope: TripSharingScope;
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
type SharingRun = (
  key: string,
  local: boolean,
  work: () => Promise<OriginalCommandEntry>
) => Promise<OriginalCommandEntry>;
/** No selected-Trip store, active-parent header assumption, automatic send, or cache replacement. */
export async function createAuthenticatedTripSharingWorkspace(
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
      throw tripSharingFailure();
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
  const scope = parseTripSharingScope({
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
      throw tripSharingFailure();
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw tripSharingFailure();
  };
  const dispatch = () => {
    online();
    if (!tripSharingCommandsQualified() || !env.canDispatch()) throw tripSharingFailure();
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
      throw tripSharingFailure();
  };
  await fence();
  const bound = createTripSharingRpc(opening);
  const port = tripSharingPort((name, args) =>
    withFamilyOperationContext({ assertCurrent: check }, () => bound(name, args))
  );
  const exact = async (raw: OriginalCommandEntry) => {
    check();
    const before = await readTripSharingJournal(owner),
      entry = before.entries.find((e) => e.id === raw.id);
    check();
    if (!entry || !same(entry, raw)) throw tripSharingFailure();
    const p = checkedTripSharingEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw tripSharingFailure();
    return entry;
  };
  const pending = async (operation: string) => {
    check();
    const before = await readTripSharingJournal(owner),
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
      throw tripSharingFailure();
    const files = await openTripFileUploadStore(repo, trip);
    check();
    await files.assertSettled();
    check();
  };
  const beforeSend = sharingBeforeSend({ dispatch, fence, pending });
  return createSharingControls({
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
function sharingBeforeSend(frame: {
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
function createSharingCommand(frame: SharingFrame, run: SharingRun) {
  const { scope, exact, online, fence, owner, beforeSend, dispatch, port } = frame;
  return (kind: Action, raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedTripSharingEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), kind === 'withdraw', async () => {
      let entry = await exact(expected);
      const checked = checkedTripSharingEntry(entry);
      if (kind === 'withdraw') return withdrawPreparedTripSharing(owner, entry);
      online();
      await fence();
      if (
        kind === 'submit'
          ? checked.phase !== 'prepared'
          : kind === 'retry'
            ? checked.phase !== 'attempted'
            : checked.phase === 'withdrawn'
      )
        throw tripSharingFailure();
      if (kind === 'submit' || kind === 'retry') {
        if (!same(checked.original.command.scope, scope)) throw tripSharingFailure();
        await beforeSend(entry.id);
        if (kind === 'submit') entry = await markTripSharingAttempted(owner, entry, scope);
        await beforeSend(entry.id);
        await exact(entry);
      } else if (kind === 'cancel') {
        dispatch();
        if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
          entry = await markTripSharingCancellationPending(owner, entry);
      }
      await fence();
      await exact(entry);
      let outcome;
      if (kind === 'submit' || kind === 'retry') {
        dispatch();
        const ack = parseTripSharingAck(await port.save(checked.original.command), checked.original.command);
        outcome = {
          format:
            checked.original.command.format === 'family.trip-link-command.v1'
              ? 'family.trip-link-outcome.v1'
              : 'family.trip-invitation-outcome.v1',
          operation_id: entry.id,
          current_scope: scope,
          status: ack.status,
          acknowledgement: ack,
        };
      } else outcome = await port.outcome(checked.original.command, kind === 'cancel');
      await fence();
      const done = await preserveTripSharingOutcome(owner, entry, outcome, scope);
      await fence();
      return done;
    });
  };
}
function createSharingControls(frame: SharingFrame) {
  const { owner, port, scope, trip, native, origin, check, online, fence, exact, beforeSend } = frame;
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, local: boolean, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) return flight.key === key ? flight.promise : Promise.reject(tripSharingFailure());
    const promise = (async () => {
      const release = local ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw tripSharingFailure();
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
  const observeLink = async (purpose: TripLinkPurpose) => {
    online();
    await fence();
    const current = parseTripLinkContext(await port.linkContext(trip, purpose), { scope, purpose });
    await fence();
    return current;
  };
  const observeInvitation = async (hash: string) => {
    online();
    await fence();
    const current = await parseTripInvitationContext(await port.invitationContext(hash), {
      identity: {
        family_id: scope.family_id,
        user_id: scope.user_id,
        person_id: scope.person_id,
        session_id: scope.session_id,
      },
      token_sha256: hash,
    });
    await fence();
    if (!same(current.scope, scope)) throw tripSharingFailure();
    return current;
  };
  const command = createSharingCommand(frame, run);

  return {
    observeLink,
    observeInvitation,
    async entries() {
      check();
      const all = await readTripSharingJournal(owner);
      check();
      return all.entries.filter((e) => {
        const p = checkedTripSharingEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw tripSharingFailure();
        return true;
      });
    },
    prepare(raw: TripSharingCommand) {
      const c = parseTripSharingCommand(raw);
      if (!same(c.scope, scope)) throw tripSharingFailure();
      const original = parseTripSharingOriginal({
        format: 'family.trip-sharing-original.v1',
        source_url: origin,
        command: c,
      });
      return run('prepare:' + dependencyIdentity(original, true), false, async () => {
        await beforeSend(c.operation_id);
        if (c.format === 'family.trip-link-command.v1') {
          const now = await observeLink(c.purpose);
          if (
            now.expected_trip_revision !== c.expected_trip_revision ||
            now.state.revision !== c.expected_link_revision
          )
            throw tripSharingFailure();
        } else {
          const now = await observeInvitation(c.token_sha256);
          if (
            now.link.link_id !== c.link_id ||
            now.expected_revision !== c.expected_revision ||
            now.subject_sha256 !== c.subject_sha256
          )
            throw tripSharingFailure();
        }
        await beforeSend(c.operation_id);
        const entry = await retainTripSharing(owner, original, native);
        await fence();
        return entry;
      });
    },
    submit: (e: OriginalCommandEntry) => command('submit', e),
    retry: (e: OriginalCommandEntry) => command('retry', e),
    inspect: (e: OriginalCommandEntry) => command('inspect', e),
    cancel: (e: OriginalCommandEntry) => command('cancel', e),
    withdraw: (e: OriginalCommandEntry) => command('withdraw', e),
  };
}
