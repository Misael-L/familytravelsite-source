import { expenseIdentity, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { type ExpenseReceiptSnapshot } from '@family/backend/lib/costs/expenseReceiptSnapshot';
import {
  createReceiptCommandClient,
  createReceiptReviewClient,
  parseReceiptContext,
  parseReceiptProposal,
  type ReceiptContext,
  type ReceiptOutcome,
  type ReceiptProposal,
  type ReceiptReviewOutcome,
} from '@family/backend/lib/costs/receiptCommands';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { receiptCommandPort, receiptReviewPort, type ReceiptRpc } from '@family/backend/supabase/receiptRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { FamilyApiError } from './errors';
import {
  assertExpenseCurrentMode,
  parseReceiptFinancialCurrent,
  readExpenseFinancialCurrent,
  type ExpenseFinancialCurrentEnvironment,
} from './expenseFinancialCurrent';
import { hasPendingExpenseUploadSelection } from './expenseUploadSelectionState';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { createConfirmedReceiptReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import {
  checkedReceiptArchiveTransition,
  preserveReceiptDecision,
  receiptArchiveSnapshot,
  receiptArchivedOriginal,
} from './receiptArchive';
import {
  checkedReceiptResult,
  parseRetainedReceipt,
  receiptFailure,
  receiptQueue,
  type RetainedReceipt,
} from './receiptOriginal';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import type { FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';

type Outcome = ReceiptOutcome | ReceiptReviewOutcome;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';
export type ReceiptCommandEnvironment = ExpenseFinancialCurrentEnvironment & {
  source: () => string;
  disposed: () => boolean;
  beforeRetain?: () => Promise<void>;
  prepareCurrent?: (
    current: ExpenseReceiptSnapshot,
    outcome: Outcome,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
};
export type ReceiptCommandDependencies = {
  call: ReceiptRpc;
  auth?: typeof stayAuthIdentity;
  expected?: QueuedMutation;
  cold?: boolean;
  observed?: ReceiptContext | ReceiptProposal;
};
export type ReceiptCommandResult =
  | { status: Outcome['status']; outcome: Outcome; snapshot?: ExpenseReceiptSnapshot | ExpenseFxSnapshot }
  | { status: 'none' };

/** One receipt runtime, with independently typed author/reviewer SDKs and a complete-current publication barrier. */
export class ReceiptCommandSession {
  private original: RetainedReceipt;
  private owner = captureWriteSession();
  private context;
  private ids;
  private native: number;
  private activeScope: ExpenseScope | null = null;
  private fence;
  private author;
  private reviewer;
  private expected: QueuedMutation | undefined;
  private archived: OriginalCommandEntry | undefined;
  private retained: boolean;
  private flight: { kind: Action; promise: Promise<ReceiptCommandResult> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: ReceiptCommandEnvironment,
    original: RetainedReceipt,
    private deps: ReceiptCommandDependencies
  ) {
    this.original = parseRetainedReceipt(original);
    this.context = repo.captureContext(this.original.command.scope.trip_id, { revision: false });
    const ids = repo.knownViews()?.ids;
    if (!ids) throw receiptFailure();
    this.ids = ids;
    this.native = ids.register('trip', this.original.command.scope.trip_id);
    this.expected = deps.expected ? structuredClone(deps.expected) : undefined;
    this.retained = !!deps.expected;
    const checkFence = createStayCommandFence(
      this.original.command.scope,
      repo,
      deps.auth ?? stayAuthIdentity,
      () => this.check(),
      receiptFailure
    );
    this.fence = async (write = false) => {
      this.activeScope = await checkFence(write);
      return this.activeScope;
    };
    const call: ReceiptRpc = (name, args) =>
      withFamilyOperationContext({ assertCurrent: () => this.check() }, () => deps.call(name, args));
    const owner = {
      source: env.source,
      scope: (_trip: string) => {
        if (!this.activeScope) throw receiptFailure();
        return this.activeScope;
      },
      assertCurrent: () => this.check(),
      surface: 'native' as const,
    };
    this.author = createReceiptCommandClient(receiptCommandPort(call), owner);
    this.reviewer = createReceiptReviewClient(receiptReviewPort(call), owner);
    this.check();
  }
  private check() {
    assertExpenseCurrentMode(this.env.expenseFx);
    this.owner.assertCurrent();
    this.context.assertCurrent();
    if (
      !receiptRecoveryQualificationEnabled() ||
      this.env.disposed() ||
      this.env.source() !== this.original.source_url ||
      this.env.source() !== getSupabaseUrl() ||
      this.repo.knownViews()?.ids !== this.ids ||
      this.repo.getLayer(this.original.command.scope.trip_id) !== 'published' ||
      (useTripStore.getState().trip?.id !== this.native &&
        !(this.deps.cold && this.deps.expected && useTripStore.getState().trip === null))
    )
      throw receiptFailure();
  }
  private localOwner() {
    return { ...this.owner, assertCurrent: () => this.check() };
  }
  private async exact() {
    this.check();
    const before = await receiptArchiveSnapshot(this.localOwner()),
      archive = receiptArchivedOriginal(before, this.original, this.native),
      live = await receiptQueue.inspect(this.localOwner(), this.original, this.native),
      row = live ?? archive?.row;
    this.check();
    if (
      !row ||
      row.status === 'syncing' ||
      (this.expected && !same(row, this.expected)) ||
      (this.archived && !same(archive, this.archived)) ||
      (live && archive && !same(live, archive.row))
    )
      throw receiptFailure();
    this.expected = live;
    this.archived = archive;
    return { before, row, live, archive };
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
      throw receiptFailure();
    this.check();
  }
  private admission(raw: ReceiptContext | ReceiptProposal) {
    const p = this.original;
    if (p.format === 'family.expense-receipt-intent.v1') {
      const c = parseReceiptContext(raw),
        prepared = this.author.prepare(c, {
          operation_id: p.command.operation_id,
          action: p.command.action,
          publication: p.command.publication,
        });
      if (!same(prepared, p) || !c.authority[p.command.publication === 'direct' ? 'direct' : 'propose'])
        throw receiptFailure();
      if (!c.admission.dispatch || !c.admission.native_controls)
        throw new FamilyApiError(
          503,
          'receipt_commands_unqualified',
          'Receipt editing is not admitted for this source.'
        );
      return c;
    }
    const d = parseReceiptProposal(raw),
      prepared = this.reviewer.prepare(d, {
        operation_id: p.command.operation_id,
        accept: p.command.accept,
        note: p.command.note,
      });
    if (
      !same(prepared.command, p.command) ||
      !same(d.original, p.proposal.original) ||
      d.author_person_id !== p.proposal.author_person_id ||
      (p.command.accept && !same(d.current_state, p.proposal.current_state))
    )
      throw receiptFailure();
    if (!d.admission.dispatch || !d.admission.native_controls)
      throw new FamilyApiError(503, 'receipt_commands_unqualified', 'Receipt review is not admitted for this source.');
    return d;
  }
  private async observeOutcome(cancel: boolean) {
    await this.fence();
    let result: Outcome;
    try {
      result =
        this.original.format === 'family.expense-receipt-intent.v1'
          ? await this.author.outcome(this.original, cancel)
          : await this.reviewer.outcome(this.original, cancel);
    } finally {
      await this.fence();
    }
    await this.exact();
    const checked = checkedReceiptResult(result, this.original);
    if (this.archived) checkedReceiptArchiveTransition(this.archived, checked);
    return checked;
  }
  private async execute() {
    await this.fence(true);
    const local = await this.exact(),
      expected = local.live;
    if (!expected || local.archive) throw receiptFailure();
    try {
      await this.noOtherWork();
      const p = this.original;
      let result: Outcome;
      if (p.format === 'family.expense-receipt-intent.v1') {
        const context = this.admission(
          await this.author.context({
            trip_id: p.command.scope.trip_id,
            expense_id: p.command.expense_id,
            file_id: p.command.file_id,
          })
        ) as ReceiptContext;
        await this.fence(true);
        await this.exact();
        const ack = await this.author.save(p, context);
        result = {
          format: 'family.expense-receipt-outcome.v1',
          current_scope: await this.fence(true),
          operation_id: p.command.operation_id,
          expense_id: p.command.expense_id,
          status: ack.status,
          acknowledgement: ack,
        };
      } else {
        const detail = this.admission(
          await this.reviewer.detail(p.command.scope.trip_id, p.command.proposal_id)
        ) as ReceiptProposal;
        await this.fence(true);
        await this.exact();
        const ack = await this.reviewer.review(p, detail);
        result = {
          format: 'family.expense-receipt-review-outcome.v1',
          current_scope: await this.fence(true),
          operation_id: p.command.operation_id,
          proposal_id: p.command.proposal_id,
          status: 'committed',
          acknowledgement: ack,
        };
      }
      await this.exact();
      return checkedReceiptResult(result, p);
    } catch (error) {
      await this.fence(true);
      await this.exact();
      const next = await receiptQueue.park(this.localOwner(), this.original, this.native, error, expected);
      if (next) this.expected = next;
      throw error;
    }
  }
  private checkedSnapshot(raw: unknown, outcome: Outcome) {
    const snapshot = parseReceiptFinancialCurrent(raw, this.env.expenseFx),
      p = this.original,
      original = p.format === 'family.expense-receipt-intent.v1' ? p.command : p.proposal.original,
      ack =
        outcome.format === 'family.expense-receipt-outcome.v1'
          ? outcome.acknowledgement
          : outcome.acknowledgement?.result,
      entry = snapshot.entries.find((e) => e.state.id === original.expense_id);
    if (
      expenseIdentity(snapshot.scope) !== expenseIdentity(this.activeScope) ||
      snapshot.trip_revision < (ack?.trip_revision_after ?? original.observation.trip_revision)
    )
      throw receiptFailure();
    if (ack?.status === 'committed' && entry && ack.expense_revision_after !== null) {
      if (BigInt(entry.state.expense_revision) < BigInt(ack.expense_revision_after)) throw receiptFailure();
      const linked = snapshot.receipts.some(
        (r) => r.expense_id === original.expense_id && r.file_id === original.file_id
      );
      if (entry.state.expense_revision === ack.expense_revision_after && linked !== (original.action === 'attach'))
        throw receiptFailure();
    }
    return snapshot;
  }
  private async finish(raw: Outcome): Promise<ReceiptCommandResult> {
    const outcome = checkedReceiptResult(raw, this.original);
    if (outcome.status === 'unknown') return { status: 'unknown', outcome };
    await this.fence();
    let local = await this.exact();
    await this.noOtherWork();
    if (local.archive?.state === 'pending' && outcome.status === 'proposed') {
      this.archived = await preserveReceiptDecision(this.localOwner(), local.before, local.row, outcome);
      this.expected = undefined;
      throw new FamilyApiError(
        503,
        'receipt_cancellation_pending',
        'The original receipt withdrawal is still pending.'
      );
    }
    const trip = this.original.command.scope.trip_id;
    this.repo.invalidate(trip);
    const revision = this.repo.captureContext(trip);
    let rawCurrent: unknown;
    try {
      rawCurrent = await withFamilyOperationContext({ assertCurrent: () => this.check() }, () =>
        readExpenseFinancialCurrent(trip, this.env.expenseFx, () =>
          this.deps.call('get_family_expense_snapshot_v2', { p_trip_id: trip })
        )
      );
    } finally {
      await this.fence();
      revision.assertCurrent();
    }
    const current = this.checkedSnapshot(rawCurrent, outcome);
    const fxPrepare = this.env.prepareFxCurrent,
      receiptPrepare = this.env.prepareCurrent;
    const prepare =
      current.format === 'family.expense-snapshot.v3'
        ? fxPrepare && ((guard: PlannerReadGuard) => fxPrepare(current, guard))
        : receiptPrepare && ((guard: PlannerReadGuard) => receiptPrepare(current, outcome, guard));
    if (!prepare)
      throw new FamilyApiError(
        503,
        'receipt_refresh_required',
        'Complete current Trip publication is required. The receipt original remains retained.'
      );
    local = await this.exact();
    const lease = await createConfirmedReceiptReadGuard(
      this.owner,
      { uuid: trip, native: this.native, blockImports: true },
      local.live,
      receiptFailure,
      { original: this.original, outcome, journal: local.archive }
    );
    let prepared: OriginalStayPreparedRefresh | undefined;
    try {
      prepared = await prepare(lease.guard);
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      const publication = prepared;
      await lease.guard.commit(() => {
        this.check();
        if (publication.publish() !== undefined) throw receiptFailure();
        this.check();
      });
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      const exact = await this.exact();
      this.archived = await preserveReceiptDecision(this.localOwner(), exact.before, exact.row, outcome);
      this.expected = undefined;
      this.check();
      prepared.complete();
      return { status: outcome.status, outcome, snapshot: current };
    } catch (error) {
      await prepared?.discard();
      throw error;
    } finally {
      lease.close();
    }
  }
  private async prepareOriginal(kind: Action) {
    const before = await receiptArchiveSnapshot(this.localOwner()),
      archive = receiptArchivedOriginal(before, this.original, this.native),
      live = await receiptQueue.inspect(this.localOwner(), this.original, this.native);
    this.check();
    if (this.archived && !same(this.archived, archive)) throw receiptFailure();
    this.archived = archive;
    const had = this.retained || !!live || !!archive;
    if (!live && !archive) {
      if (this.retained) throw receiptFailure();
      if (kind === 'inspect' || kind === 'cancel') return undefined;
      if (!this.deps.observed) throw receiptFailure();
      this.admission(this.deps.observed);
      await this.env.beforeRetain?.();
      await this.fence(true);
      await this.noOtherWork();
      await receiptQueue.retain(this.localOwner(), this.original, this.native);
      this.retained = true;
    }
    return had;
  }
  private async action(kind: Action): Promise<ReceiptCommandResult> {
    await this.fence(kind === 'submit' || kind === 'retry');
    const release = await acquireQueueLock(this.owner, 'exclusive', true);
    try {
      await this.fence(kind === 'submit' || kind === 'retry');
      const had = await this.prepareOriginal(kind);
      if (had === undefined) return { status: 'none' };
      await this.exact();
      if (!release || isEffectivelyOffline())
        throw new FamilyApiError(503, 'receipt_queued', 'Reconnect to check the retained receipt original.');
      if (kind === 'cancel' && (!this.archived || ['pending', 'proposed'].includes(this.archived.state))) {
        const local = await this.exact();
        this.archived = await preserveReceiptDecision(this.localOwner(), local.before, local.row, null);
      }
      let outcome = await this.observeOutcome(kind === 'cancel');
      if (outcome.status === 'unknown' && this.archived && kind === 'retry') throw receiptFailure();
      if (outcome.status === 'unknown' && !this.archived && (kind === 'retry' || (kind === 'submit' && !had)))
        outcome = await this.execute();
      return await this.finish(outcome);
    } finally {
      release?.();
    }
  }
  private run(kind: Action) {
    if (this.flight) return this.flight.kind === kind ? this.flight.promise : Promise.reject(receiptFailure());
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
    return typeof cancel === 'boolean' ? this.run(cancel ? 'cancel' : 'inspect') : Promise.reject(receiptFailure());
  }
}
