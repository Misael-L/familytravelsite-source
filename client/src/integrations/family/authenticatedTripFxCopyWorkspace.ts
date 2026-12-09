import { expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { createTripFxCopyClient } from '@family/backend/lib/costs/tripFxCopyClient';
import { createExpenseFxRpc, expenseFxCopyPort, type ExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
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
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { dependencyIdentity } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';
import {
  checkedTripFxCopyEntry,
  markTripFxCopyAttempted,
  preserveTripFxCopyOutcome,
  readTripFxCopyJournal,
  retainTripFxCopy,
  withdrawPreparedTripFxCopy,
} from './tripFxCopyJournal';
import { parseTripFxCopyOriginal, tripFxCopyFailure } from './tripFxCopyOriginal';

type Environment = {
  source(): string;
  disposed(): boolean;
  /** Client admission only. Current SQL session, permission and rollout checks remain authoritative. */
  canDispatch(): boolean;
};
type Action = 'submit' | 'retry' | 'inspect' | 'withdraw';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);

/** Explicit local qualification only. No selected-Trip store, optimistic destination, automatic send or replacement operation. */
export async function createAuthenticatedTripFxCopyWorkspace(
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
      !expenseFxRecoveryQualificationEnabled() ||
      env.disposed() ||
      env.source() !== origin ||
      getSupabaseUrl() !== origin ||
      isNativeApp() !== nativeSurface
    )
      throw tripFxCopyFailure();
  };
  const online = () => {
    if (isEffectivelyOffline()) throw tripFxCopyFailure();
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
      throw tripFxCopyFailure();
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
      throw tripFxCopyFailure();
  };
  const dispatch = () => {
    check();
    online();
    if (nativeSurface || !env.canDispatch()) throw tripFxCopyFailure();
  };
  const header = async () => {
    check();
    online();
    repo.retireTripHeaderRead(trip);
    const current = await withFamilyOperationContext({ assertCurrent: check }, () => repo.tripHeader(trip));
    check();
    if (current.id !== trip || current.family_id !== scope.family_id) throw tripFxCopyFailure();
  };
  await fence();
  const rpc = createExpenseFxRpc(opening),
    call: ExpenseFxRpc = (name, args) => withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args)),
    port = expenseFxCopyPort(call);
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readTripFxCopyJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected)) throw tripFxCopyFailure();
    const p = checkedTripFxCopyEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw tripFxCopyFailure();
    return { before, entry };
  };
  const pending = async (operation: string) => {
    check();
    const before = await readTripFxCopyJournal(owner),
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
      throw tripFxCopyFailure();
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
      if (flight.key !== key) return Promise.reject(tripFxCopyFailure());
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
    checkedTripFxCopyEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw tripFxCopyFailure();
        let { entry } = await exact(expected);
        const checked = checkedTripFxCopyEntry(entry);
        if (kind === 'withdraw') {
          if (checked.phase !== 'prepared') throw tripFxCopyFailure();
          return await withdrawPreparedTripFxCopy(owner, entry);
        }
        online();
        await fence();
        if (
          kind === 'submit'
            ? checked.phase !== 'prepared'
            : kind === 'retry'
              ? checked.phase !== 'attempted'
              : !['attempted', 'committed'].includes(checked.phase)
        )
          throw tripFxCopyFailure();
        if (kind !== 'inspect') {
          await beforeSend(entry.id);
          if (kind === 'submit') entry = await markTripFxCopyAttempted(owner, entry, scope);
        }
        const client = createTripFxCopyClient(
          {
            copy: async (original, currentScope) => {
              await beforeSend(entry.id);
              await exact(entry);
              dispatch();
              return port.copy(original, currentScope);
            },
            outcome: async (operation, currentScope) => {
              online();
              await fence();
              await header();
              await exact(entry);
              return port.outcome(operation, currentScope);
            },
          },
          {
            source: () => origin,
            scope: () => scope,
            assertCurrent: check,
            canDispatch: () => env.canDispatch(),
            surface: nativeSurface ? 'native' : 'web',
          }
        );
        const outcome = await client[kind](checked.original);
        await fence();
        await exact(entry);
        // Recovery does not depend on unrelated pending work. The atomic
        // journal transition keeps every other queue row and original intact.
        const done = await preserveTripFxCopyOutcome(owner, entry, outcome, scope);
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
      const snapshot = await readTripFxCopyJournal(owner);
      check();
      return snapshot.entries.filter((e) => {
        const p = checkedTripFxCopyEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw tripFxCopyFailure();
        return true;
      });
    },
    prepare(args: { operation_id: string; title: string }) {
      check();
      dispatch();
      const original = parseTripFxCopyOriginal({
        format: 'family.trip-fx-copy-intent.v1',
        source_url: origin,
        command: { operation_id: args.operation_id, title: args.title, scope },
      });
      return run('prepare:' + expenseIdentity(original), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw tripFxCopyFailure();
          await beforeSend(original.command.operation_id);
          const entry = await retainTripFxCopy(owner, original, native);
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
          if (!release) throw tripFxCopyFailure();
          online();
          await fence();
          const { entry } = await exact(expected),
            checked = checkedTripFxCopyEntry(entry);
          if (checked.phase !== 'committed') throw tripFxCopyFailure();
          const destination = checked.outcome.receipt.trip_id,
            destinationContext = repo.captureContext(destination, { revision: false });
          repo.retireTripHeaderRead(destination);
          const current = await withFamilyOperationContext({ assertCurrent: check }, () =>
            repo.tripHeader(destination)
          );
          check();
          destinationContext.assertCurrent();
          if (current.id !== destination || current.family_id !== scope.family_id) throw tripFxCopyFailure();
          // Do not join a list request that began before the copy committed.
          repo.invalidate(destination);
          const result = await withFamilyOperationContext({ assertCurrent: check }, () => repo.listTrips(false));
          check();
          destinationContext.assertCurrent();
          const destinationId = ids.register('trip', destination);
          if (result.trips.filter((t) => t.id === destinationId).length !== 1) throw tripFxCopyFailure();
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
    withdraw: (entry: OriginalCommandEntry) => command('withdraw', entry),
  };
}
