import { type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  createExpenseFxCommandClient,
  createExpenseFxDeleteClient,
  parseExpenseFxApiAccess,
  type ExpenseFxApiAccess,
} from '@family/backend/lib/costs/expenseFxClient';
import { parseExpenseFxDeleteContext, type ExpenseFxDeleteContext } from '@family/backend/lib/costs/expenseFxDelete';
import { parseExpenseFxContext, type ExpenseFxContext } from '@family/backend/lib/costs/expenseFxObservation';
import { parseExpenseFxProposal, type ExpenseFxProposal } from '@family/backend/lib/costs/expenseFxReview';
import { createExpenseFxReviewClient } from '@family/backend/lib/costs/expenseFxReviewClient';
import { type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import {
  expenseFxCommandPort,
  expenseFxDeletePort,
  expenseFxReviewPort,
  type ExpenseFxRpc,
} from '@family/backend/supabase/expenseFxRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { FamilyApiError } from './errors';
import {
  checkedExpenseFxArchiveTransition,
  expenseFxArchiveSnapshot,
  expenseFxArchivedOriginal,
  preserveExpenseFxDecision,
} from './expenseFxArchive';
import { checkedExpenseFxCurrent } from './expenseFxCurrent';
import {
  checkedExpenseFxResult,
  expenseFxFailure,
  expenseFxQueue,
  parseRetainedExpenseFx,
  type RetainedExpenseFx,
} from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { assertExpenseUploadBinding, readExpenseFxUploadCommandBinding } from './expenseUploadCommandBinding';
import type { ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { createConfirmedExpenseFxReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
import { openTripFileUploadStore } from './tripFileUploadStore';
type Outcome = ReturnType<typeof checkedExpenseFxResult>;
type Access = ExpenseFxApiAccess<ExpenseFxContext | ExpenseFxDeleteContext | ExpenseFxProposal>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';
export type ExpenseFxCommandEnvironment = {
  source: () => string;
  disposed: () => boolean;
  beforeRetain?: () => Promise<void>;
  prepareCurrent?: (
    current: ExpenseFxSnapshot,
    outcome: Outcome,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
};
export type ExpenseFxCommandDependencies = {
  call: ExpenseFxRpc;
  readCurrent: () => Promise<unknown>;
  auth?: typeof stayAuthIdentity;
  expected?: QueuedMutation;
  cold?: boolean;
  observed?: Access;
  /** Only the authenticated author reader supplies historical originals; never submit them. */
  recoverAuthor?: () => Promise<RetainedExpenseFx>;
};
export type ExpenseFxCommandResult =
  { status: Outcome['status']; outcome: Outcome; snapshot?: ExpenseFxSnapshot } | { status: 'none' };

/** One observed FX expense runtime, with independently typed author/reviewer SDKs and a complete-current publication barrier. */
export class ExpenseFxCommandSession {
  private original: RetainedExpenseFx;
  private owner = captureWriteSession();
  private context;
  private ids;
  private native: number;
  private activeScope: ExpenseScope | null = null;
  private fence;
  private author;
  private reviewer;
  private deletion;
  private deleteReviewer;
  private readonly surface = isNativeApp() ? ('native' as const) : ('web' as const);
  private expected: QueuedMutation | undefined;
  private archived: OriginalCommandEntry | undefined;
  private retained: boolean;
  private uploadBinding: ExpenseUploadBinding | null = null;
  private flight: { kind: Action; promise: Promise<ExpenseFxCommandResult> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: ExpenseFxCommandEnvironment,
    original: RetainedExpenseFx,
    private deps: ExpenseFxCommandDependencies
  ) {
    this.original = parseRetainedExpenseFx(original);
    this.context = repo.captureContext(this.original.command.scope.trip_id, { revision: false });
    const ids = repo.knownViews()?.ids;
    if (!ids) throw expenseFxFailure();
    this.ids = ids;
    this.native = ids.register('trip', this.original.command.scope.trip_id);
    this.expected = deps.expected ? structuredClone(deps.expected) : undefined;
    this.retained = !!deps.expected;
    const checkFence = createStayCommandFence(
      this.original.command.scope,
      repo,
      deps.auth ?? stayAuthIdentity,
      () => this.check(),
      expenseFxFailure
    );
    this.fence = async (write = false) => {
      this.activeScope = await checkFence(write);
      return this.activeScope;
    };
    const call: ExpenseFxRpc = (name, args) =>
      withFamilyOperationContext({ assertCurrent: () => this.check() }, () => deps.call(name, args));
    const owner = {
      source: env.source,
      scope: (_trip: string) => {
        if (!this.activeScope) throw expenseFxFailure();
        return this.activeScope;
      },
      assertCurrent: () => this.check(),
      surface: this.surface,
    };
    this.author = createExpenseFxCommandClient(expenseFxCommandPort(call), owner);
    this.reviewer = createExpenseFxReviewClient(expenseFxReviewPort(call), owner);
    this.deletion = createExpenseFxDeleteClient(expenseFxDeletePort(call), owner);
    this.deleteReviewer = createExpenseFxReviewClient(expenseFxReviewPort(call, true), owner, true);
    this.check();
  }
  private check() {
    this.owner.assertCurrent();
    this.context.assertCurrent();
    if (
      !expenseFxRecoveryQualificationEnabled() ||
      (isNativeApp() ? 'native' : 'web') !== this.surface ||
      this.env.disposed() ||
      this.env.source() !== this.original.source_url ||
      this.env.source() !== getSupabaseUrl() ||
      this.repo.knownViews()?.ids !== this.ids ||
      this.repo.getLayer(this.original.command.scope.trip_id) !== 'published' ||
      (useTripStore.getState().trip?.id !== this.native &&
        !(this.deps.cold && this.deps.expected && useTripStore.getState().trip === null))
    )
      throw expenseFxFailure();
  }
  private localOwner() {
    return { ...this.owner, assertCurrent: () => this.check() };
  }
  private async exact() {
    this.check();
    if (this.uploadBinding) await assertExpenseUploadBinding(this.owner.db, this.uploadBinding, this.native);
    const before = await expenseFxArchiveSnapshot(this.localOwner()),
      archive = expenseFxArchivedOriginal(before, this.original, this.native),
      live = await expenseFxQueue.inspect(this.localOwner(), this.original, this.native),
      row = live ?? archive?.row;
    this.check();
    if (
      !row ||
      row.status === 'syncing' ||
      (this.expected && !same(row, this.expected)) ||
      (this.archived && !same(archive, this.archived)) ||
      (live && archive && !same(live, archive.row))
    )
      throw expenseFxFailure();
    this.expected = live;
    this.archived = archive;
    return { before, row, live, archive };
  }
  private async noOtherWork() {
    const uploads = await openTripFileUploadStore(this.repo, this.original.command.scope.trip_id);
    this.check();
    if (!this.uploadBinding && this.activeScope) {
      this.uploadBinding = await readExpenseFxUploadCommandBinding(this.repo, this.original, this.activeScope, () =>
        this.check()
      );
    }
    if (this.uploadBinding) await assertExpenseUploadBinding(this.owner.db, this.uploadBinding, this.native);
    else await uploads.assertSettled();
    this.check();
    const rows = await this.owner.db.mutationQueue.toArray(),
      domains = originalCommandDomains(await this.owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
    this.check();
    if (
      !domains ||
      Object.values(domains)
        .flat()
        .some(
          (e) =>
            e.id !== this.original.command.operation_id &&
            e.state === 'pending' &&
            creationAffects(e.row, this.original.command.scope.trip_id, this.native)
        ) ||
      rows.some(
        (r) =>
          r.id !== this.original.command.operation_id &&
          creationAffects(r, this.original.command.scope.trip_id, this.native)
      ) ||
      (await this.owner.db.importFiles.count())
    )
      throw expenseFxFailure();
    this.check();
  }
  private admission(raw: Access) {
    const p = this.original;
    let prepared: RetainedExpenseFx;
    if (p.format === 'family.expense-fx-intent.v1') {
      const a = parseExpenseFxApiAccess(raw, parseExpenseFxContext);
      prepared = this.author.prepare(a, { operation_id: p.command.operation_id, publication: p.command.publication });
    } else if (p.format === 'family.expense-fx-delete-intent.v1') {
      const a = parseExpenseFxApiAccess(raw, parseExpenseFxDeleteContext);
      prepared = this.deletion.prepare(a, { operation_id: p.command.operation_id, publication: p.command.publication });
    } else {
      const del = p.format === 'family.expense-fx-delete-review-intent.v1';
      const a = parseExpenseFxApiAccess(raw, (v) => parseExpenseFxProposal(v, del));
      prepared = (del ? this.deleteReviewer : this.reviewer).prepare(a, {
        operation_id: p.command.operation_id,
        accept: p.command.accept,
        note: p.command.note,
      });
    }
    if (!same(prepared, p) || !raw.admission.commands || this.surface !== 'web') throw expenseFxFailure();
    return raw;
  }
  private async outcome(cancel: boolean) {
    const p = this.original;
    if (p.format === 'family.expense-fx-intent.v1') return this.author.outcome(p, cancel);
    if (p.format === 'family.expense-fx-delete-intent.v1') return this.deletion.outcome(p, cancel);
    return (p.format === 'family.expense-fx-delete-review-intent.v1' ? this.deleteReviewer : this.reviewer).outcome(
      p,
      cancel
    );
  }
  private async observeOutcome(cancel: boolean) {
    await this.fence();
    let result: Outcome;
    try {
      result = await this.outcome(cancel);
    } finally {
      await this.fence();
    }
    await this.exact();
    const checked = checkedExpenseFxResult(result, this.original);
    if (this.archived) checkedExpenseFxArchiveTransition(this.archived, checked);
    return checked;
  }
  private async execute() {
    await this.fence(true);
    const local = await this.exact(),
      expected = local.live;
    if (!expected || local.archive) throw expenseFxFailure();
    try {
      await this.noOtherWork();
      const p = this.original;
      let result: Outcome;
      if (p.format === 'family.expense-fx-intent.v1') {
        const context = this.admission(
          await this.author.context({
            trip_id: p.command.scope.trip_id,
            expense_id: p.command.expense_id,
            desired: p.command.context.desired,
            selection: p.command.context.selection,
            file_ids: p.command.context.receipt_files.map((f) => f.file_id),
          })
        ) as ExpenseFxApiAccess<ExpenseFxContext>;
        await this.fence(true);
        await this.exact();
        await this.noOtherWork();
        const ack = await this.author.save(p, context);
        result = {
          format: 'family.expense-fx-outcome.v1',
          current_scope: await this.fence(true),
          operation_id: p.command.operation_id,
          expense_id: p.command.expense_id,
          status: ack.status,
          acknowledgement: ack,
        };
      } else if (p.format === 'family.expense-fx-delete-intent.v1') {
        const context = this.admission(
          await this.deletion.context(p.command.scope.trip_id, p.command.expense_id)
        ) as ExpenseFxApiAccess<ExpenseFxDeleteContext>;
        await this.fence(true);
        await this.exact();
        await this.noOtherWork();
        const ack = await this.deletion.save(p, context);
        result = {
          format: 'family.expense-fx-delete-outcome.v1',
          current_scope: await this.fence(true),
          operation_id: p.command.operation_id,
          expense_id: p.command.expense_id,
          status: ack.status,
          acknowledgement: ack,
        };
      } else {
        const del = p.format === 'family.expense-fx-delete-review-intent.v1',
          reviewer = del ? this.deleteReviewer : this.reviewer;
        const detail = this.admission(
          await reviewer.detail(p.command.scope.trip_id, p.command.proposal_id)
        ) as ExpenseFxApiAccess<ExpenseFxProposal>;
        await this.fence(true);
        await this.exact();
        await this.noOtherWork();
        const ack = await reviewer.review(p, detail);
        result = {
          format: del ? 'family.expense-fx-delete-review-outcome.v1' : 'family.expense-fx-review-outcome.v1',
          current_scope: await this.fence(true),
          operation_id: p.command.operation_id,
          proposal_id: p.command.proposal_id,
          status: 'committed',
          acknowledgement: ack,
        };
      }
      await this.exact();
      return checkedExpenseFxResult(result, p);
    } catch (error) {
      await this.fence(true);
      await this.exact();
      const next = await expenseFxQueue.park(this.localOwner(), this.original, this.native, error, expected);
      if (next) this.expected = next;
      throw error;
    }
  }
  private checkedSnapshot(raw: unknown, outcome: Outcome) {
    if (!this.activeScope) throw expenseFxFailure();
    return checkedExpenseFxCurrent(raw, outcome, this.original, this.activeScope);
  }
  private async finish(raw: Outcome): Promise<ExpenseFxCommandResult> {
    const outcome = checkedExpenseFxResult(raw, this.original);
    if (outcome.status === 'unknown') return { status: 'unknown', outcome };
    await this.fence();
    let local = await this.exact();
    await this.noOtherWork();
    if (local.archive?.state === 'pending' && outcome.status === 'proposed') {
      this.archived = await preserveExpenseFxDecision(this.localOwner(), local.before, local.row, outcome);
      this.expected = undefined;
      throw new FamilyApiError(
        503,
        'expense_fx_cancellation_pending',
        'The original FX expense withdrawal is still pending.'
      );
    }
    const trip = this.original.command.scope.trip_id;
    this.repo.invalidate(trip);
    const revision = this.repo.captureContext(trip);
    let rawCurrent: unknown;
    try {
      rawCurrent = await withFamilyOperationContext({ assertCurrent: () => this.check() }, () =>
        this.deps.readCurrent()
      );
    } finally {
      await this.fence();
      revision.assertCurrent();
    }
    const current = this.checkedSnapshot(rawCurrent, outcome);
    if (!this.env.prepareCurrent)
      throw new FamilyApiError(
        503,
        'expense_fx_refresh_required',
        'Complete current Trip publication is required. The FX expense original remains retained.'
      );
    local = await this.exact();
    const lease = await createConfirmedExpenseFxReadGuard(
      this.owner,
      { uuid: trip, native: this.native, blockImports: true },
      local.live,
      expenseFxFailure,
      {
        original: this.original,
        outcome,
        journal: local.archive,
        ...(this.uploadBinding ? { selection: this.uploadBinding } : {}),
      }
    );
    let prepared: OriginalStayPreparedRefresh | undefined;
    try {
      prepared = await this.env.prepareCurrent(current, outcome, lease.guard);
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      lease.guard.assertExpenseUploadPublication();
      const publication = prepared;
      await lease.guard.commit(() => {
        this.check();
        if (publication.publish() !== undefined) throw expenseFxFailure();
        this.check();
      });
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      const exact = await this.exact();
      this.archived = await preserveExpenseFxDecision(
        this.localOwner(),
        exact.before,
        exact.row,
        outcome,
        this.uploadBinding ?? undefined
      );
      if (this.uploadBinding && this.activeScope) {
        this.uploadBinding = await readExpenseFxUploadCommandBinding(this.repo, this.original, this.activeScope, () =>
          this.check()
        );
      }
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
    const before = await expenseFxArchiveSnapshot(this.localOwner()),
      archive = expenseFxArchivedOriginal(before, this.original, this.native),
      live = await expenseFxQueue.inspect(this.localOwner(), this.original, this.native);
    this.check();
    if (this.archived && !same(this.archived, archive)) throw expenseFxFailure();
    this.archived = archive;
    const had = this.retained || !!live || !!archive;
    if (!live && !archive) {
      if (this.retained) throw expenseFxFailure();
      if (kind === 'inspect' || kind === 'cancel') {
        if (!this.deps.recoverAuthor) return undefined;
        const recovered = parseRetainedExpenseFx(await this.deps.recoverAuthor());
        if (!same(recovered, this.original) || 'proposal' in recovered || recovered.command.publication !== 'propose')
          throw expenseFxFailure();
      } else {
        if (!this.deps.observed || this.deps.recoverAuthor) throw expenseFxFailure();
        this.admission(this.deps.observed);
      }
      await this.env.beforeRetain?.();
      await this.fence(kind === 'submit' || kind === 'retry');
      await this.noOtherWork();
      await expenseFxQueue.retain(this.localOwner(), this.original, this.native);
      this.retained = true;
    }
    return had;
  }
  private async action(kind: Action): Promise<ExpenseFxCommandResult> {
    if (this.deps.recoverAuthor && (kind === 'submit' || kind === 'retry')) throw expenseFxFailure();
    await this.fence(kind === 'submit' || kind === 'retry');
    const release = await acquireQueueLock(this.owner, 'exclusive', true);
    try {
      await this.fence(kind === 'submit' || kind === 'retry');
      const had = await this.prepareOriginal(kind);
      if (had === undefined) return { status: 'none' };
      await this.exact();
      if (!release || isEffectivelyOffline())
        throw new FamilyApiError(503, 'expense_fx_queued', 'Reconnect to check the retained FX expense original.');
      if (kind === 'cancel' && (!this.archived || ['pending', 'proposed'].includes(this.archived.state))) {
        const local = await this.exact();
        this.archived = await preserveExpenseFxDecision(this.localOwner(), local.before, local.row, null);
      }
      let outcome = await this.observeOutcome(kind === 'cancel');
      if (outcome.status === 'unknown' && this.archived && kind === 'retry') throw expenseFxFailure();
      if (outcome.status === 'unknown' && !this.archived && (kind === 'retry' || (kind === 'submit' && !had)))
        outcome = await this.execute();
      return await this.finish(outcome);
    } finally {
      release?.();
    }
  }
  private run(kind: Action) {
    if (this.flight) return this.flight.kind === kind ? this.flight.promise : Promise.reject(expenseFxFailure());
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
    return typeof cancel === 'boolean' ? this.run(cancel ? 'cancel' : 'inspect') : Promise.reject(expenseFxFailure());
  }
}
