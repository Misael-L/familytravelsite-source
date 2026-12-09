import { expenseId, expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpensePlanningDesired, type ExpensePlanningDesired } from '@family/backend/lib/costs/expensePlanning';
import {
  createExpensePlanningCommandClient,
  parseExpensePlanningWriteContext,
  prepareExpensePlanningOriginal,
} from '@family/backend/lib/costs/expensePlanningCommand';
import {
  createExpensePlanningContextReader,
  parseExpensePlanningContext,
  parseExpensePlanningDraft,
  type ExpensePlanningContext,
} from '@family/backend/lib/costs/expensePlanningContext';
import {
  createExpensePlanningRpc,
  expensePlanningPort,
  type ExpensePlanningRpc,
} from '@family/backend/supabase/expensePlanningRpc';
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
import {
  checkedExpensePlanningEntry,
  markExpensePlanningAttempted,
  markExpensePlanningCancellationPending,
  preserveExpensePlanningOutcome,
  readExpensePlanningJournal,
  retainExpensePlanning,
  withdrawPreparedExpensePlanning,
} from './expensePlanningJournal';
import { expensePlanningFailure } from './expensePlanningOriginal';
import { expensePlanningQualificationEnabled } from './expensePlanningQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { dependencyIdentity } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';

type Environment = {
  source(): string;
  disposed(): boolean;
  /** Client admission only. Current SQL session, permission and rollout checks remain authoritative. */
  canDispatch(): boolean;
};
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);

/** Explicit local qualification only. No optimistic financial/planning cache, automatic send or replacement operation. */
export async function createAuthenticatedExpensePlanningWorkspace(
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
      !expensePlanningQualificationEnabled() ||
      nativeSurface ||
      env.disposed() ||
      env.source() !== origin ||
      getSupabaseUrl() !== origin ||
      isNativeApp() !== nativeSurface
    )
      throw expensePlanningFailure();
  };
  const online = () => {
    if (isEffectivelyOffline()) throw expensePlanningFailure();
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
      throw expensePlanningFailure();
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
      throw expensePlanningFailure();
  };
  const dispatch = () => {
    check();
    online();
    if (nativeSurface || !env.canDispatch()) throw expensePlanningFailure();
  };
  const header = async () => {
    check();
    online();
    repo.retireTripHeaderRead(trip);
    const current = await withFamilyOperationContext({ assertCurrent: check }, () => repo.tripHeader(trip));
    check();
    if (current.id !== trip || current.family_id !== scope.family_id) throw expensePlanningFailure();
  };
  await fence();
  const rpc = createExpensePlanningRpc(opening),
    call: ExpensePlanningRpc = (name, args) =>
      withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args)),
    port = expensePlanningPort(call);
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readExpensePlanningJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected)) throw expensePlanningFailure();
    const p = checkedExpensePlanningEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw expensePlanningFailure();
    return { before, entry };
  };
  const pending = async (operation: string) => {
    check();
    const before = await readExpensePlanningJournal(owner),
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
      throw expensePlanningFailure();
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
      if (flight.key !== key) return Promise.reject(expensePlanningFailure());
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
  const command = async (kind: Action, raw: OriginalCommandEntry) => {
    const expected = structuredClone(raw);
    checkedExpensePlanningEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw expensePlanningFailure();
        let { entry } = await exact(expected);
        const checked = checkedExpensePlanningEntry(entry);
        if (kind === 'withdraw') {
          if (checked.phase !== 'prepared') throw expensePlanningFailure();
          return await withdrawPreparedExpensePlanning(owner, entry);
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
          throw expensePlanningFailure();
        if (kind === 'submit' || kind === 'retry') {
          await beforeSend(entry.id);
          if (kind === 'submit') entry = await markExpensePlanningAttempted(owner, entry, scope);
        } else if (kind === 'cancel') {
          dispatch();
          await header();
          await exact(entry);
          if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
            entry = await markExpensePlanningCancellationPending(owner, entry);
        }
        const clientOwner = {
          source: () => origin,
          scope: () => scope,
          surface: nativeSurface ? ('native' as const) : ('web' as const),
          assertCurrent: check,
        };
        const client = createExpensePlanningCommandClient(
          {
            context: port.context,
            save: async (p) => {
              await beforeSend(entry.id);
              await exact(entry);
              dispatch();
              return port.save(p);
            },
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
          const ack = await client.save(checked.original);
          outcome = {
            format: 'family.expense-planning-outcome.v1',
            operation_id: entry.id,
            expense_id: checked.original.command.expense_id,
            current_scope: scope,
            status: 'committed',
            acknowledgement: ack,
          };
        } else outcome = await client.outcome(checked.original, kind === 'cancel');
        await fence();
        const done = await preserveExpensePlanningOutcome(owner, entry, outcome, scope);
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
      const snapshot = await readExpensePlanningJournal(owner);
      check();
      return snapshot.entries.filter((e) => {
        const p = checkedExpensePlanningEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw expensePlanningFailure();
        return true;
      });
    },
    async readCurrent(expense: string) {
      const expense_id = expenseId(expense);
      check();
      online();
      const release = await acquireQueueLock(owner, 'shared', true);
      try {
        if (!release) throw expensePlanningFailure();
        await fence();
        await header();
        const reader = createExpensePlanningContextReader(port.readContext, {
          source: () => origin,
          scope: () => scope,
          surface: 'web',
          assertCurrent: check,
        });
        const current = await reader({
          trip_id: trip,
          expense_id,
          desired: { format: 'family.expense-planning-desired.v1', person_count: null, day_count: null },
        });
        await fence();
        return current;
      } finally {
        release?.();
      }
    },
    async prepare(args: {
      operation_id: string;
      expense_id: string;
      desired: ExpensePlanningDesired;
      expected_context?: ExpensePlanningContext;
    }) {
      const owned = structuredClone(args);
      expenseId(owned.operation_id);
      expenseId(owned.expense_id);
      parseExpensePlanningDesired(owned.desired);
      if (
        owned.operation_id === owned.expense_id ||
        !['desired,expense_id,operation_id', 'desired,expected_context,expense_id,operation_id'].includes(
          Object.keys(owned).sort().join(',')
        )
      )
        throw expensePlanningFailure();
      const expected =
        owned.expected_context === undefined ? undefined : parseExpensePlanningContext(owned.expected_context);
      if (
        expected &&
        (expected.money.expense_id !== owned.expense_id ||
          expenseIdentity(expected.money.scope) !== expenseIdentity(scope))
      )
        throw expensePlanningFailure();
      check();
      dispatch();
      return run('prepare:' + dependencyIdentity(owned, true), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw expensePlanningFailure();
          await beforeSend(owned.operation_id);
          const admitted = parseExpensePlanningWriteContext(
            await port.context({ trip_id: trip, expense_id: owned.expense_id, desired: owned.desired })
          );
          await fence();
          if (
            expected &&
            expenseIdentity({ ...expected, desired: owned.desired }) !== expenseIdentity(admitted.context)
          )
            throw expensePlanningFailure();
          if (
            admitted.context.money.expense_id !== owned.expense_id ||
            expenseIdentity(admitted.context.desired) !== expenseIdentity(owned.desired)
          )
            throw expensePlanningFailure();
          const draft = parseExpensePlanningDraft({
            format: 'family.expense-planning-draft.v1',
            source_url: origin,
            operation_id: owned.operation_id,
            publication: 'direct',
            context: admitted.context,
          });
          const original = prepareExpensePlanningOriginal(draft, admitted);
          if (expenseIdentity(original.command.scope) !== expenseIdentity(scope)) throw expensePlanningFailure();
          await beforeSend(original.command.operation_id);
          const entry = await retainExpensePlanning(owner, original, native);
          await fence();
          return entry;
        } finally {
          release?.();
        }
      });
    },
    /** A historical acknowledgement never substitutes for current counts or money.
     * Publish only a fresh, scoped planning read; its state may legitimately be newer. */
    async confirm(raw: OriginalCommandEntry, publish: (current: ExpensePlanningContext) => void) {
      const expected = structuredClone(raw);
      return run('confirm:' + dependencyIdentity(expected, true), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw expensePlanningFailure();
          online();
          await fence();
          await header();
          const { entry } = await exact(expected),
            checked = checkedExpensePlanningEntry(entry);
          if (checked.phase !== 'committed') throw expensePlanningFailure();
          const reader = createExpensePlanningContextReader(port.readContext, {
            source: () => origin,
            scope: () => scope,
            surface: 'web',
            assertCurrent: check,
          });
          const current = await reader({
            trip_id: trip,
            expense_id: checked.original.command.expense_id,
            desired: { format: 'family.expense-planning-desired.v1', person_count: null, day_count: null },
          });
          await exact(entry);
          await fence();
          publish(current);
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
