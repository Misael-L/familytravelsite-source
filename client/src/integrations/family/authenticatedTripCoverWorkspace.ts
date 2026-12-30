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
import { dependencyIdentity } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import {
  parseTripCoverAckV2,
  parseTripCoverContextV2,
  prepareTripCoverCommandV2,
  type TripCoverContextV2,
  type TripCoverDesiredV2,
} from './tripCoverCommandContract';
import { tripCoverCommandsV2Qualified, tripCoverUploadsV2Qualified } from './tripCoverCommandQualification';
import { createTripCoverPortV2 } from './tripCoverRpc';
import { openTripFileUploadStore } from './tripFileUploadStore';
import { metadataBytesDigest, parseTripMetadataScope, sameMetadataScope } from './tripMetadataCommandContract';
import {
  checkedTripCoverEntryV2,
  markTripMetadataAttempted,
  markTripMetadataCancellationPending,
  preserveTripMetadataOutcome,
  readTripMetadataImage,
  readTripMetadataJournal,
  retainTripMetadata,
  withdrawPreparedTripMetadata,
} from './tripMetadataJournal';
import { parseTripCoverOriginalV2, tripMetadataFailure } from './tripMetadataOriginal';
type Env = { source(): string; disposed(): boolean; canDispatch(): boolean };
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
/** One source-owned request. No active-only Trip header read, automatic send,
 * scope rebase, cache replacement or receipt-derived planner publication. */
export async function createAuthenticatedTripCoverWorkspaceV2(
  repo: FamilyFrontendRepository,
  env: Env,
  selector: string | number
) {
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = env.source();
  const checkActor = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (env.disposed() || isNativeApp() || env.source() !== origin || getSupabaseUrl() !== origin)
      throw tripMetadataFailure();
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
  const scope = parseTripMetadataScope({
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
      throw tripMetadataFailure();
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw tripMetadataFailure();
  };
  const dispatch = () => {
    online();
    if (!tripCoverCommandsV2Qualified() || !env.canDispatch()) throw tripMetadataFailure();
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
      throw tripMetadataFailure();
  };
  await fence();
  const rawPort = createTripCoverPortV2(scope),
    call = <T>(work: () => Promise<T>) => withFamilyOperationContext({ assertCurrent: check }, work);
  const port = {
    context: () => call(() => rawPort.context()),
    save: (p: Parameters<typeof rawPort.save>[0]) => call(() => rawPort.save(p)),
    upload: (p: Parameters<typeof rawPort.upload>[0], bytes: ArrayBuffer) => call(() => rawPort.upload(p, bytes)),
    outcome: (p: Parameters<typeof rawPort.outcome>[0], cancel: boolean) => call(() => rawPort.outcome(p, cancel)),
  };
  const exact = async (raw: OriginalCommandEntry) => {
    check();
    const rows = await readTripMetadataJournal(owner);
    check();
    const e = rows.entries.find((e) => e.id === raw.id);
    if (!e || !same(e, raw)) throw tripMetadataFailure();
    const p = (await checkedTripCoverEntryV2(e)).original;
    check();
    if (e.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw tripMetadataFailure();
    return e;
  };
  const pending = async (operation: string) => {
    check();
    const before = await readTripMetadataJournal(owner),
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
      throw tripMetadataFailure();
    const uploads = await openTripFileUploadStore(repo, trip);
    check();
    await uploads.assertSettled();
    check();
  };
  const beforeSend = async (operation: string) => {
    dispatch();
    await fence();
    await pending(operation);
    await fence();
    dispatch();
  };
  let flight: { key: string; promise: Promise<OriginalCommandEntry> } | undefined;
  const run = (key: string, local: boolean, work: () => Promise<OriginalCommandEntry>) => {
    check();
    if (flight) return flight.key === key ? flight.promise : Promise.reject(tripMetadataFailure());
    const promise = (async () => {
      const release = local ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw tripMetadataFailure();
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
    const value = await parseTripCoverContextV2(await port.context(), scope);
    await fence();
    return value;
  };
  const action = (kind: Action, raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    return run(kind + ':' + dependencyIdentity(expected, true), kind === 'withdraw', async () => {
      let entry = await exact(expected);
      const checked = await checkedTripCoverEntryV2(entry);
      check();
      if (kind === 'withdraw') return withdrawPreparedTripMetadata(owner, entry);
      if (
        (kind === 'submit' || kind === 'retry') &&
        checked.original.command.desired.kind === 'upload' &&
        !tripCoverUploadsV2Qualified()
      )
        throw tripMetadataFailure();
      online();
      await fence();
      if (
        kind === 'submit'
          ? checked.phase !== 'prepared'
          : kind === 'retry'
            ? checked.phase !== 'attempted'
            : checked.phase === 'withdrawn'
      )
        throw tripMetadataFailure();
      if (kind === 'submit' || kind === 'retry') {
        if (!sameMetadataScope(checked.original.command.scope, scope)) throw tripMetadataFailure();
        await beforeSend(entry.id);
        if (kind === 'submit') entry = await markTripMetadataAttempted(owner, entry, scope);
        await beforeSend(entry.id);
        await exact(entry);
      } else if (kind === 'cancel') {
        dispatch();
        if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
          entry = await markTripMetadataCancellationPending(owner, entry);
      }
      const c = checked.original.command;
      await fence();
      await exact(entry);
      let outcome;
      if (kind === 'submit' || kind === 'retry') {
        dispatch();
        const bytes = c.desired.kind === 'upload' ? await readTripMetadataImage(owner, entry) : undefined;
        await beforeSend(entry.id);
        await exact(entry);
        const ack = await parseTripCoverAckV2(bytes ? await port.upload(c, bytes) : await port.save(c), c);
        check();
        if (ack.status !== 'committed') throw tripMetadataFailure();
        outcome = {
          format: 'family.trip-cover-outcome.v2',
          operation_id: entry.id,
          current_scope: scope,
          status: ack.status,
          acknowledgement: ack,
        };
      } else outcome = await port.outcome(c, kind === 'cancel');
      await fence();
      const done = await preserveTripMetadataOutcome(owner, entry, outcome, scope);
      await fence();
      return done;
    });
  };
  return {
    scope,
    observe,
    async entries() {
      check();
      const all = await readTripMetadataJournal(owner);
      check();
      return all.entries.filter((e) => {
        if ((e.row.body as { format?: unknown } | null)?.format !== 'family.trip-metadata-original.v2') return false;
        const p = parseTripCoverOriginalV2(e.row.body);
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw tripMetadataFailure();
        return true;
      });
    },
    async prepare(args: {
      operation_id: string;
      desired: TripCoverDesiredV2;
      context: TripCoverContextV2;
      image?: ArrayBuffer;
    }) {
      check();
      const keys = Object.keys(args).sort().join(',');
      if (keys !== 'context,desired,operation_id' && keys !== 'context,desired,image,operation_id')
        throw tripMetadataFailure();
      const observed = structuredClone(args.context),
        desired = structuredClone(args.desired),
        operation = args.operation_id,
        image = args.image === undefined ? undefined : (ArrayBuffer.prototype.slice.call(args.image, 0) as ArrayBuffer);
      const original = parseTripCoverOriginalV2({
        format: 'family.trip-metadata-original.v2',
        source_url: origin,
        command: await prepareTripCoverCommandV2(observed, desired, operation, scope),
      });
      check();
      const c = original.command,
        upload = c.format === 'family.trip-cover-command.v2' && c.desired.kind === 'upload';
      if (upload) {
        if (
          c.format !== 'family.trip-cover-command.v2' ||
          c.desired.kind !== 'upload' ||
          !image ||
          image.byteLength !== c.desired.byte_size ||
          (await metadataBytesDigest(image)) !== c.desired.sha256
        )
          throw tripMetadataFailure();
      } else if (image) throw tripMetadataFailure();
      check();
      return run('prepare:' + dependencyIdentity(original, true), false, async () => {
        await beforeSend(c.operation_id);
        const current = await observe();
        if (!same(current, observed)) throw tripMetadataFailure();
        await beforeSend(c.operation_id);
        const entry = await retainTripMetadata(owner, original, native, image);
        await fence();
        return entry;
      });
    },
    async readCurrent(raw: OriginalCommandEntry) {
      const expected = structuredClone(raw);
      await exact(expected);
      const p = await checkedTripCoverEntryV2(expected);
      check();
      if (p.phase !== 'committed') throw tripMetadataFailure();
      const current = await observe();
      const ack = p.outcome?.acknowledgement;
      if (!ack || ack.revision_after === null || current.expected_revision < ack.revision_after)
        throw tripMetadataFailure();
      await exact(expected);
      return current;
    },
    submit: (e: OriginalCommandEntry) => action('submit', e),
    retry: (e: OriginalCommandEntry) => action('retry', e),
    inspect: (e: OriginalCommandEntry) => action('inspect', e),
    cancel: (e: OriginalCommandEntry) => action('cancel', e),
    withdraw: (e: OriginalCommandEntry) => action('withdraw', e),
  };
}
