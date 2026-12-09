import type {
  ExpenseBundleContext,
  ExpenseBundleOriginal,
  ExpenseBundleProposal,
} from '@family/backend/lib/costs/expenseBundle';
import {
  createExpenseBundleCommandClient,
  createExpenseBundleReviewClient,
  type ExpenseBundleContextQuery,
  type ExpenseBundleReviewOriginal,
} from '@family/backend/lib/costs/expenseBundleClient';
import {
  createExpenseBundleUploadPreflightClient,
  type ExpenseBundleUploadQuery,
} from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  createExpenseBundleRpc,
  expenseBundleCommandPort,
  expenseBundleReviewPort,
  type ExpenseBundleRpc,
} from '@family/backend/supabase/expenseBundleRpc';
import { createExpenseBundleUploadPreflightRpc } from '@family/backend/supabase/expenseBundleUploadPreflightRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { createReceiptRpc } from '@family/backend/supabase/receiptRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import type { captureExpenseWorkspaceOwner } from './authenticatedExpenseWorkspace';
import { expenseBundleArchiveSnapshot } from './expenseBundleArchive';
import { ExpenseBundleCommandSession, type ExpenseBundleCommandEnvironment } from './expenseBundleCommandSession';
import { expenseBundleFailure, parseRetainedExpenseBundle } from './expenseBundleOriginal';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { ExpenseUploadHandoffSession, recoveredExpenseUploadOriginal } from './expenseUploadHandoffSession';
import { ExpenseUploadRegistrationSession } from './expenseUploadRegistrationSession';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { readFileWorkspace } from './fileWorkspaceRpc';
import type { FamilyFrontendRepository } from './repository';

type Capture = Awaited<ReturnType<typeof captureExpenseWorkspaceOwner>>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';
/** Shares the selected workspace owner; compound originals never enter a receipt-only or legacy money writer. */
export function createAuthenticatedExpenseBundleWorkspace(
  repo: FamilyFrontendRepository,
  env: ExpenseBundleCommandEnvironment,
  capture: Capture
) {
  const { opening, trip, scope, origin } = capture;
  const check = () => {
    capture.local();
    if (!expenseBundleRecoveryQualificationEnabled()) throw expenseBundleFailure();
  };
  check();
  const readRpc = createReceiptRpc(opening);
  const rpc = createExpenseBundleRpc(opening),
    call: ExpenseBundleRpc = (name, args) =>
      withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args));
  const owner = {
    source: () => origin,
    scope: (_trip: string) => scope,
    assertCurrent: check,
    surface: 'native' as const,
  };
  const author = createExpenseBundleCommandClient(expenseBundleCommandPort(call), owner),
    reviewer = createExpenseBundleReviewClient(expenseBundleReviewPort(call), owner);
  const uploadRead = createExpenseBundleUploadPreflightRpc(opening),
    uploads = createExpenseBundleUploadPreflightClient(
      (query) => withFamilyOperationContext({ assertCurrent: check }, () => uploadRead(query)),
      owner
    );
  const selectionEnvironment: Parameters<typeof openExpenseUploadSelectionStore>[1] = {
    source: origin,
    scope,
    check,
    fence: capture.fence,
    preflight: (query) => withFamilyOperationContext({ assertCurrent: check }, () => uploads.require(query)),
  };
  const observations = new WeakSet<ExpenseBundleContext | ExpenseBundleProposal>(),
    prepared = new Map<
      string,
      {
        original: ExpenseBundleOriginal | ExpenseBundleReviewOriginal;
        observed: ExpenseBundleContext | ExpenseBundleProposal;
      }
    >();
  const guarded = async <T>(work: () => Promise<T>) => {
    check();
    if (isEffectivelyOffline()) throw expenseBundleFailure();
    await capture.fence();
    try {
      return await work();
    } finally {
      await capture.fence();
      check();
    }
  };
  const captureOriginal = <T extends ExpenseBundleOriginal | ExpenseBundleReviewOriginal>(
    original: T,
    observed: ExpenseBundleContext | ExpenseBundleProposal
  ) => {
    check();
    if (!observations.has(observed)) throw expenseBundleFailure();
    const old = prepared.get(original.command.operation_id);
    if (old && expenseIdentity(old.original) !== expenseIdentity(original)) throw expenseBundleFailure();
    prepared.set(original.command.operation_id, { original, observed });
    return original;
  };
  const command = (
    raw: ExpenseBundleOriginal | ExpenseBundleReviewOriginal,
    action: Action,
    expected?: QueuedMutation
  ) =>
    guarded(async () => {
      const p = parseRetainedExpenseBundle(raw),
        captured = prepared.get(p.command.operation_id);
      if (
        p.command.scope.trip_id !== trip ||
        !['submit', 'retry', 'inspect', 'cancel'].includes(action) ||
        (captured && expenseIdentity(captured.original) !== expenseIdentity(p))
      )
        throw expenseBundleFailure();
      const engine = new ExpenseBundleCommandSession(
        repo,
        {
          ...env,
          disposed: () => {
            check();
            return false;
          },
        },
        p,
        {
          call,
          expected,
          observed: captured?.observed,
          readCurrent: () =>
            withFamilyOperationContext({ assertCurrent: check }, () =>
              readRpc('get_family_expense_snapshot_v2', { p_trip_id: trip })
            ),
        }
      );
      if (action === 'submit') return engine.submit();
      if (action === 'retry') return engine.retry();
      return engine.reconcile(action === 'cancel');
    });
  return {
    retainedUploads: retainedUploadWorkspace(
      repo,
      selectionEnvironment,
      guarded,
      {
        readFiles: () => withFamilyOperationContext({ assertCurrent: check }, () => readFileWorkspace(trip)),
        observe: (query) => author.context(query),
        prepare: (context, args) => author.prepare(context, args),
      },
      command
    ),
    preflight: (query: Omit<ExpenseBundleUploadQuery, 'trip_id'>) =>
      guarded(() => uploads.require({ ...query, trip_id: trip })),
    observe: (q: Omit<ExpenseBundleContextQuery, 'trip_id'>) =>
      guarded(async () => {
        const c = await author.context({ ...q, trip_id: trip });
        observations.add(c);
        return c;
      }),
    prepare: (c: ExpenseBundleContext, args: Parameters<typeof author.prepare>[1]) =>
      captureOriginal(author.prepare(c, args), c),
    command,
    reviews: {
      detail: (id: string) =>
        guarded(async () => {
          const d = await reviewer.detail(trip, id);
          observations.add(d);
          return d;
        }),
      prepare: (d: ExpenseBundleProposal, args: Parameters<typeof reviewer.prepare>[1]) =>
        captureOriginal(reviewer.prepare(d, args), d),
      command,
    },
  };
}

function retainedUploadWorkspace(
  repo: FamilyFrontendRepository,
  env: Parameters<typeof openExpenseUploadSelectionStore>[1],
  guarded: <T>(work: () => Promise<T>) => Promise<T>,
  handoffDependencies: ConstructorParameters<typeof ExpenseUploadHandoffSession>[2],
  command: (
    original: ExpenseBundleOriginal,
    action: Action,
    expected?: QueuedMutation
  ) => Promise<import('./expenseBundleCommandSession').ExpenseBundleCommandResult>
) {
  const selectionStore = () => openExpenseUploadSelectionStore(repo, env),
    registration = new ExpenseUploadRegistrationSession(repo, env),
    handoff = new ExpenseUploadHandoffSession(repo, env, handoffDependencies);
  const flights = new Map<string, { action: Action; promise: ReturnType<typeof command> }>();
  const run = (id: string, action: Action) => {
    const old = flights.get(id);
    if (old) return old.action === action ? old.promise : Promise.reject(expenseBundleFailure());
    const promise = guarded(async () => {
      const selected = await (await selectionStore()).read(id),
        owner = captureWriteSession();
      const before = await expenseBundleArchiveSnapshot(owner),
        native = repo.knownViews()?.ids.register('trip', env.scope.trip_id);
      if (native === undefined) throw expenseBundleFailure();
      const original = recoveredExpenseUploadOriginal(selected, before, native);
      if (!original) throw expenseBundleFailure(); // Never prepare an unbound form during recovery.
      return command(
        original,
        action,
        before.rows.find((row) => row.id === id)
      );
    });
    const slot = { action, promise };
    flights.set(id, slot);
    const done = () => {
      if (flights.get(id) === slot) flights.delete(id);
    };
    void promise.then(done, done);
    return promise;
  };
  return {
    list: () => guarded(async () => (await selectionStore()).list()),
    retain: (input: Parameters<Awaited<ReturnType<typeof selectionStore>>['retain']>[0]) =>
      guarded(async () => (await selectionStore()).retain(input)),
    register: (id: string) => guarded(() => registration.register(id)),
    prepare: (id: string) => guarded(() => handoff.prepare(id)),
    // This explicit action checks the retained outcome before dispatching the same-session request.
    submit: (id: string) => run(id, 'retry'),
    inspect: (id: string) => run(id, 'inspect'),
    cancel: (id: string) => run(id, 'cancel'),
  };
}
