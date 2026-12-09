import { expenseId, expenseIdentity, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpensePlanningDesired, type ExpensePlanningDesired } from '@family/backend/lib/costs/expensePlanning';
import {
  createPlanningGovernanceClient,
  parsePlanningBusiness,
  preparePlanningProposalOriginal,
  preparePlanningReviewOriginal,
  preparePlanningWithdrawalOriginal,
  type PlanningBusiness,
  type PlanningProposal,
  type PlanningProposalList,
} from '@family/backend/lib/costs/expensePlanningGovernance';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import {
  createPlanningGovernanceRpc,
  planningGovernancePort,
  type PlanningGovernanceRpc,
} from '@family/backend/supabase/planningGovernanceRpc';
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
import {
  checkedPlanningGovernanceEntry,
  markPlanningGovernanceAttempted,
  markPlanningGovernanceCancellationPending,
  preservePlanningGovernanceOutcome,
  readPlanningGovernanceJournal,
  retainPlanningGovernance,
  withdrawPreparedPlanningGovernance,
} from './planningGovernanceJournal';
import { planningGovernanceFailure } from './planningGovernanceOriginal';
import { planningGovernanceQualificationEnabled } from './planningGovernanceQualification';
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
export async function createAuthenticatedPlanningGovernanceWorkspace(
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
      !planningGovernanceQualificationEnabled() ||
      nativeSurface ||
      env.disposed() ||
      env.source() !== origin ||
      getSupabaseUrl() !== origin ||
      isNativeApp() !== nativeSurface
    )
      throw planningGovernanceFailure();
  };
  const online = () => {
    if (isEffectivelyOffline()) throw planningGovernanceFailure();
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
      throw planningGovernanceFailure();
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
      throw planningGovernanceFailure();
  };
  const dispatch = () => {
    check();
    online();
    if (nativeSurface || !env.canDispatch()) throw planningGovernanceFailure();
  };
  const header = async () => {
    check();
    online();
    repo.retireTripHeaderRead(trip);
    const current = await withFamilyOperationContext({ assertCurrent: check }, () => repo.tripHeader(trip));
    check();
    if (current.id !== trip || current.family_id !== scope.family_id) throw planningGovernanceFailure();
  };
  await fence();
  const rpc = createPlanningGovernanceRpc(opening),
    call: PlanningGovernanceRpc = (name, args) =>
      withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args)),
    port = planningGovernancePort(call);
  const exact = async (expected: OriginalCommandEntry) => {
    check();
    const before = await readPlanningGovernanceJournal(owner),
      entry = before.entries.find((e) => e.id === expected.id);
    check();
    if (!entry || !same(entry, expected)) throw planningGovernanceFailure();
    const p = checkedPlanningGovernanceEntry(entry).original;
    if (entry.row.tripId !== native || p.command.scope.trip_id !== trip || p.source_url !== origin)
      throw planningGovernanceFailure();
    return { before, entry };
  };
  const pending = async (operation: string) => {
    check();
    const before = await readPlanningGovernanceJournal(owner),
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
      throw planningGovernanceFailure();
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
      if (flight.key !== key) return Promise.reject(planningGovernanceFailure());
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
    checkedPlanningGovernanceEntry(expected);
    return run(kind + ':' + dependencyIdentity(expected, true), async () => {
      const release =
        kind === 'withdraw' ? await acquireLocalOriginalLock(owner) : await acquireQueueLock(owner, 'exclusive', true);
      try {
        check();
        if (!release) throw planningGovernanceFailure();
        let { entry } = await exact(expected);
        const checked = checkedPlanningGovernanceEntry(entry);
        if (kind === 'withdraw') {
          if (checked.phase !== 'prepared') throw planningGovernanceFailure();
          return await withdrawPreparedPlanningGovernance(owner, entry);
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
          throw planningGovernanceFailure();
        if (kind === 'submit' || kind === 'retry') {
          await beforeSend(entry.id);
          if (kind === 'submit') entry = await markPlanningGovernanceAttempted(owner, entry, scope);
        } else if (kind === 'cancel') {
          if (checked.phase === 'superseded') throw planningGovernanceFailure();
          dispatch();
          await header();
          await exact(entry);
          if (['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase))
            entry = await markPlanningGovernanceCancellationPending(owner, entry);
        }
        const clientOwner = {
          source: () => origin,
          scope: () => scope,
          surface: nativeSurface ? ('native' as const) : ('web' as const),
          assertCurrent: check,
        };
        const client = createPlanningGovernanceClient(
          {
            context: port.context,
            detail: port.detail,
            list: port.list,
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
            format: 'family.expense-planning-governance-outcome.v1',
            operation_id: entry.id,
            kind: checked.original.command.kind,
            current_scope: scope,
            status: checked.original.command.kind === 'propose' ? 'proposed' : 'committed',
            acknowledgement: ack,
          };
        } else outcome = await client.outcome(checked.original, kind === 'cancel');
        await fence();
        const done = await preservePlanningGovernanceOutcome(owner, entry, outcome, scope);
        await fence();
        return done;
      } finally {
        release?.();
      }
    });
  };
  const reader = () =>
    createPlanningGovernanceClient(port, {
      source: () => origin,
      scope: () => scope,
      surface: 'web',
      assertCurrent: check,
    });
  const read = async <T>(work: () => Promise<T>) => {
    check();
    online();
    const release = await acquireQueueLock(owner, 'shared', true);
    try {
      if (!release) throw planningGovernanceFailure();
      await fence();
      await header();
      const current = await work();
      await fence();
      return current;
    } finally {
      release?.();
    }
  };
  const prepare = (
    key: string,
    operation: string,
    build: () => Promise<import('@family/backend/lib/costs/expensePlanningGovernance').PlanningGovernanceOriginal>
  ) => {
    dispatch();
    return run('prepare:' + key, async () => {
      const release = await acquireQueueLock(owner, 'exclusive', true);
      try {
        if (!release) throw planningGovernanceFailure();
        await beforeSend(operation);
        const original = await build();
        if (!same(original.command.scope, scope)) throw planningGovernanceFailure();
        await beforeSend(operation);
        const entry = await retainPlanningGovernance(owner, original, native);
        await fence();
        return entry;
      } finally {
        release?.();
      }
    });
  };
  const prepareDecision = (
    original: import('@family/backend/lib/costs/expensePlanningGovernance').PlanningGovernanceOriginal
  ) => {
    if (!same(original.command.scope, scope) || !original.proposal) throw planningGovernanceFailure();
    return prepare(dependencyIdentity(original, true), original.command.operation_id, async () => {
      const current = await reader().detail(trip, original.proposal!.proposal_id);
      if (!same(current, original.proposal)) throw planningGovernanceFailure();
      return original;
    });
  };
  return {
    async entries() {
      check();
      const snapshot = await readPlanningGovernanceJournal(owner);
      check();
      return snapshot.entries.filter((e) => {
        const p = checkedPlanningGovernanceEntry(e).original;
        if (p.command.scope.trip_id !== trip) return false;
        if (e.row.tripId !== native) throw planningGovernanceFailure();
        return true;
      });
    },
    /** Current scoped reads never infer command admission or replay an original. */
    list: () => read(() => reader().list(trip)),
    detail: (proposal: string) => {
      expenseId(proposal);
      return read(() => reader().detail(trip, proposal));
    },
    context: (expense: string, desired: ExpensePlanningDesired) => {
      const query = { trip_id: trip, expense_id: expenseId(expense), desired: parseExpensePlanningDesired(desired) };
      return read(() => reader().context(query));
    },
    async prepareProposal(args: {
      operation_id: string;
      expense_id: string;
      desired: ExpensePlanningDesired;
      expected_business?: PlanningBusiness;
    }) {
      const owned = structuredClone(args);
      expenseId(owned.operation_id);
      expenseId(owned.expense_id);
      parseExpensePlanningDesired(owned.desired);
      if (
        owned.operation_id === owned.expense_id ||
        !['desired,expense_id,operation_id', 'desired,expected_business,expense_id,operation_id'].includes(
          Object.keys(owned).sort().join(',')
        )
      )
        throw planningGovernanceFailure();
      const expected =
        owned.expected_business === undefined ? undefined : parsePlanningBusiness(owned.expected_business, trip);
      if (expected && expected.expense_id !== owned.expense_id) throw planningGovernanceFailure();
      return prepare('propose:' + dependencyIdentity(owned, true), owned.operation_id, async () => {
        const context = await reader().context({ trip_id: trip, expense_id: owned.expense_id, desired: owned.desired });
        if (expected && !same({ ...expected, desired: owned.desired }, context.business))
          throw planningGovernanceFailure();
        return preparePlanningProposalOriginal(origin, owned.operation_id, context);
      });
    },
    async prepareReview(args: {
      operation_id: string;
      proposal: PlanningProposal;
      accept: boolean;
      note: string | null;
    }) {
      const owned = structuredClone(args);
      if (Object.keys(owned).sort().join(',') !== 'accept,note,operation_id,proposal')
        throw planningGovernanceFailure();
      const original = preparePlanningReviewOriginal(
        origin,
        owned.operation_id,
        owned.proposal,
        owned.accept,
        owned.note
      );
      return prepareDecision(original);
    },
    /** A submitted proposal is withdrawn by a new explicit command, never by cancelling its submission. */
    async prepareWithdrawal(args: { operation_id: string; proposal: PlanningProposal }) {
      const owned = structuredClone(args);
      if (Object.keys(owned).sort().join(',') !== 'operation_id,proposal') throw planningGovernanceFailure();
      return prepareDecision(preparePlanningWithdrawalOriginal(origin, owned.operation_id, owned.proposal));
    },
    /** Historical acknowledgements only justify a fresh detail/list read. They
     * never update global counts, money or proposal state by themselves. */
    async confirm(
      raw: OriginalCommandEntry,
      publish: (current: { proposal: PlanningProposal; list: PlanningProposalList }) => void
    ) {
      const expected = structuredClone(raw);
      return run('confirm:' + dependencyIdentity(expected, true), async () => {
        const release = await acquireQueueLock(owner, 'exclusive', true);
        try {
          if (!release) throw planningGovernanceFailure();
          online();
          await fence();
          await header();
          const { entry } = await exact(expected),
            checked = checkedPlanningGovernanceEntry(entry),
            original = checked.original,
            c = original.command;
          if (!['proposed', 'committed', 'superseded'].includes(checked.phase)) throw planningGovernanceFailure();
          const ack = checked.outcome!.acknowledgement,
            id = c.kind === 'propose' ? ack!.proposal_id : c.proposal_id,
            proposal = await reader().detail(trip, id),
            list = await reader().list(trip),
            business = c.kind === 'propose' ? c.context.business : original.proposal!.original_business;
          if (!same(proposal.original_business, business)) throw planningGovernanceFailure();
          if (c.kind === 'propose') {
            if (proposal.author_person_id !== scope.person_id) throw planningGovernanceFailure();
          } else {
            const retained = original.proposal!;
            if (proposal.command_sha256 !== c.command_sha256 || proposal.author_person_id !== retained.author_person_id)
              throw planningGovernanceFailure();
            if (
              checked.phase === 'committed' &&
              (proposal.resolution !== ack!.decision ||
                proposal.resolved_by_person_id !== scope.person_id ||
                proposal.resolution_note !== (c.kind === 'review' ? c.note : null))
            )
              throw planningGovernanceFailure();
            if (checked.phase === 'superseded' && proposal.resolution === null) throw planningGovernanceFailure();
          }
          const row = list.pending.find((p) => p.proposal_id === id);
          if (
            proposal.resolution === null
              ? !row ||
                row.expense_id !== business.expense_id ||
                row.command_sha256 !== proposal.command_sha256 ||
                row.author_person_id !== proposal.author_person_id
              : !!row
          )
            throw planningGovernanceFailure();
          await exact(entry);
          await fence();
          publish({ proposal, list });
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
