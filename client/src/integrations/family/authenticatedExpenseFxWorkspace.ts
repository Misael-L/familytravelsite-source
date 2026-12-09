import { createExpenseBundleUploadPreflightClient } from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import {
  createExpenseFxAuthorHistoryReader,
  createExpenseFxAuthorReader,
  type ExpenseFxAuthorCursor,
  type ExpenseFxAuthorHistoryRow,
} from '@family/backend/lib/costs/expenseFxAuthorCommand';
import {
  createExpenseFxCommandClient,
  createExpenseFxDeleteClient,
  type ExpenseFxApiAccess,
} from '@family/backend/lib/costs/expenseFxClient';
import type { ExpenseFxDeleteContext } from '@family/backend/lib/costs/expenseFxDelete';
import type { ExpenseFxContext } from '@family/backend/lib/costs/expenseFxObservation';
import type { ExpenseFxProposal } from '@family/backend/lib/costs/expenseFxReview';
import { createExpenseFxReviewClient } from '@family/backend/lib/costs/expenseFxReviewClient';
import { createExpenseBundleUploadPreflightRpc } from '@family/backend/supabase/expenseBundleUploadPreflightRpc';
import { createExpenseFxAuthorHistoryRpc, createExpenseFxAuthorRpc } from '@family/backend/supabase/expenseFxAuthorRpc';
import {
  createExpenseFxRpc,
  expenseFxCommandPort,
  expenseFxDeletePort,
  expenseFxReviewPort,
  type ExpenseFxRpc,
} from '@family/backend/supabase/expenseFxRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import type { QueuedMutation } from '../../db/offlineDb';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { captureExpenseWorkspaceOwner } from './authenticatedExpenseWorkspace';
import { expenseFxArchiveSnapshot } from './expenseFxArchive';
import { expenseFxAuthorQualificationEnabled } from './expenseFxAuthorQualification';
import { createExpenseFxAuthorSelection, type ExpenseFxAuthorSelection } from './expenseFxAuthorSelection';
import { ExpenseFxCommandSession, type ExpenseFxCommandEnvironment } from './expenseFxCommandSession';
import { expenseFxFailure, parseRetainedExpenseFx, type RetainedExpenseFx } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { ExpenseFxUploadHandoffSession, recoveredExpenseFxUploadOriginal } from './expenseFxUploadHandoffSession';
import { ExpenseFxUploadRegistrationSession } from './expenseFxUploadRegistrationSession';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { readFileWorkspace } from './fileWorkspaceRpc';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
type Access = ExpenseFxApiAccess<ExpenseFxContext | ExpenseFxDeleteContext | ExpenseFxProposal>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';
/** Authenticated host port; only observed immutable originals may enter the durable FX submit path. */
export async function createAuthenticatedExpenseFxWorkspace(
  repo: FamilyFrontendRepository,
  selector: number | string,
  env: ExpenseFxCommandEnvironment,
  supplied?: Awaited<ReturnType<typeof captureExpenseWorkspaceOwner>>
) {
  if (!expenseFxRecoveryQualificationEnabled()) throw expenseFxFailure();
  if (supplied && selector !== supplied.trip) throw expenseFxFailure();
  const capture = supplied ?? (await captureExpenseWorkspaceOwner(repo, env, selector));
  const { opening, trip, scope, origin } = capture,
    surface = isNativeApp() ? ('native' as const) : ('web' as const);
  const check = () => {
    capture.local();
    if (
      env.disposed() ||
      env.source() !== origin ||
      !expenseFxRecoveryQualificationEnabled() ||
      (isNativeApp() ? 'native' : 'web') !== surface
    )
      throw expenseFxFailure();
  };
  check();
  const rpc = createExpenseFxRpc(opening),
    call: ExpenseFxRpc = (name, args) => withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args));
  const owner = { source: () => origin, scope: (_trip: string) => scope, assertCurrent: check, surface };
  const uploadRead = createExpenseBundleUploadPreflightRpc(opening);
  const uploadAdmission = createExpenseBundleUploadPreflightClient(
    (q) => withFamilyOperationContext({ assertCurrent: check }, () => uploadRead(q)),
    owner
  );
  const uploadEnvironment = {
    source: origin,
    scope,
    check,
    fence: capture.fence,
    preflight: (q: Parameters<typeof uploadAdmission.require>[0]) =>
      withFamilyOperationContext({ assertCurrent: check }, () => uploadAdmission.require(q)),
    fxContext: (q: Parameters<NonNullable<Parameters<typeof openExpenseUploadSelectionStore>[1]['fxContext']>>[0]) =>
      withFamilyOperationContext({ assertCurrent: check }, () => author.context(q)),
  };
  let registration: ExpenseFxUploadRegistrationSession | undefined, handoff: ExpenseFxUploadHandoffSession | undefined;
  const selectionStore = () => openExpenseUploadSelectionStore(repo, uploadEnvironment);
  const author = createExpenseFxCommandClient(expenseFxCommandPort(call), owner),
    deletion = createExpenseFxDeleteClient(expenseFxDeletePort(call), owner);
  const reviewer = createExpenseFxReviewClient(expenseFxReviewPort(call), owner),
    deleteReviewer = createExpenseFxReviewClient(expenseFxReviewPort(call, true), owner, true);
  const observations = new WeakSet<Access>(),
    prepared = new Map<string, { original: RetainedExpenseFx; observed: Access }>();
  const guarded = async <T>(work: () => Promise<T>) => {
    check();
    if (isEffectivelyOffline()) throw expenseFxFailure();
    await capture.fence();
    try {
      return await work();
    } finally {
      await capture.fence();
      check();
    }
  };
  const observe = async <T extends Access>(work: () => Promise<T>) =>
    guarded(async () => {
      const a = await work();
      observations.add(a);
      return a;
    });
  const remember = <T extends RetainedExpenseFx>(p: T, a: Access) => {
    check();
    if (!observations.has(a)) throw expenseFxFailure();
    const old = prepared.get(p.command.operation_id);
    if (old && !same(old.original, p)) throw expenseFxFailure();
    prepared.set(p.command.operation_id, { original: p, observed: a });
    return p;
  };
  const command = (
    raw: RetainedExpenseFx,
    action: Action,
    expected?: QueuedMutation,
    recoverAuthor?: () => Promise<RetainedExpenseFx>
  ) =>
    guarded(async () => {
      const p = parseRetainedExpenseFx(raw),
        observed = prepared.get(p.command.operation_id);
      if (
        p.command.scope.trip_id !== trip ||
        !['submit', 'retry', 'inspect', 'cancel'].includes(action) ||
        (observed && !same(observed.original, p))
      )
        throw expenseFxFailure();
      const engine = new ExpenseFxCommandSession(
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
          recoverAuthor,
          observed: observed?.observed,
          readCurrent: () =>
            withFamilyOperationContext({ assertCurrent: check }, () =>
              call('get_family_expense_snapshot_v3', { p_trip_id: trip })
            ),
        }
      );
      if (action === 'submit') return engine.submit();
      if (action === 'retry') return engine.retry();
      return engine.reconcile(action === 'cancel');
    });
  const authorRpc = createExpenseFxAuthorRpc(opening),
    historyRpc = createExpenseFxAuthorHistoryRpc(opening);
  const authorRead = createExpenseFxAuthorReader(
      (q) => withFamilyOperationContext({ assertCurrent: check }, () => authorRpc(q)),
      owner
    ),
    historyRead = createExpenseFxAuthorHistoryReader(
      (q) => withFamilyOperationContext({ assertCurrent: check }, () => historyRpc(q)),
      owner
    ),
    historyRows = new WeakSet<ExpenseFxAuthorHistoryRow>(),
    authorSelections = new WeakSet<ExpenseFxAuthorSelection>();
  const authorCommand = (selection: ExpenseFxAuthorSelection, cancel: boolean) =>
    guarded(async () => {
      if (!expenseFxAuthorQualificationEnabled() || !authorSelections.has(selection)) throw expenseFxFailure();
      return command(selection.original, cancel ? 'cancel' : 'inspect', undefined, async () => {
        check();
        // Reconfirm exact ownership/hash immediately before adopting an unseen original.
        const proof = await authorRead(
          { trip_id: trip, proposal_id: selection.row.proposal_id },
          selection.row.command_sha256
        );
        const current = createExpenseFxAuthorSelection(selection.row, proof, origin);
        if (!same(current.original, selection.original)) throw expenseFxFailure();
        return current.original;
      });
    });
  const uploadFlights = new Map<string, { action: Action; promise: ReturnType<typeof command> }>();
  const uploadCommand = (id: string, action: Action) => {
    const old = uploadFlights.get(id);
    if (old) return old.action === action ? old.promise : Promise.reject(expenseFxFailure());
    const promise = guarded(async () => {
      if (surface !== 'web') throw expenseFxFailure();
      const selected = await (await selectionStore()).read(id),
        before = await expenseFxArchiveSnapshot(captureWriteSession()),
        native = repo.knownViews()?.ids.register('trip', trip);
      check();
      if (native === undefined) throw expenseFxFailure();
      const original = recoveredExpenseFxUploadOriginal(selected, before, native);
      if (!original) throw expenseFxFailure(); // Recovery never prepares a replacement request.
      return command(
        original,
        action,
        before.rows.find((r) => r.id === id)
      );
    });
    const slot = { action, promise };
    uploadFlights.set(id, slot);
    const done = () => {
      if (uploadFlights.get(id) === slot) uploadFlights.delete(id);
    };
    void promise.then(done, done);
    return promise;
  };
  const review = (del: boolean) => {
    const client = del ? deleteReviewer : reviewer;
    return {
      list: () => guarded(() => client.list(trip)),
      detail: (id: string) => observe(() => client.detail(trip, id)),
      prepare: (a: ExpenseFxApiAccess<ExpenseFxProposal>, args: Parameters<typeof client.prepare>[1]) =>
        remember(client.prepare(a, args), a),
      command,
    };
  };
  return {
    authorHistory: {
      list: (before: ExpenseFxAuthorCursor | null = null) =>
        guarded(async () => {
          if (!expenseFxAuthorQualificationEnabled()) throw expenseFxFailure();
          const page = await historyRead({ trip_id: trip, limit: 50, before });
          page.items.forEach((row) => historyRows.add(row));
          return page;
        }),
      select: (row: ExpenseFxAuthorHistoryRow) =>
        guarded(async () => {
          if (!expenseFxAuthorQualificationEnabled() || !historyRows.has(row)) throw expenseFxFailure();
          const proof = await authorRead({ trip_id: trip, proposal_id: row.proposal_id }, row.command_sha256);
          const selection = createExpenseFxAuthorSelection(row, proof, origin);
          authorSelections.add(selection);
          return selection;
        }),
      inspect: (selection: ExpenseFxAuthorSelection) => authorCommand(selection, false),
      withdraw: (selection: ExpenseFxAuthorSelection) => authorCommand(selection, true),
    },
    retainedUploads: {
      // Explicit actions inspect the retained outcome before any same-session retry.
      submit: (id: string) => uploadCommand(id, 'retry'),
      inspect: (id: string) => uploadCommand(id, 'inspect'),
      cancel: (id: string) => uploadCommand(id, 'cancel'),
      prepare: (id: string) =>
        guarded(() => {
          handoff ??= new ExpenseFxUploadHandoffSession(repo, uploadEnvironment, {
            readFiles: () => withFamilyOperationContext({ assertCurrent: check }, () => readFileWorkspace(trip)),
            observe: (q) => observe(() => author.context(q)),
            prepare: (access, args) => remember(author.prepare(access, args), access),
            beforeRetain: env.beforeRetain,
          });
          return handoff.prepare(id);
        }),
      read: (id: string) =>
        guarded(async () => {
          const selected = await (await selectionStore()).read(id);
          if (selected.row.original.format !== 'family.expense-upload-selection.v2') throw expenseFxFailure();
          return selected;
        }),
      retain: (raw: Parameters<Awaited<ReturnType<typeof selectionStore>>['retain']>[0]) =>
        guarded(async () => {
          if (surface !== 'web' || !Object.prototype.hasOwnProperty.call(raw ?? {}, 'fx_selection'))
            throw expenseFxFailure();
          return (await selectionStore()).retain(raw);
        }),
      register: (id: string) =>
        guarded(() => {
          registration ??= new ExpenseFxUploadRegistrationSession(repo, uploadEnvironment);
          return registration.register(id);
        }),
    },
    observe: (q: Omit<Parameters<typeof author.context>[0], 'trip_id'>) =>
      observe(() => author.context({ ...q, trip_id: trip })),
    prepare: (a: ExpenseFxApiAccess<ExpenseFxContext>, args: Parameters<typeof author.prepare>[1]) =>
      remember(author.prepare(a, args), a),
    command,
    deletion: {
      observe: (expense: string) => observe(() => deletion.context(trip, expense)),
      prepare: (a: ExpenseFxApiAccess<ExpenseFxDeleteContext>, args: Parameters<typeof deletion.prepare>[1]) =>
        remember(deletion.prepare(a, args), a),
      command,
    },
    reviews: review(false),
    deletionReviews: review(true),
  };
}
