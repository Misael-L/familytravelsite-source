import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { type ExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import {
  parseExpenseProposal,
  type ExpenseProposal,
  type ExpenseReviewOutcome,
} from '@family/backend/lib/costs/expenseReview';
import {
  createExpenseReviewClient,
  parseExpenseReviewOriginal,
  type ExpenseReviewOriginal,
  type ExpenseReviewPort,
} from '@family/backend/lib/costs/expenseReviewClient';
import { type ExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { expenseCommandFailure } from './expenseCommandOriginal';
import {
  assertExpenseCurrentMode,
  parseExpenseFinancialCurrent,
  readExpenseFinancialCurrent,
  type ExpenseFinancialCurrentEnvironment,
} from './expenseFinancialCurrent';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import {
  checkedExpenseReviewArchiveTransition,
  expenseReviewArchiveSnapshot,
  expenseReviewArchivedOriginal,
  preserveExpenseReviewDecision,
} from './expenseReviewArchive';
import { checkedExpenseReviewResult, expenseReviewQueue } from './expenseReviewOriginal';
import { hasPendingExpenseUploadSelection } from './expenseUploadSelectionState';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import { sameOriginalStayRow } from './originalStayIntentQueue';
import { createConfirmedExpenseReviewReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';

export type ExpenseReviewEnvironment = ExpenseFinancialCurrentEnvironment & {
  source: () => string;
  disposed: () => boolean;
  beforeRetain?: () => Promise<void>;
  prepareReceiptCurrent?: (
    current: ExpenseReceiptSnapshot,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
  prepareCurrent?: (
    snapshot: ExpenseSnapshot,
    outcome: ExpenseReviewOutcome,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
};
export type ExpenseReviewDependencies = {
  reviews: ExpenseReviewPort;
  readCurrent: () => Promise<unknown>;
  auth?: typeof stayAuthIdentity;
  expected?: QueuedMutation;
  /** Startup recovery only: the captured retained row must already exist in queue/journal. */
  cold?: boolean;
  observed?: ExpenseProposal;
};
export type ExpenseReviewResult =
  | {
      status: ExpenseReviewOutcome['status'];
      snapshot?: ExpenseSnapshot;
      receiptSnapshot?: ExpenseReceiptSnapshot;
      fxSnapshot?: import('@family/backend/lib/costs/expenseFxSnapshot').ExpenseFxSnapshot;
      outcome?: ExpenseReviewOutcome;
    }
  | { status: 'none' };
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';

/** A retained reviewer original is independent of the author command and never enters generic replay. */
export class ExpenseReviewSession {
  private original: ExpenseReviewOriginal;
  private owner = captureWriteSession();
  private context;
  private ids;
  private native: number;
  private activeScope: ExpenseScope | null = null;
  private client;
  private fence;
  private expected: QueuedMutation | undefined;
  private retained: boolean;
  private archived: OriginalCommandEntry | undefined;
  private flight: { kind: string; promise: Promise<ExpenseReviewResult> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: ExpenseReviewEnvironment,
    original: ExpenseReviewOriginal,
    private deps: ExpenseReviewDependencies
  ) {
    this.original = parseExpenseReviewOriginal(original);
    this.context = repo.captureContext(this.original.command.scope.trip_id, { revision: false });
    const ids = repo.knownViews()?.ids;
    if (!ids) throw expenseCommandFailure();
    this.ids = ids;
    this.native = ids.register('trip', this.original.command.scope.trip_id);
    this.expected = deps.expected ? structuredClone(deps.expected) : undefined;
    this.retained = deps.expected !== undefined;
    const checkFence = createStayCommandFence(
      this.original.command.scope,
      repo,
      deps.auth ?? stayAuthIdentity,
      () => this.check(),
      () => expenseCommandFailure()
    );
    this.fence = async (write = false) => {
      const scope = await checkFence(write);
      this.activeScope = scope;
      return scope;
    };
    const perform = <T>(fn: () => T) => withFamilyOperationContext({ assertCurrent: () => this.check() }, fn);
    this.client = createExpenseReviewClient(
      {
        list: (trip) => perform(() => deps.reviews.list(trip)),
        detail: (trip, id) => perform(() => deps.reviews.detail(trip, id)),
        review: (c) => perform(() => deps.reviews.review(c)),
        outcome: (c, cancel) => perform(() => deps.reviews.outcome(c, cancel)),
      },
      {
        source: env.source,
        scope: () => {
          if (!this.activeScope) throw expenseCommandFailure();
          return this.activeScope;
        },
        assertCurrent: () => this.check(),
        surface: 'native',
      }
    );
    this.check();
  }
  private check() {
    assertExpenseCurrentMode(this.env.expenseFx);
    this.owner.assertCurrent();
    this.context.assertCurrent();
    if (
      !expenseCommandQualificationEnabled() ||
      this.env.disposed() ||
      this.env.source() !== this.original.source_url ||
      this.repo.knownViews()?.ids !== this.ids ||
      this.repo.getLayer(this.original.command.scope.trip_id) !== 'published' ||
      (useTripStore.getState().trip?.id !== this.native &&
        !(this.deps.cold === true && this.deps.expected && useTripStore.getState().trip === null))
    )
      throw expenseCommandFailure();
  }
  private async exact() {
    this.check();
    const before = await expenseReviewArchiveSnapshot(this.owner),
      archive = expenseReviewArchivedOriginal(before, this.original, this.native),
      row = await expenseReviewQueue.inspect(this.owner, this.original, this.native);
    this.check();
    if (
      (!row && !archive) ||
      row?.status === 'syncing' ||
      (this.expected && !sameOriginalStayRow(row ?? archive?.row, this.expected)) ||
      (this.archived && !sameOriginalStayRow(archive, this.archived)) ||
      (row && archive && !sameOriginalStayRow(row, archive.row))
    )
      throw expenseCommandFailure();
    this.expected = row;
    this.archived = archive;
    const retained = row ?? archive?.row;
    if (!retained) throw expenseCommandFailure();
    return { before, row: retained, live: row, archive };
  }
  private async noOtherWork() {
    const rows = await this.owner.db.mutationQueue.toArray();
    this.check();
    if (
      rows.some(
        (r) =>
          r.id !== this.original.command.operation_id &&
          creationAffects(r, this.original.command.scope.trip_id, this.native)
      ) ||
      (await hasPendingExpenseUploadSelection(this.owner.db, this.original.command.scope.trip_id, this.native)) ||
      (await this.owner.db.importFiles.count())
    )
      throw expenseCommandFailure('Resolve the original Trip work before another expense review.');
    this.check();
  }
  private admission(raw: ExpenseProposal) {
    const detail = parseExpenseProposal(raw),
      c = this.original.command;
    const prepared = this.client.prepare(detail, {
      operation_id: c.operation_id,
      accept: c.accept,
      note: c.note,
    });
    if (expenseIdentity(prepared) !== expenseIdentity(this.original))
      throw expenseCommandFailure('A later proposal cannot replace this captured review.');
  }
  private async observedOutcome(cancel = false) {
    await this.fence();
    let result: ExpenseReviewOutcome;
    try {
      result = await this.client.outcome(this.original, cancel);
    } finally {
      await this.fence();
    }
    await this.exact();
    const checked = checkedExpenseReviewResult(result, this.original);
    if (this.archived) checkedExpenseReviewArchiveTransition(this.archived, checked);
    return checked;
  }
  private async execute() {
    await this.fence(true);
    const local = await this.exact(),
      expected = local.live;
    if (!expected || local.archive) throw expenseCommandFailure('An archived review cannot be dispatched again.');
    try {
      await this.noOtherWork();
      await this.fence(true);
      const detail = await this.client.detail(this.original.command.scope.trip_id, this.original.command.proposal_id);
      await this.fence(true);
      await this.exact();
      const ack = await this.client.review(this.original, detail);
      await this.fence(true);
      await this.exact();
      return checkedExpenseReviewResult(
        {
          format: 'family.expense-review-outcome.v1',
          current_scope: this.activeScope,
          operation_id: ack.operation_id,
          proposal_id: ack.proposal_id,
          status: 'committed',
          acknowledgement: ack,
        },
        this.original
      );
    } catch (error) {
      await this.fence(true);
      await this.exact();
      const next = await expenseReviewQueue.park(this.owner, this.original, this.native, error, expected);
      if (next) this.expected = next;
      throw error;
    }
  }
  private checkedSnapshot(raw: unknown, outcome: ExpenseReviewOutcome) {
    const { snapshot, receipts, fx } = parseExpenseFinancialCurrent(raw, this.env.expenseFx),
      ack = outcome.acknowledgement?.result;
    if (
      expenseIdentity(snapshot.scope) !== expenseIdentity(this.activeScope) ||
      snapshot.trip_revision < (ack?.trip_revision_after ?? this.original.proposal.original.observation.trip_revision)
    )
      throw expenseCommandFailure('The complete current expense snapshot is still required.');
    const entry = snapshot.entries.find((e) => e.state.id === this.original.proposal.original.expense_id);
    if (
      ack?.status === 'committed' &&
      entry &&
      ack.expense_revision_after !== null &&
      BigInt(entry.state.expense_revision) < BigInt(ack.expense_revision_after)
    )
      throw expenseCommandFailure('The expense snapshot predates this review.');
    return { snapshot, receipts, fx };
  }
  private async finish(raw: ExpenseReviewOutcome): Promise<ExpenseReviewResult> {
    const outcome = checkedExpenseReviewResult(raw, this.original);
    if (outcome.status === 'unknown') return { status: 'unknown', outcome };
    await this.fence();
    await this.exact();
    await this.noOtherWork();
    const trip = this.original.command.scope.trip_id;
    this.repo.invalidate(trip);
    const revision = this.repo.captureContext(trip);
    let current: unknown;
    try {
      current = await withFamilyOperationContext({ assertCurrent: () => this.check() }, () =>
        readExpenseFinancialCurrent(trip, this.env.expenseFx, this.deps.readCurrent)
      );
    } finally {
      await this.fence();
      revision.assertCurrent();
    }
    const { snapshot, receipts, fx } = this.checkedSnapshot(current, outcome);
    const financialPrepare = this.env.prepareCurrent,
      receiptPrepare = this.env.prepareReceiptCurrent;
    let prepareCurrent: ((guard: PlannerReadGuard) => Promise<OriginalStayPreparedRefresh>) | undefined;
    if (fx) {
      const fxPrepare = this.env.prepareFxCurrent;
      if (fxPrepare) prepareCurrent = (guard) => fxPrepare(fx, guard);
    } else if (receipts) {
      if (receiptPrepare) prepareCurrent = (guard) => receiptPrepare(receipts, guard);
    } else if (financialPrepare) prepareCurrent = (guard) => financialPrepare(snapshot, outcome, guard);
    if (!prepareCurrent)
      throw new FamilyApiError(
        503,
        'expense_review_refresh_required',
        'The review is confirmed; complete Trip refresh is still required. The original is retained.'
      );
    const local = await this.exact();
    const lease = await createConfirmedExpenseReviewReadGuard(
      this.owner,
      { uuid: trip, native: this.native, blockImports: true },
      local.live,
      () => expenseCommandFailure(),
      { original: this.original, outcome, journal: local.archive }
    );
    let prepared: OriginalStayPreparedRefresh | undefined;
    try {
      prepared = await prepareCurrent(lease.guard);
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      const publication = prepared;
      await lease.guard.commit(() => {
        this.check();
        if (publication.publish() !== undefined) throw expenseCommandFailure();
        this.check();
      });
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      const exact = await this.exact();
      this.archived = await preserveExpenseReviewDecision(this.owner, exact.before, exact.row, outcome);
      this.expected = undefined;
      this.check();
      prepared.complete();
      return {
        status: outcome.status,
        snapshot,
        ...(receipts ? { receiptSnapshot: receipts } : {}),
        ...(fx ? { fxSnapshot: fx } : {}),
        outcome,
      };
    } catch (error) {
      await prepared?.discard();
      throw error;
    } finally {
      lease.close();
    }
  }
  private async prepareOriginal(kind: Action) {
    const before = await expenseReviewArchiveSnapshot(this.owner),
      archive = expenseReviewArchivedOriginal(before, this.original, this.native);
    if (this.archived && !sameOriginalStayRow(this.archived, archive)) throw expenseCommandFailure();
    this.archived = archive;
    const existing = await expenseReviewQueue.inspect(this.owner, this.original, this.native);
    this.check();
    const hadOriginal = this.retained || !!existing || !!archive;
    if (!existing && !archive) {
      if (this.retained) throw expenseCommandFailure();
      if (kind === 'inspect' || kind === 'cancel') return undefined;
      if (!this.deps.observed) throw expenseCommandFailure('Reopen the observed expense proposal before reviewing.');
      this.admission(this.deps.observed);
      await this.env.beforeRetain?.();
      await this.fence(true);
      await this.noOtherWork();
      await expenseReviewQueue.retain(this.owner, this.original, this.native);
      this.retained = true;
    }
    return hadOriginal;
  }
  private async action(kind: Action): Promise<ExpenseReviewResult> {
    await this.fence(kind === 'submit' || kind === 'retry');
    const release = await acquireQueueLock(this.owner, 'exclusive', true);
    try {
      await this.fence(kind === 'submit' || kind === 'retry');
      const hadOriginal = await this.prepareOriginal(kind);
      if (hadOriginal === undefined) return { status: 'none' };
      await this.exact();
      if (!release || isEffectivelyOffline())
        throw new FamilyApiError(503, 'expense_review_queued', 'Reconnect to check the retained expense review.');
      if (kind === 'cancel' && (!this.archived || this.archived.state === 'pending')) {
        const exact = await this.exact();
        this.archived = await preserveExpenseReviewDecision(this.owner, exact.before, exact.row, null);
      }
      let outcome = await this.observedOutcome(kind === 'cancel');
      if (outcome.status === 'unknown' && this.archived && kind === 'retry')
        throw expenseCommandFailure('Inspect or finish the original review cancellation before another review.');
      if (outcome.status === 'unknown' && !this.archived && (kind === 'retry' || (kind === 'submit' && !hadOriginal)))
        outcome = await this.execute();
      return await this.finish(outcome);
    } finally {
      release?.();
    }
  }
  private run(kind: Action) {
    if (this.flight)
      return this.flight.kind === kind
        ? this.flight.promise
        : Promise.reject(expenseCommandFailure('Wait for the current review recovery action.'));
    const promise = Promise.resolve().then(() => this.action(kind)),
      slot = { kind, promise };
    this.flight = slot;
    const done = () => {
      if (this.flight === slot) this.flight = null;
    };
    void promise.then(done, done);
    return promise;
  }
  submit() {
    return this.run('submit');
  }
  retry() {
    return this.run('retry');
  }
  reconcile(cancel = false) {
    return typeof cancel === 'boolean'
      ? this.run(cancel ? 'cancel' : 'inspect')
      : Promise.reject(expenseCommandFailure());
  }
}
