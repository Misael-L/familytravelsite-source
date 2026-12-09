import { parseExpenseBundleOutcome, parseExpenseBundleReviewOutcome } from '@family/backend/lib/costs/expenseBundle';
import {
  createExpenseBundleCommandClient,
  createExpenseBundleReviewClient,
} from '@family/backend/lib/costs/expenseBundleClient';
import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  createExpenseBundleRpc,
  expenseBundleCommandPort,
  expenseBundleReviewPort,
  type ExpenseBundleRpc,
} from '@family/backend/supabase/expenseBundleRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains } from '../../db/originalCommandArchive';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import {
  checkedExpenseBundleArchiveTransition,
  expenseBundleArchiveSnapshot,
  expenseBundleArchivedOriginal,
  preserveExpenseBundleDecision,
} from './expenseBundleArchive';
import {
  expenseBundleFailure,
  expenseBundleQueue,
  parseRetainedExpenseBundle,
  type RetainedExpenseBundle,
} from './expenseBundleOriginal';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
type ExpenseBundleOutcome = ReturnType<typeof parseExpenseBundleOutcome>;
type ExpenseBundleReviewOutcome = ReturnType<typeof parseExpenseBundleReviewOutcome>;
export { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';

type Environment = { source: () => string; disposed: () => boolean; cold?: boolean };
type Dependencies = { call?: ExpenseBundleRpc; auth?: typeof stayAuthIdentity; expected: QueuedMutation };
type Result = {
  status: ExpenseBundleOutcome['status'] | ExpenseBundleReviewOutcome['status'];
  outcome: ExpenseBundleOutcome | ExpenseBundleReviewOutcome;
  read_current_required: true;
  cancellation_pending: boolean;
};

/** Recovery inspects or explicitly cancels an already retained original. It has no send, publish or file-delete path. */
export class ExpenseBundleRecoverySession {
  private original: RetainedExpenseBundle;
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
    original: RetainedExpenseBundle,
    private deps: Dependencies
  ) {
    this.original = parseRetainedExpenseBundle(original);
    this.context = repo.captureContext(this.original.command.scope.trip_id, { revision: false });
    const ids = repo.knownViews()?.ids;
    if (!ids) throw expenseBundleFailure();
    this.ids = ids;
    this.native = ids.register('trip', this.original.command.scope.trip_id);
    this.expected = structuredClone(deps.expected);
    if (!expenseBundleQueue.matches(this.expected, this.original, this.native)) throw expenseBundleFailure();
    const checkFence = createStayCommandFence(
      this.original.command.scope,
      repo,
      deps.auth ?? stayAuthIdentity,
      () => this.check(),
      expenseBundleFailure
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
      !expenseBundleRecoveryQualificationEnabled() ||
      this.env.disposed() ||
      this.env.source() !== this.original.source_url ||
      this.env.source() !== getSupabaseUrl() ||
      this.repo.knownViews()?.ids !== this.ids ||
      this.repo.getLayer(this.original.command.scope.trip_id) !== 'published' ||
      (selected !== this.native && !(this.env.cold && useTripStore.getState().trip === null))
    )
      throw expenseBundleFailure();
  }
  private fencedOwner() {
    return { ...this.owner, assertCurrent: () => this.check() };
  }
  private async exact() {
    this.check();
    const before = await expenseBundleArchiveSnapshot(this.fencedOwner()),
      p = this.original,
      archived = expenseBundleArchivedOriginal(before, p, this.native),
      live = before.rows.find((r) => r.id === p.command.operation_id),
      row = live ?? archived?.row;
    this.check();
    if (
      !row ||
      !same(row, this.expected) ||
      (live && archived && !same(live, archived.row)) ||
      !expenseBundleQueue.matches(row, p, this.native) ||
      row.status === 'syncing'
    )
      throw expenseBundleFailure();
    const pending = Object.values(originalCommandDomains(before.meta) ?? {}).flat();
    if (
      before.rows.some((r) => r.id !== row.id && creationAffects(r, p.command.scope.trip_id, this.native)) ||
      pending.some(
        (e) => e.id !== row.id && e.state === 'pending' && creationAffects(e.row, p.command.scope.trip_id, this.native)
      )
    )
      throw expenseBundleFailure();
    return { before, row, archived };
  }
  private async action(cancel: boolean): Promise<Result> {
    await this.fence();
    const release = await acquireQueueLock(this.owner, 'exclusive', true);
    try {
      await this.fence();
      if (!release || isEffectivelyOffline()) throw expenseBundleFailure();
      let local = await this.exact();
      if (cancel && (!local.archived || ['pending', 'proposed'].includes(local.archived.state))) {
        await preserveExpenseBundleDecision(this.fencedOwner(), local.before, local.row, null);
        await this.fence();
        local = await this.exact();
      }
      const scope = this.activeScope;
      if (!scope) throw expenseBundleFailure();
      const rpc = this.deps.call ?? createExpenseBundleRpc({ user_id: scope.user_id, session_id: scope.session_id });
      const call: ExpenseBundleRpc = (name, args) =>
        withFamilyOperationContext({ assertCurrent: () => this.check() }, () => rpc(name, args));
      const owner = {
        source: this.env.source,
        scope: (_trip: string) => {
          if (!this.activeScope) throw expenseBundleFailure();
          return this.activeScope;
        },
        assertCurrent: () => this.check(),
        surface: 'web' as const,
      };
      let outcome: ExpenseBundleOutcome | ExpenseBundleReviewOutcome;
      try {
        outcome =
          this.original.format === 'family.expense-bundle-intent.v1'
            ? await createExpenseBundleCommandClient(expenseBundleCommandPort(call), owner).outcome(
                this.original,
                cancel
              )
            : await createExpenseBundleReviewClient(expenseBundleReviewPort(call), owner).outcome(
                this.original,
                cancel
              );
      } finally {
        await this.fence();
      }
      this.check();
      if (local.archived) checkedExpenseBundleArchiveTransition(local.archived, outcome);
      if (outcome.status !== 'unknown') {
        await preserveExpenseBundleDecision(this.fencedOwner(), local.before, local.row, outcome);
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
    if (typeof cancel !== 'boolean') return Promise.reject(expenseBundleFailure());
    if (this.flight)
      return this.flight.cancel === cancel ? this.flight.promise : Promise.reject(expenseBundleFailure());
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
