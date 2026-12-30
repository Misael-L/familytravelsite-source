import type { ExpenseClientOwner } from '@family/backend/lib/costs/expenseCommandClient';
import { expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import type { StayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { dependencyIdentity } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import type { createRetainedCopyJournal } from './retainedCopyJournal';
import type { CopyAck, CopyOriginal, CopyOutcome, RetainedCopyProtocol } from './retainedCopyProtocol';
import { createRetainedCopyRecovery, type RetainedCopyClient } from './retainedCopyRecovery';
import { openTripFileUploadStore } from './tripFileUploadStore';
export type RetainedCopyWorkspaceEnvironment = {
  source(): string;
  disposed(): boolean;
  /** Client admission only. Current SQL session, permission and rollout checks remain authoritative. */
  canDispatch(): boolean;
};
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);

export async function createAuthenticatedRetainedCopyWorkspace<
  O extends CopyOriginal,
  A extends CopyAck,
  R extends CopyOutcome<A>,
>(
  repo: FamilyFrontendRepository,
  env: RetainedCopyWorkspaceEnvironment,
  selector: number | string,
  dialect: {
    qualified(): boolean;
    recoveryQualified(): boolean;
    protocol: RetainedCopyProtocol<O, A, R>;
    journal: ReturnType<typeof createRetainedCopyJournal<O, A, R>>;
    client(
      identity: StayAuthIdentity,
      check: () => void,
      owner: ExpenseClientOwner
    ): RetainedCopyClient<O, A, R> & {
      writeContext(trip: string): Promise<unknown>;
      prepare(input: { source_url: string; operation_id: string; title: string; write_context: unknown }): O;
    };
    confirmDestination?(repo: FamilyFrontendRepository, ack: A, check: () => void): Promise<void>;
  }
) {
  const { failure: failure } = dialect.protocol;
  const { checked: checkedEntry, read: readJournal, retain: retainOriginal } = dialect.journal;
  const owner = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = env.source(),
    nativeSurface = isNativeApp();
  const checkActor = () => {
    owner.assertCurrent();
    actor.assertCurrent();
    if (
      !dialect.qualified() ||
      env.disposed() ||
      env.source() !== origin ||
      getSupabaseUrl() !== origin ||
      isNativeApp() !== nativeSurface
    )
      throw failure();
  };
  const online = () => {
    if (isEffectivelyOffline()) throw failure();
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
      throw failure();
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
      throw failure();
  };
  const dispatch = () => {
    check();
    online();
    if (nativeSurface || !env.canDispatch()) throw failure();
  };
  const header = async () => {
    check();
    online();
    repo.retireTripHeaderRead(trip);
    const current = await withFamilyOperationContext({ assertCurrent: check }, () => repo.tripHeader(trip));
    check();
    if (current.id !== trip || current.family_id !== scope.family_id) throw failure();
  };
  await fence();
  const copy = dialect.client(opening, check, {
    source: () => origin,
    scope: () => scope,
    surface: 'web',
    assertCurrent: check,
  });
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected)) throw failure();
    const p = checkedEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin) throw failure();
    return { before, entry };
  };
  const pending = async (operation: string) => {
    check();
    const before = await readJournal(owner),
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
      throw failure();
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
      if (flight.key !== key) return Promise.reject(failure());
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
  const recovery = createRetainedCopyRecovery(
    owner,
    scope,
    native,
    copy,
    {
      assertCurrent: check,
      currentScope: () => scope,
      fence,
      canDispatch: () => dialect.qualified() && env.canDispatch(),
      canRetry: () => dialect.qualified() && env.canDispatch(),
      beforeSend: async () => {
        await header();
        const files = await openTripFileUploadStore(repo, trip);
        check();
        await files.assertSettled();
        check();
        await fence();
      },
    },
    dialect.protocol,
    dialect.journal,
    dialect.recoveryQualified
  );
  return {
    entries: recovery.entries,
    prepare(args: { operation_id: string; title: string }) {
      check();
      dispatch();
      return run('prepare:' + dependencyIdentity(args, true), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw failure();
          await beforeSend(args.operation_id);
          const write_context = await copy.writeContext(trip);
          await fence();
          const original = copy.prepare({
            source_url: origin,
            operation_id: args.operation_id,
            title: args.title,
            write_context,
          });
          if (expenseIdentity(original.command.scope) !== expenseIdentity(scope)) throw failure();
          await beforeSend(original.command.operation_id);
          const entry = await retainOriginal(owner, original, native);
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
          if (!release) throw failure();
          online();
          await fence();
          const { entry } = await exact(expected),
            checked = checkedEntry(entry);
          const acknowledgement = checked.outcome?.acknowledgement;
          if (checked.phase !== 'committed' || !acknowledgement) throw failure();
          const destination = acknowledgement.destination_trip_id,
            destinationContext = repo.captureContext(destination, { revision: false });
          repo.retireTripHeaderRead(destination);
          const current = await withFamilyOperationContext({ assertCurrent: check }, () =>
            repo.tripHeader(destination)
          );
          check();
          destinationContext.assertCurrent();
          if (current.id !== destination || current.family_id !== scope.family_id) throw failure();
          // Do not join a list request that began before the copy committed.
          repo.invalidate(destination);
          const result = await withFamilyOperationContext({ assertCurrent: check }, () => repo.listTrips(false));
          check();
          destinationContext.assertCurrent();
          const destinationId = ids.register('trip', destination);
          if (result.trips.filter((t) => t.id === destinationId).length !== 1) throw failure();
          await dialect.confirmDestination?.(repo, acknowledgement, check);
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
    submit: recovery.submit,
    retry: recovery.retry,
    inspect: recovery.inspect,
    cancel: recovery.cancel,
    withdraw: recovery.withdraw,
  };
}
