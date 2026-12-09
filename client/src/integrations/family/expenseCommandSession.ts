import {
  createExpenseCommandClient,
  parseExpenseOriginal,
  type ExpenseCommandPort,
  type ExpenseOriginal,
} from '@family/backend/lib/costs/expenseCommandClient';
import {
  expenseIdentity,
  parseExpenseContext,
  type ExpenseContext,
  type ExpenseOutcome,
  type ExpenseScope,
} from '@family/backend/lib/costs/expenseContract';
import { type ExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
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
import {
  checkedExpenseArchiveTransition,
  expenseArchiveSnapshot,
  expenseArchivedOriginal,
  preserveExpenseDecision,
} from './expenseCommandArchive';
import { checkedExpenseResult, expenseCommandFailure, expenseCommandQueue } from './expenseCommandOriginal';
import {
  assertExpenseCurrentMode,
  parseExpenseFinancialCurrent,
  readExpenseFinancialCurrent,
  type ExpenseFinancialCurrentEnvironment,
} from './expenseFinancialCurrent';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import { hasPendingExpenseUploadSelection } from './expenseUploadSelectionState';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import { sameOriginalStayRow } from './originalStayIntentQueue';
import { createConfirmedExpenseReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
export type ExpenseCommandEnvironment = ExpenseFinancialCurrentEnvironment & {
  source: () => string;
  disposed: () => boolean;
  beforeRetain?: () => Promise<void>;
  prepareReceiptCurrent?: (
    current: ExpenseReceiptSnapshot,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
  prepareCurrent?: (
    snapshot: ExpenseSnapshot,
    result: ExpenseOutcome,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
};
export type ExpenseCommandResult =
  | {
      status: ExpenseOutcome['status'];
      snapshot?: ExpenseSnapshot;
      receiptSnapshot?: ExpenseReceiptSnapshot;
      fxSnapshot?: import('@family/backend/lib/costs/expenseFxSnapshot').ExpenseFxSnapshot;
      outcome?: ExpenseOutcome;
    }
  | { status: 'none' };
export type ExpenseCommandDependencies = {
  commands: ExpenseCommandPort;
  readCurrent: () => Promise<unknown>;
  auth?: typeof stayAuthIdentity;
  expected?: QueuedMutation;
  /** Startup recovery only: the captured retained row must already exist in queue/journal. */
  cold?: boolean;
  observed?: ExpenseContext;
};
/** Durable observed originals. Proposals are never treated as committed money; inspection never dispatches a save. */
export class ExpenseCommandSession {
  private original: ExpenseOriginal;
  private owner = captureWriteSession();
  private context;
  private ids;
  private native: number;
  private activeScope: ExpenseScope | null = null;
  private client;
  private fence;
  private expected: QueuedMutation | undefined;
  private retained = false;
  private archived: OriginalCommandEntry | undefined;
  private flight: { kind: string; promise: Promise<ExpenseCommandResult> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: ExpenseCommandEnvironment,
    original: ExpenseOriginal,
    private deps: ExpenseCommandDependencies
  ) {
    this.original = parseExpenseOriginal(original);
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
    this.client = createExpenseCommandClient(
      {
        context: (q) => perform(() => deps.commands.context(q)),
        save: (c) => perform(() => deps.commands.save(c)),
        outcome: (c, cancel) => perform(() => deps.commands.outcome(c, cancel)),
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
    const before = await expenseArchiveSnapshot(this.owner),
      archive = expenseArchivedOriginal(before, this.original, this.native),
      row = await expenseCommandQueue.inspect(this.owner, this.original, this.native);
    this.check();
    if (
      (!row && !archive) ||
      row?.status === 'syncing' ||
      (row && this.expected && !sameOriginalStayRow(row, this.expected)) ||
      (!row && this.expected && archive && !sameOriginalStayRow(archive.row, this.expected)) ||
      (this.archived && !sameOriginalStayRow(archive, this.archived)) ||
      (row && archive && !sameOriginalStayRow(row, archive.row))
    )
      throw expenseCommandFailure();
    this.expected = row;
    this.archived = archive;
    const retainedRow = row ?? archive?.row;
    if (!retainedRow) throw expenseCommandFailure();
    return { before, row: retainedRow, live: row, archive };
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
      throw expenseCommandFailure('Resolve the original Trip work before another expense change.');
    this.check();
  }
  private admission(raw: ExpenseContext) {
    const c = parseExpenseContext(raw),
      command = this.original.command;
    const prepared = this.client.prepare(c, {
      operation_id: command.operation_id,
      action: command.action,
      publication: command.publication,
      desired: command.desired,
    });
    if (expenseIdentity(prepared.command) !== expenseIdentity(command))
      throw expenseCommandFailure('A later expense observation cannot replace this original.');
    if (!c.admission.dispatch || !c.admission.native_controls)
      throw new FamilyApiError(503, 'expense_commands_unqualified', 'Expense command admission is not qualified.');
    if (!c.authority[command.publication === 'direct' ? 'direct' : 'propose'])
      throw new FamilyApiError(403, 'expense_command_denied', 'Current expense publication permission is required.');
    return c;
  }
  private async currentContext() {
    await this.fence(true);
    const c = this.original.command;
    let result: ExpenseContext;
    try {
      result = await this.client.context({
        trip_id: c.scope.trip_id,
        expense_id: c.expense_id,
        ...c.targets,
      });
    } finally {
      await this.fence(true);
    }
    return this.admission(result);
  }
  private async observedOutcome(cancel = false) {
    await this.fence();
    let result: ExpenseOutcome;
    try {
      result = await this.client.outcome(this.original, cancel);
    } finally {
      await this.fence();
    }
    await this.exact();
    const checked = checkedExpenseResult(result, this.original);
    if (this.archived) checkedExpenseArchiveTransition(this.archived, checked);
    return checked;
  }
  private async executeOriginal() {
    const current = await this.currentContext(),
      local = await this.exact(),
      expected = local.live;
    if (!expected || local.archive) throw expenseCommandFailure('Archived expense originals cannot be re-submitted.');
    try {
      await this.noOtherWork();
      await this.fence(true);
      const ack = await this.client.save(this.original, current);
      await this.fence(true);
      await this.exact();
      return checkedExpenseResult(
        {
          format: 'family.expense-outcome.v1',
          current_scope: this.activeScope,
          operation_id: ack.operation_id,
          expense_id: ack.expense_id,
          status: ack.status,
          acknowledgement: ack,
        },
        this.original
      );
    } catch (error) {
      await this.fence(true);
      await this.exact();
      const next = await expenseCommandQueue.park(this.owner, this.original, this.native, error, expected);
      if (next) this.expected = next;
      throw error;
    }
  }
  private checkedSnapshot(raw: unknown, outcome: ExpenseOutcome) {
    const { snapshot, receipts, fx } = parseExpenseFinancialCurrent(raw, this.env.expenseFx),
      ack = outcome.acknowledgement;
    const minimum = ack?.trip_revision_after ?? this.original.command.observation.trip_revision;
    if (expenseIdentity(snapshot.scope) !== expenseIdentity(this.activeScope) || snapshot.trip_revision < minimum)
      throw expenseCommandFailure('The complete current expense snapshot is still required.');
    const entry = snapshot.entries.find((e) => e.state.id === this.original.command.expense_id);
    if (
      ack?.status === 'committed' &&
      entry &&
      (ack.action === 'delete' ||
        (ack.expense_revision_after !== null &&
          BigInt(entry.state.expense_revision) < BigInt(ack.expense_revision_after)))
    )
      throw expenseCommandFailure('The expense snapshot predates this acceptance.');
    return { snapshot, receipts, fx };
  }
  private async finish(result: ExpenseOutcome): Promise<ExpenseCommandResult> {
    const outcome = checkedExpenseResult(result, this.original);
    if (outcome.status === 'unknown') return { status: 'unknown', outcome };
    await this.fence();
    const observed = await this.exact();
    await this.noOtherWork();
    if (observed.archive?.state === 'pending' && outcome.status === 'proposed') {
      this.archived = await preserveExpenseDecision(this.owner, observed.before, observed.row, outcome);
      this.expected = undefined;
      throw expenseCommandFailure(
        'The expense proposal is still awaiting withdrawal. The cancellation remains retained.'
      );
    }
    const trip = this.original.command.scope.trip_id;
    this.repo.invalidate(trip);
    const revision = this.repo.captureContext(trip);
    let raw: unknown;
    try {
      raw = await withFamilyOperationContext({ assertCurrent: () => this.check() }, () =>
        readExpenseFinancialCurrent(trip, this.env.expenseFx, this.deps.readCurrent)
      );
    } finally {
      await this.fence();
      revision.assertCurrent();
    }
    const { snapshot, receipts, fx } = this.checkedSnapshot(raw, outcome);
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
        'expense_refresh_required',
        'The result is confirmed; complete Trip refresh is still required. The original is retained.'
      );
    const local = await this.exact(),
      expected = local.live;
    const lease = await createConfirmedExpenseReadGuard(
      this.owner,
      { uuid: trip, native: this.native, blockImports: true },
      expected,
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
      // Preserve acceptance and retire the active row in one transaction. Proposed
      // business work remains distinct from committed money and does not block new edits.
      const exact = await this.exact();
      this.archived = await preserveExpenseDecision(this.owner, exact.before, exact.row, outcome);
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
  private run(kind: string, work: () => Promise<ExpenseCommandResult>) {
    if (this.flight)
      return this.flight.kind === kind
        ? this.flight.promise
        : Promise.reject(expenseCommandFailure('Wait for the current expense recovery action.'));
    const promise = Promise.resolve().then(work),
      slot = { kind, promise };
    this.flight = slot;
    const done = () => {
      if (this.flight === slot) this.flight = null;
    };
    void promise.then(done, done);
    return promise;
  }
  private async prepareOriginal(kind: 'submit' | 'retry' | 'inspect' | 'cancel') {
    const before = await expenseArchiveSnapshot(this.owner),
      archive = expenseArchivedOriginal(before, this.original, this.native);
    if (this.archived && !sameOriginalStayRow(this.archived, archive)) throw expenseCommandFailure();
    this.archived = archive;
    const existing = await expenseCommandQueue.inspect(this.owner, this.original, this.native);
    this.check();
    const hadOriginal = this.retained || !!existing || !!archive;
    if (!existing && !archive) {
      if (this.retained) throw expenseCommandFailure();
      if (kind === 'inspect' || kind === 'cancel') return undefined;
      // Only an explicitly observed/admitted original may enter a new native queue.
      if (!this.deps.observed) throw expenseCommandFailure('Reopen the observed expense form before submitting.');
      this.admission(this.deps.observed);
      await this.env.beforeRetain?.();
      await this.fence(true);
      await this.noOtherWork();
      await expenseCommandQueue.retain(this.owner, this.original, this.native);
      this.retained = true;
    }
    return hadOriginal;
  }
  private async action(kind: 'submit' | 'retry' | 'inspect' | 'cancel'): Promise<ExpenseCommandResult> {
    await this.fence(kind === 'submit' || kind === 'retry');
    const release = await acquireQueueLock(this.owner, 'exclusive', true);
    try {
      await this.fence(kind === 'submit' || kind === 'retry');
      const hadOriginal = await this.prepareOriginal(kind);
      if (hadOriginal === undefined) return { status: 'none' };
      await this.exact();
      if (!release || isEffectivelyOffline())
        throw new FamilyApiError(503, 'expense_original_queued', 'Reconnect to check the retained original expense.');
      const archive = this.archived;
      if (kind === 'cancel' && (!archive || ['pending', 'proposed'].includes(archive.state))) {
        const exact = await this.exact();
        this.archived = await preserveExpenseDecision(this.owner, exact.before, exact.row, null);
      }
      let result = await this.observedOutcome(kind === 'cancel');
      // A second submit only inspects an already retained attempt. Re-dispatch requires an explicit retry.
      if (result.status === 'unknown' && this.archived && kind === 'retry')
        throw expenseCommandFailure('Inspect or finish the original expense cancellation before another save.');
      if (result.status === 'unknown' && !this.archived && (kind === 'retry' || (kind === 'submit' && !hadOriginal)))
        result = await this.executeOriginal();
      return await this.finish(result);
    } finally {
      release?.();
    }
  }
  submit() {
    return this.run('submit', () => this.action('submit'));
  }
  retry() {
    return this.run('retry', () => this.action('retry'));
  }
  reconcile(cancel = false) {
    if (typeof cancel !== 'boolean') return Promise.reject(expenseCommandFailure());
    return this.run(cancel ? 'cancel' : 'inspect', () => this.action(cancel ? 'cancel' : 'inspect'));
  }
}
