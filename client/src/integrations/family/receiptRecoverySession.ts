import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  createReceiptCommandClient,
  createReceiptReviewClient,
  type ReceiptOutcome,
  type ReceiptReviewOutcome,
} from '@family/backend/lib/costs/receiptCommands';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import {
  createReceiptRpc,
  receiptCommandPort,
  receiptReviewPort,
  type ReceiptRpc,
} from '@family/backend/supabase/receiptRpc';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { receiptRecoveryQualificationEnabled } from './expenseReadQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import {
  checkedReceiptArchiveTransition,
  preserveReceiptDecision,
  receiptArchiveSnapshot,
  receiptArchivedOriginal,
} from './receiptArchive';
import { parseRetainedReceipt, receiptFailure, receiptQueue, type RetainedReceipt } from './receiptOriginal';
import type { FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
export { receiptRecoveryQualificationEnabled } from './expenseReadQualification';

type Environment = { source: () => string; disposed: () => boolean; cold?: boolean };
type Dependencies = { call?: ReceiptRpc; auth?: typeof stayAuthIdentity; expected: QueuedMutation };
type Result = {
  status: ReceiptOutcome['status'] | ReceiptReviewOutcome['status'];
  outcome: ReceiptOutcome | ReceiptReviewOutcome;
  read_current_required: true;
  cancellation_pending: boolean;
};

/** Recovery inspects or explicitly cancels an already retained original. It has no send, publish or file-delete path. */
export class ReceiptRecoverySession {
  private original: RetainedReceipt;
  private owner = captureWriteSession();
  private context;
  private ids;
  private native: number;
  private expected: QueuedMutation;
  private activeScope: ExpenseScope | null = null;
  private fence;
  private flight: { cancel: boolean; promise: Promise<Result> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: Environment,
    original: RetainedReceipt,
    private deps: Dependencies
  ) {
    this.original = parseRetainedReceipt(original);
    this.context = repo.captureContext(this.original.command.scope.trip_id, { revision: false });
    const ids = repo.knownViews()?.ids;
    if (!ids) throw receiptFailure();
    this.ids = ids;
    this.native = ids.register('trip', this.original.command.scope.trip_id);
    this.expected = structuredClone(deps.expected);
    if (!receiptQueue.matches(this.expected, this.original, this.native)) throw receiptFailure();
    const checkFence = createStayCommandFence(
      this.original.command.scope,
      repo,
      deps.auth ?? stayAuthIdentity,
      () => this.check(),
      receiptFailure
    );
    this.fence = async () => {
      this.activeScope = await checkFence();
      return this.activeScope;
    };
    this.check();
  }
  private check() {
    this.owner.assertCurrent();
    this.context.assertCurrent();
    const selected = useTripStore.getState().trip?.id;
    if (
      !receiptRecoveryQualificationEnabled() ||
      this.env.disposed() ||
      this.env.source() !== this.original.source_url ||
      this.env.source() !== getSupabaseUrl() ||
      this.repo.knownViews()?.ids !== this.ids ||
      this.repo.getLayer(this.original.command.scope.trip_id) !== 'published' ||
      (selected !== this.native && !(this.env.cold && useTripStore.getState().trip === null))
    )
      throw receiptFailure();
  }
  private fencedOwner() {
    return { ...this.owner, assertCurrent: () => this.check() };
  }
  private async exact() {
    this.check();
    const before = await receiptArchiveSnapshot(this.fencedOwner()),
      p = this.original,
      archived = receiptArchivedOriginal(before, p, this.native),
      live = before.rows.find((r) => r.id === p.command.operation_id),
      row = live ?? archived?.row;
    this.check();
    if (
      !row ||
      !same(row, this.expected) ||
      (live && archived && !same(live, archived.row)) ||
      !receiptQueue.matches(row, p, this.native) ||
      row.status === 'syncing'
    )
      throw receiptFailure();
    const pending = Object.values(originalCommandDomains(before.meta) ?? {}).flat();
    if (
      before.rows.some((r) => r.id !== row.id && creationAffects(r, p.command.scope.trip_id, this.native)) ||
      pending.some(
        (e) => e.id !== row.id && e.state === 'pending' && creationAffects(e.row, p.command.scope.trip_id, this.native)
      )
    )
      throw receiptFailure();
    return { before, row, archived };
  }
  private async action(cancel: boolean): Promise<Result> {
    await this.fence();
    const release = await acquireQueueLock(this.owner, 'exclusive', true);
    try {
      await this.fence();
      if (!release || isEffectivelyOffline()) throw receiptFailure();
      let local = await this.exact();
      if (cancel && (!local.archived || ['pending', 'proposed'].includes(local.archived.state))) {
        await preserveReceiptDecision(this.fencedOwner(), local.before, local.row, null);
        await this.fence();
        local = await this.exact();
      }
      const scope = this.activeScope;
      if (!scope) throw receiptFailure();
      const rpc = this.deps.call ?? createReceiptRpc({ user_id: scope.user_id, session_id: scope.session_id });
      const call: ReceiptRpc = (name, args) =>
        withFamilyOperationContext({ assertCurrent: () => this.check() }, () => rpc(name, args));
      const owner = {
        source: this.env.source,
        scope: (_trip: string) => {
          if (!this.activeScope) throw receiptFailure();
          return this.activeScope;
        },
        assertCurrent: () => this.check(),
        surface: 'web' as const,
      };
      let outcome: ReceiptOutcome | ReceiptReviewOutcome;
      try {
        outcome =
          this.original.format === 'family.expense-receipt-intent.v1'
            ? await createReceiptCommandClient(receiptCommandPort(call), owner).outcome(this.original, cancel)
            : await createReceiptReviewClient(receiptReviewPort(call), owner).outcome(this.original, cancel);
      } finally {
        await this.fence();
      }
      this.check();
      if (local.archived) checkedReceiptArchiveTransition(local.archived, outcome);
      if (outcome.status !== 'unknown') {
        await preserveReceiptDecision(this.fencedOwner(), local.before, local.row, outcome);
        await this.fence();
      }
      const final = await this.exact();
      return {
        status: outcome.status,
        outcome,
        read_current_required: true,
        cancellation_pending: final.archived?.state === 'pending',
      };
    } finally {
      release?.();
    }
  }
  reconcile(cancel = false) {
    if (typeof cancel !== 'boolean') return Promise.reject(receiptFailure());
    if (this.flight) return this.flight.cancel === cancel ? this.flight.promise : Promise.reject(receiptFailure());
    const promise = Promise.resolve().then(() => this.action(cancel)),
      slot = { cancel, promise };
    this.flight = slot;
    const done = () => {
      if (this.flight === slot) this.flight = null;
    };
    void promise.then(done, done);
    return promise;
  }
}
