import {
  createExpenseCommandClient,
  parseExpenseOriginal,
  type ExpenseClientOwner,
  type ExpenseContextQuery,
  type ExpenseOriginal,
} from '@family/backend/lib/costs/expenseCommandClient';
import { expenseIdentity, type ExpenseContext } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseProposal } from '@family/backend/lib/costs/expenseReview';
import {
  createExpenseReviewClient,
  parseExpenseReviewOriginal,
  type ExpenseReviewOriginal,
} from '@family/backend/lib/costs/expenseReviewClient';
import { expenseReviewPort } from '@family/backend/supabase/expenseReviewRpc';
import { createExpenseRpc, expenseCommandPort, type ExpenseRpc } from '@family/backend/supabase/expenseRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createReceiptRpc } from '@family/backend/supabase/receiptRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpenseBundleWorkspace } from './authenticatedExpenseBundleWorkspace';
import { createAuthenticatedReceiptWorkspace } from './authenticatedReceiptWorkspace';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { ExpenseCommandSession, type ExpenseCommandEnvironment } from './expenseCommandSession';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import { ExpenseReviewSession, type ExpenseReviewEnvironment } from './expenseReviewSession';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';

type Environment = ExpenseCommandEnvironment & {
  receiptCommands?: boolean;
  expenseBundles?: boolean;
  prepareReceiptCurrent?: ExpenseCommandEnvironment['prepareReceiptCurrent'];
  /** The caller must stage the complete Trip publication; a financial-only optimistic refresh is insufficient. */
  prepareCurrent: NonNullable<ExpenseCommandEnvironment['prepareCurrent']>;
  prepareReviewCurrent?: ExpenseReviewEnvironment['prepareCurrent'];
};
type PrepareArgs = Parameters<ReturnType<typeof createExpenseCommandClient>['prepare']>[1];
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';

export async function captureExpenseWorkspaceOwner(
  repo: FamilyFrontendRepository,
  env: Pick<Environment, 'source' | 'disposed'>,
  selector: number | string
) {
  const privateSession = captureWriteSession(),
    actor = repo.captureContext(undefined, { revision: false }),
    origin = env.source(),
    selected = useTripStore.getState().trip?.id;
  const check = () => {
    privateSession.assertCurrent();
    actor.assertCurrent();
    if (
      !expenseCommandQualificationEnabled() ||
      env.disposed() ||
      origin !== env.source() ||
      origin !== getSupabaseUrl() ||
      useTripStore.getState().trip?.id !== selected
    )
      throw expenseCommandFailure();
  };
  check();
  if (isEffectivelyOffline()) throw expenseCommandFailure('Reconnect to open the expense workspace.');
  const perform = <T>(fn: () => T) => withFamilyOperationContext({ assertCurrent: check }, fn);
  const opening = await perform(() => stayAuthIdentity());
  check();
  const session = await repo.session();
  check();
  const trip = await repo.tripUuid(selector);
  check();
  const ids = (await repo.views()).ids;
  check();
  const context = repo.captureContext(trip, { revision: false }),
    native = ids.register('trip', trip),
    scope = {
      version: 1 as const,
      layer: 'published' as const,
      trip_id: trip,
      family_id: session.familyId,
      user_id: session.userId,
      person_id: session.personId,
      session_id: opening.session_id,
    };
  const local = () => {
    check();
    context.assertCurrent();
    if (
      selected !== native ||
      opening.user_id !== scope.user_id ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== 'published'
    )
      throw expenseCommandFailure();
  };
  const fence = async () => {
    local();
    const identity = await withFamilyOperationContext({ assertCurrent: local }, () => stayAuthIdentity());
    local();
    const current = await repo.session();
    local();
    if (
      expenseIdentity(identity) !== expenseIdentity(opening) ||
      current.familyId !== scope.family_id ||
      current.personId !== scope.person_id ||
      current.userId !== scope.user_id
    )
      throw expenseCommandFailure();
  };
  await fence();
  return { opening, origin, trip, scope, local, fence };
}

/**
 * Actual browser-Supabase transport plus the retained expense runtime. Explicit local qualification only.
 * Reviewer dispatch uses its separate durable original, cancellation journal and complete publication callback.
 */
export async function createAuthenticatedExpenseWorkspace(
  repo: FamilyFrontendRepository,
  env: Environment,
  selector: number | string
) {
  const { opening, origin, trip, scope, local, fence } = await captureExpenseWorkspaceOwner(repo, env, selector);
  if (env.expenseBundles && !env.receiptCommands)
    throw expenseCommandFailure('Complete receipt reads are required for compound expenses.');
  const rpc = createExpenseRpc(opening);
  const call: typeof rpc = (name, args) => withFamilyOperationContext({ assertCurrent: local }, () => rpc(name, args));
  const receiptPrepare = env.prepareReceiptCurrent;
  const receiptRpc = createReceiptRpc(opening);
  const readCurrent = () =>
    env.receiptCommands
      ? withFamilyOperationContext({ assertCurrent: local }, () =>
          receiptRpc('get_family_expense_snapshot_v2', { p_trip_id: trip })
        )
      : call('get_family_expense_snapshot_v1', { p_trip_id: trip });
  const commands = expenseCommandPort(call),
    owner = { source: () => origin, scope: () => scope, assertCurrent: local, surface: 'native' as const },
    client = createExpenseCommandClient(commands, owner),
    observations = new WeakSet<ExpenseContext>(),
    prepared = new Map<string, { original: ExpenseOriginal; observed: ExpenseContext }>();
  const guarded = async <T>(fn: () => Promise<T>, online = true) => {
    if (online && isEffectivelyOffline()) throw expenseCommandFailure('Reconnect to read current expenses.');
    await fence();
    try {
      return await fn();
    } finally {
      await fence();
    }
  };
  return {
    async observe(query: Omit<ExpenseContextQuery, 'trip_id'>) {
      return guarded(async () => {
        const observed = await client.context({ ...query, trip_id: trip });
        observations.add(observed);
        return observed;
      });
    },
    prepare(observed: ExpenseContext, args: PrepareArgs) {
      local();
      if (!observations.has(observed)) throw expenseCommandFailure('Reopen the observed expense form.');
      const original = client.prepare(observed, args);
      const previous = prepared.get(original.command.operation_id);
      if (previous && expenseIdentity(previous.original) !== expenseIdentity(original))
        throw expenseCommandFailure('An operation ID cannot replace its prepared original.');
      prepared.set(original.command.operation_id, { original, observed });
      return original;
    },
    async command(original: ExpenseOriginal, action: Action, expected?: QueuedMutation) {
      const p = parseExpenseOriginal(original);
      if (!['submit', 'retry', 'inspect', 'cancel'].includes(action)) throw expenseCommandFailure();
      return guarded(async () => {
        if (p.command.scope.trip_id !== trip) throw expenseCommandFailure();
        const captured = prepared.get(p.command.operation_id);
        if (captured && expenseIdentity(captured.original) !== expenseIdentity(p)) throw expenseCommandFailure();
        const runtime = new ExpenseCommandSession(
          repo,
          {
            ...env,
            disposed: () => {
              local();
              return false;
            },
          },
          p,
          {
            commands,
            auth: stayAuthIdentity,
            readCurrent,
            expected,
            observed: captured?.observed,
          }
        );
        if (action === 'submit') return runtime.submit();
        if (action === 'retry') return runtime.retry();
        return runtime.reconcile(action === 'cancel');
      }, false);
    },
    reviews: createWorkspaceReviews(repo, env, trip, { call, owner, guarded, readCurrent }),
    bundles: env.expenseBundles
      ? createAuthenticatedExpenseBundleWorkspace(
          repo,
          {
            source: env.source,
            disposed: env.disposed,
            beforeRetain: env.beforeRetain,
            expenseFx: env.expenseFx,
            prepareFxCurrent: env.prepareFxCurrent,
            prepareCurrent: receiptPrepare ? (current, _outcome, guard) => receiptPrepare(current, guard) : undefined,
          },
          { opening, origin, trip, scope, local, fence }
        )
      : null,
    receipts: env.receiptCommands
      ? createAuthenticatedReceiptWorkspace(
          repo,
          {
            source: env.source,
            disposed: env.disposed,
            beforeRetain: env.beforeRetain,
            expenseFx: env.expenseFx,
            prepareFxCurrent: env.prepareFxCurrent,
            prepareCurrent: receiptPrepare ? (current, _outcome, guard) => receiptPrepare(current, guard) : undefined,
          },
          { opening, origin, trip, scope, local, fence }
        )
      : null,
  };
}

type Guarded = <T>(fn: () => Promise<T>, online?: boolean) => Promise<T>;
function createWorkspaceReviews(
  repo: FamilyFrontendRepository,
  env: Environment,
  trip: string,
  {
    call,
    owner,
    guarded,
    readCurrent,
  }: { call: ExpenseRpc; owner: ExpenseClientOwner; guarded: Guarded; readCurrent: () => Promise<unknown> }
) {
  const port = expenseReviewPort(call),
    client = createExpenseReviewClient(port, owner),
    observations = new WeakSet<ExpenseProposal>(),
    prepared = new Map<string, ExpenseReviewOriginal>();
  return {
    list: () => guarded(() => client.list(trip)),
    detail: (id: string) =>
      guarded(async () => {
        const detail = await client.detail(trip, id);
        observations.add(detail);
        return detail;
      }),
    prepare(detail: ExpenseProposal, args: Parameters<typeof client.prepare>[1]) {
      owner.assertCurrent();
      if (!observations.has(detail)) throw expenseCommandFailure('Reopen the observed expense proposal.');
      const original = client.prepare(detail, args),
        previous = prepared.get(original.command.operation_id);
      if (previous && expenseIdentity(previous) !== expenseIdentity(original))
        throw expenseCommandFailure('An operation ID cannot replace its prepared review.');
      prepared.set(original.command.operation_id, original);
      return original;
    },
    command(original: ExpenseReviewOriginal, action: Action, expected?: QueuedMutation) {
      const p = parseExpenseReviewOriginal(original);
      if (!['submit', 'retry', 'inspect', 'cancel'].includes(action)) return Promise.reject(expenseCommandFailure());
      return guarded(async () => {
        if (p.command.scope.trip_id !== trip || !env.prepareReviewCurrent)
          throw expenseCommandFailure('Complete Trip review publication is required.');
        const captured = prepared.get(p.command.operation_id);
        if (captured && expenseIdentity(captured) !== expenseIdentity(p)) throw expenseCommandFailure();
        const runtime = new ExpenseReviewSession(
          repo,
          {
            source: env.source,
            disposed: () => {
              owner.assertCurrent();
              return false;
            },
            beforeRetain: env.beforeRetain,
            expenseFx: env.expenseFx,
            prepareFxCurrent: env.prepareFxCurrent,
            prepareCurrent: env.prepareReviewCurrent,
            prepareReceiptCurrent: env.prepareReceiptCurrent,
          },
          p,
          {
            reviews: port,
            readCurrent,
            auth: stayAuthIdentity,
            expected,
            observed: captured?.proposal,
          }
        );
        if (action === 'submit') return runtime.submit();
        if (action === 'retry') return runtime.retry();
        return runtime.reconcile(action === 'cancel');
      }, false);
    },
    // Unjournaled historical inspection is read-only and cannot dispatch/cancel.
    outcome: (original: ExpenseReviewOriginal) => guarded(() => client.outcome(original, false)),
  };
}
