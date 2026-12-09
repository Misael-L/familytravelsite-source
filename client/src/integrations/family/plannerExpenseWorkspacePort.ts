import type { ExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { ExpensePlanningDeleteContext } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import type { ExpenseReviewOriginal } from '@family/backend/lib/costs/expenseReviewClient';
import { useTripStore } from '../../store/tripStore';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { createAuthenticatedExpensePlanningDeleteWorkspace } from './authenticatedExpensePlanningDeleteWorkspace';
import { createAuthenticatedExpenseWorkspace } from './authenticatedExpenseWorkspace';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import type { ExpenseEditBaseline } from './existingExpenseForm';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import type { PlannerBoundaryOwner } from './plannerBoundaryOwner';
import type { PlannerCohortReads } from './plannerCohortReads';
import { holdPlannerRealtime } from './plannerRealtimeHold';
import { createPlannerPlanningRemovalFacade } from './plannerPlanningRemovalFacade';
import type { FamilyFrontendRepository } from './repository';
import { createSelectedFxExpenseDeleteSession } from './selectedFxExpenseDeleteSession';
import { createSelectedFxExpenseEditSession } from './selectedFxExpenseEditSession';
import { createSelectedFxExpenseFormSession } from './selectedFxExpenseFormSession';
import { createSelectedNewExpenseFormSession } from './selectedNewExpenseFormSession';
import { createSelectedPlanningExpenseDeleteSession } from './selectedPlanningExpenseDeleteSession';

type Workspace = Awaited<ReturnType<typeof createAuthenticatedExpenseWorkspace>>;
type Lifetime = {
  qualified: boolean;
  receiptCommands?: boolean;
  expenseBundles?: boolean;
  expenseFx?: boolean;
  source: () => string;
  disposed: () => boolean;
  boundary: () => PlannerBoundaryOwner;
  reads: () => PlannerCohortReads;
};
type Registration = {
  current: () => boolean;
  add: (close: () => void) => void;
  remove: (close: () => void) => void;
};
export type PlannerExpenseWorkspacePort = ReturnType<typeof createPlannerExpenseWorkspacePort>;
export type PlannerExpenseWorkspace = Awaited<ReturnType<PlannerExpenseWorkspacePort['open']>>;

/** Typed exact caller surface only. The legacy numeric editor cannot fall back through this port. */
export function createPlannerExpenseWorkspacePort(repo: FamilyFrontendRepository, env: Lifetime) {
  let epoch = 0;
  const sessions = new Set<() => void>();
  return {
    reset() {
      epoch++;
      for (const close of sessions) close();
      sessions.clear();
    },
    open(tripId: number | string) {
      const generation = epoch;
      return openWorkspace(repo, env, tripId, {
        current: () => generation === epoch,
        add: (close) => sessions.add(close),
        remove: (close) => sessions.delete(close),
      });
    },
  };
}

function captureWorkspace(
  repo: FamilyFrontendRepository,
  env: Lifetime,
  tripId: number | string,
  registration: Registration
) {
  const owner = captureWriteSession(),
    context = repo.captureContext(undefined, { revision: false }),
    origin = env.source(),
    selected = useTripStore.getState().trip?.id,
    boundary = env.boundary();
  let closed = false;
  const close = () => {
    closed = true;
    registration.remove(close);
  };
  const check = () => {
    owner.assertCurrent();
    context.assertCurrent();
    if (
      closed ||
      !registration.current() ||
      !env.qualified ||
      !expenseCommandQualificationEnabled() ||
      env.disposed() ||
      env.source() !== origin ||
      env.boundary() !== boundary ||
      selected === undefined ||
      useTripStore.getState().trip?.id !== selected
    )
      throw expenseCommandFailure('This expense workspace ended. Retained originals remain available in recovery.');
  };
  const ready = () => {
    check();
    const published = boundary.get(),
      ids = repo.knownViews()?.ids;
    if (
      !published ||
      published.layer !== 'published' ||
      boundary.getProblem() ||
      !ids ||
      published.trip !== ids.uuid('trip', tripId) ||
      selected !== ids.register('trip', published.trip)
    )
      throw expenseCommandFailure('Reopen the complete published Trip before changing expenses.');
    return published;
  };
  const opening = ready();
  registration.add(close);
  return { check, ready, close, opening };
}
async function openWorkspace(
  repo: FamilyFrontendRepository,
  env: Lifetime,
  tripId: number | string,
  registration: Registration
) {
  const { check, ready, close, opening } = captureWorkspace(repo, env, tripId, registration);
  let active: ReturnType<PlannerCohortReads['beginExpenseCommand']> | undefined;
  try {
    const workspace = await createAuthenticatedExpenseWorkspace(
      repo,
      {
        source: env.source,
        receiptCommands: env.receiptCommands,
        expenseBundles: env.expenseBundles,
        expenseFx: env.expenseFx,
        prepareFxCurrent: (current, guard) => {
          check();
          if (!active) throw expenseCommandFailure();
          return active.prepareCurrent(current, guard);
        },
        prepareReceiptCurrent: (current, guard) => {
          check();
          if (!active) throw expenseCommandFailure();
          return active.prepareCurrent(current, guard);
        },
        disposed: () => checkedLive(check),
        beforeRetain: () => retainForActive(check, active),
        prepareCurrent: (current, _outcome, guard) => {
          check();
          if (!active) throw expenseCommandFailure();
          return active.prepareCurrent(current, guard);
        },
        prepareReviewCurrent: (current, _outcome, guard) => {
          check();
          if (!active) throw expenseCommandFailure();
          return active.prepareCurrent(current, guard);
        },
      },
      tripId
    );
    const fxWorkspace = env.expenseFx
      ? await createAuthenticatedExpenseFxWorkspace(repo, tripId, {
          source: env.source,
          disposed: () => checkedLive(check),
          beforeRetain: () => retainForActive(check, active),
          prepareCurrent: (current, _outcome, guard) => {
            check();
            if (!active) throw expenseCommandFailure();
            return active.prepareCurrent(current, guard);
          },
        })
      : null;
    const removalWorkspace =
      env.expenseFx && costsPlanningRemovalQualified()
        ? await createAuthenticatedExpensePlanningDeleteWorkspace(
            repo,
            {
              source: env.source,
              disposed: () => checkedLive(check),
              canDispatch: () => {
                check();
                return !!active;
              },
              beforeRetain: () => retainForActive(check, active),
              prepareCurrent: (current, _outcome, guard) => {
                check();
                if (!active) throw expenseCommandFailure();
                return active.prepareCurrent(current, guard);
              },
            },
            tripId
          )
        : null;
    if (ready() !== opening) throw expenseCommandFailure();
    const observed = new WeakSet<ExpenseOriginal>(),
      reviewed = new WeakSet<ExpenseReviewOriginal>();
    const receiptOriginals = new WeakSet<object>(),
      receipts = workspace.receipts;
    const read = async <T>(work: () => Promise<T>) => {
      const before = ready();
      const value = await work();
      if (ready() !== before) throw expenseCommandFailure();
      return value;
    };
    const submit = async <T extends { status: string }>(work: () => Promise<T>) => {
      ready();
      if (active) throw expenseCommandFailure('Wait for the original expense action to finish.');
      const attempt = env.reads().beginExpenseCommand(tripId);
      // Receipt registration emits a live Trip change before its financial
      // original is retained. Defer that echo through checked publication or
      // recovery handoff, just as other planner saves do.
      const releaseLive = holdPlannerRealtime(opening.trip);
      active = attempt;
      try {
        const result = await work();
        check();
        if (result.status === 'unknown' || result.status === 'none') attempt.hold();
        return result;
      } catch (error) {
        attempt.hold();
        throw error;
      } finally {
        active = undefined;
        releaseLive();
      }
    };
    type FxWorkspace = Awaited<ReturnType<typeof createAuthenticatedExpenseFxWorkspace>>;
    const fxCommand = (p: Parameters<FxWorkspace['command']>[0], action: Parameters<FxWorkspace['command']>[1]) => {
      if (!fxWorkspace) return Promise.reject(expenseCommandFailure());
      return submit(() => fxWorkspace.command(p, action));
    };
    const fxReview = (review: FxWorkspace['reviews']) => ({
      list: () => read(() => review.list()),
      detail: (id: string) => read(() => review.detail(id)),
      prepare: (
        a: Parameters<typeof review.prepare>[0],
        args: Omit<Parameters<typeof review.prepare>[1], 'operation_id'>
      ) => {
        ready();
        return review.prepare(a, { ...args, operation_id: crypto.randomUUID() });
      },
      command: fxCommand,
    });
    const planningRemoval = removalWorkspace
      ? createPlannerPlanningRemovalFacade(removalWorkspace, { read, submit, check })
      : null;
    return {
      planningRemoval: planningRemoval
        ? {
            ...planningRemoval,
            deleteForm: (baseline: ExpenseEditBaseline, context: ExpensePlanningDeleteContext) => {
              const head = useTripStore.getState().familyCosts;
              const current = () => {
                ready();
                if (
                  !head ||
                  useTripStore.getState().familyCosts !== head ||
                  expenseIdentity(head.snapshot.expenses) !== expenseIdentity(baseline.snapshot)
                )
                  throw expenseCommandFailure();
              };
              return createSelectedPlanningExpenseDeleteSession(
                planningRemoval,
                { ready: current, check, trip: opening.trip },
                baseline,
                context
              );
            },
          }
        : null,
      fx: fxWorkspace
        ? {
            authorHistory: {
              list: (...args: Parameters<typeof fxWorkspace.authorHistory.list>) =>
                read(() => fxWorkspace.authorHistory.list(...args)),
              select: (...args: Parameters<typeof fxWorkspace.authorHistory.select>) =>
                read(() => fxWorkspace.authorHistory.select(...args)),
              inspect: (...args: Parameters<typeof fxWorkspace.authorHistory.inspect>) =>
                submit(() => fxWorkspace.authorHistory.inspect(...args)),
              withdraw: (...args: Parameters<typeof fxWorkspace.authorHistory.withdraw>) =>
                submit(() => fxWorkspace.authorHistory.withdraw(...args)),
            },
            newForm: () =>
              createSelectedFxExpenseFormSession(fxWorkspace, {
                ready,
                check,
                submit,
                trip: opening.trip,
                beforeRetain: () => retainForActive(check, active),
              }),
            editForm: (baseline: ExpenseEditBaseline) =>
              createSelectedFxExpenseEditSession(fxWorkspace, { ready, check, submit, trip: opening.trip }, baseline),
            observe: (q: Parameters<typeof fxWorkspace.observe>[0]) => read(() => fxWorkspace.observe(q)),
            prepare: (
              a: Parameters<typeof fxWorkspace.prepare>[0],
              args: Omit<Parameters<typeof fxWorkspace.prepare>[1], 'operation_id'>
            ) => {
              ready();
              return fxWorkspace.prepare(a, { ...args, operation_id: crypto.randomUUID() });
            },
            command: fxCommand,
            deleteForm: (baseline: ExpenseEditBaseline) => {
              const head = useTripStore.getState().familyCosts;
              const deleteReady = () => {
                ready();
                if (
                  !head ||
                  useTripStore.getState().familyCosts !== head ||
                  expenseIdentity(head.snapshot.expenses) !== expenseIdentity(baseline.snapshot)
                )
                  throw expenseCommandFailure();
              };
              return createSelectedFxExpenseDeleteSession(
                fxWorkspace,
                { ready: deleteReady, check, submit, trip: opening.trip },
                baseline
              );
            },
            deletion: {
              observe: (id: string) => read(() => fxWorkspace.deletion.observe(id)),
              prepare: (
                a: Parameters<typeof fxWorkspace.deletion.prepare>[0],
                args: Omit<Parameters<typeof fxWorkspace.deletion.prepare>[1], 'operation_id'>
              ) => {
                ready();
                return fxWorkspace.deletion.prepare(a, { ...args, operation_id: crypto.randomUUID() });
              },
              command: fxCommand,
            },
            reviews: fxReview(fxWorkspace.reviews),
            deletionReviews: fxReview(fxWorkspace.deletionReviews),
          }
        : null,
      close,
      current: () => stillCurrent(check),
      observe: (query: Parameters<Workspace['observe']>[0]) => read(() => workspace.observe(query)),
      prepare(
        context: Parameters<Workspace['prepare']>[0],
        args: Omit<Parameters<Workspace['prepare']>[1], 'operation_id'>
      ) {
        ready();
        const original = workspace.prepare(context, { ...args, operation_id: crypto.randomUUID() });
        observed.add(original);
        return original;
      },
      submit(original: ExpenseOriginal) {
        if (!observed.has(original))
          return Promise.reject(expenseCommandFailure('Use the observed original expense form.'));
        return submit(() => workspace.command(original, 'submit'));
      },
      bundles: bundleFacade(workspace.bundles, {
        ready,
        read,
        submit,
        originals: new WeakSet<object>(),
        check,
        trip: opening.trip,
        plain: workspace,
        beforeRetain: () => retainForActive(check, active),
      }),
      receipts: receiptFacade(receipts, { ready, read, submit, receiptOriginals }),
      reviews: {
        list: () => read(() => workspace.reviews.list()),
        detail: (id: string) => read(() => workspace.reviews.detail(id)),
        prepare(
          detail: Parameters<Workspace['reviews']['prepare']>[0],
          args: Omit<Parameters<Workspace['reviews']['prepare']>[1], 'operation_id'>
        ) {
          ready();
          const original = workspace.reviews.prepare(detail, { ...args, operation_id: crypto.randomUUID() });
          reviewed.add(original);
          return original;
        },
        submit(original: ExpenseReviewOriginal) {
          if (!reviewed.has(original))
            return Promise.reject(expenseCommandFailure('Use the observed original review form.'));
          return submit(() => workspace.reviews.command(original, 'submit'));
        },
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

function receiptFacade(
  receipts: Workspace['receipts'],
  controls: {
    ready: () => unknown;
    read: <T>(work: () => Promise<T>) => Promise<T>;
    submit: <T extends { status: string }>(work: () => Promise<T>) => Promise<T>;
    receiptOriginals: WeakSet<object>;
  }
) {
  const { ready, read, submit, receiptOriginals } = controls;
  return receipts
    ? {
        observe: (query: Parameters<NonNullable<Workspace['receipts']>['observe']>[0]) =>
          read(() => receipts.observe(query)),
        prepare(
          context: Parameters<NonNullable<Workspace['receipts']>['prepare']>[0],
          args: Omit<Parameters<NonNullable<Workspace['receipts']>['prepare']>[1], 'operation_id'>
        ) {
          ready();
          const p = receipts.prepare(context, { ...args, operation_id: crypto.randomUUID() });
          receiptOriginals.add(p);
          return p;
        },
        submit(original: Parameters<NonNullable<Workspace['receipts']>['command']>[0]) {
          if (!receiptOriginals.has(original)) return Promise.reject(expenseCommandFailure());
          return submit(() => receipts.command(original, 'submit'));
        },
        reviews: {
          list: () => read(() => receipts.reviews.list()),
          detail: (id: string) => read(() => receipts.reviews.detail(id)),
          prepare(
            detail: Parameters<NonNullable<Workspace['receipts']>['reviews']['prepare']>[0],
            args: Omit<Parameters<NonNullable<Workspace['receipts']>['reviews']['prepare']>[1], 'operation_id'>
          ) {
            ready();
            const p = receipts.reviews.prepare(detail, { ...args, operation_id: crypto.randomUUID() });
            receiptOriginals.add(p);
            return p;
          },
          submit(original: Parameters<NonNullable<Workspace['receipts']>['reviews']['command']>[0]) {
            if (!receiptOriginals.has(original)) return Promise.reject(expenseCommandFailure());
            return submit(() => receipts.reviews.command(original, 'submit'));
          },
        },
      }
    : null;
}

function bundleFacade(
  bundle: Workspace['bundles'],
  controls: {
    ready: () => unknown;
    read: <T>(work: () => Promise<T>) => Promise<T>;
    submit: <T extends { status: string }>(work: () => Promise<T>) => Promise<T>;
    originals: WeakSet<object>;
    check: () => void;
    trip: string;
    plain: Pick<Workspace, 'observe' | 'prepare' | 'command'>;
    beforeRetain: () => Promise<void>;
  }
) {
  if (!bundle) return null;
  const { ready, read, submit, originals } = controls;
  return {
    newForm: () => createSelectedNewExpenseFormSession(bundle, controls),
    preflight: (query: Parameters<NonNullable<Workspace['bundles']>['preflight']>[0]) =>
      read(() => bundle.preflight(query)),
    observe: (query: Parameters<NonNullable<Workspace['bundles']>['observe']>[0]) => read(() => bundle.observe(query)),
    prepare(
      context: Parameters<NonNullable<Workspace['bundles']>['prepare']>[0],
      args: Omit<Parameters<NonNullable<Workspace['bundles']>['prepare']>[1], 'operation_id'>
    ) {
      ready();
      const p = bundle.prepare(context, { ...args, operation_id: crypto.randomUUID() });
      originals.add(p);
      return p;
    },
    submit(original: Parameters<NonNullable<Workspace['bundles']>['command']>[0]) {
      if (!originals.has(original)) return Promise.reject(expenseCommandFailure());
      return submit(() => bundle.command(original, 'submit'));
    },
    reviews: {
      detail: (id: string) => read(() => bundle.reviews.detail(id)),
      prepare(
        detail: Parameters<NonNullable<Workspace['bundles']>['reviews']['prepare']>[0],
        args: Omit<Parameters<NonNullable<Workspace['bundles']>['reviews']['prepare']>[1], 'operation_id'>
      ) {
        ready();
        const p = bundle.reviews.prepare(detail, { ...args, operation_id: crypto.randomUUID() });
        originals.add(p);
        return p;
      },
      submit(original: Parameters<NonNullable<Workspace['bundles']>['reviews']['command']>[0]) {
        if (!originals.has(original)) return Promise.reject(expenseCommandFailure());
        return submit(() => bundle.reviews.command(original, 'submit'));
      },
    },
  };
}

function retainForActive(check: () => void, active: ReturnType<PlannerCohortReads['beginExpenseCommand']> | undefined) {
  check();
  if (!active) throw expenseCommandFailure();
  return active.beforeRetain();
}

function checkedLive(check: () => void) {
  check();
  return false;
}

function stillCurrent(check: () => void) {
  try {
    check();
    return true;
  } catch {
    return false;
  }
}
