import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { createPaymentClient } from '@family/backend/lib/costs/paymentCommand';
import { createPaymentGovernanceClient } from '@family/backend/lib/costs/paymentGovernance';
import { createSettlementBatchClient } from '@family/backend/lib/costs/settlementBatch';
import { createSettlementGovernanceClient } from '@family/backend/lib/costs/settlementGovernance';
import type { SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import {
  paymentCommandPort,
  paymentGovernancePort,
  settlementBatchPort,
  settlementGovernancePort,
  type ExpenseFxRpc,
} from '@family/backend/supabase/expenseFxRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { originalCommandDomains, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { FamilyApiError } from './errors';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import {
  checkedPaymentArchiveTransition,
  paymentArchiveSnapshot,
  paymentArchivedOriginal,
  preservePaymentDecision,
} from './paymentArchive';
import { checkedPaymentCurrent } from './paymentCurrent';
import {
  checkedPaymentResult,
  parseRetainedPayment,
  paymentOriginalQueue,
  paymentRecoveryFailure,
  type RetainedPayment,
} from './paymentOriginal';
import { paymentRecoveryQualificationEnabled, paymentRetryQualificationEnabled } from './paymentQualification';
import { createConfirmedPaymentReadGuard, type PlannerReadGuard } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';
import { openTripFileUploadStore } from './tripFileUploadStore';
type Outcome = ReturnType<typeof checkedPaymentResult>;
type Action = 'inspect' | 'retry' | 'cancel';
export type PaymentRecoveryEnvironment = {
  source: () => string;
  disposed: () => boolean;
  prepareCurrent?: (
    current: SettlementSnapshot,
    outcome: Outcome,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
};
export type PaymentRecoveryDependencies = {
  call: ExpenseFxRpc;
  auth?: typeof stayAuthIdentity;
  expected: QueuedMutation;
  readCurrent: () => Promise<unknown>;
};
export type PaymentRecoveryResult = { status: Outcome['status']; outcome: Outcome; snapshot?: SettlementSnapshot };
/** Recovery of an already retained original only. Construction/startup never submits, rebuilds or reprices a payment. */
export class PaymentRecoverySession {
  private readonly original: RetainedPayment;
  private readonly owner = captureWriteSession();
  private readonly context;
  private readonly ids;
  private readonly native: number;
  private readonly surface = isNativeApp() ? ('native' as const) : ('web' as const);
  private readonly fence;
  private readonly client;
  private activeScope: ExpenseScope | null = null;
  private expected: QueuedMutation | undefined;
  private archived: OriginalCommandEntry | undefined;
  private flight: { kind: Action; promise: Promise<PaymentRecoveryResult> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: PaymentRecoveryEnvironment,
    original: RetainedPayment,
    private deps: PaymentRecoveryDependencies
  ) {
    this.original = parseRetainedPayment(original);
    this.context = repo.captureContext(this.original.command.scope.trip_id, { revision: false });
    const ids = repo.knownViews()?.ids;
    if (!ids) throw paymentRecoveryFailure();
    this.ids = ids;
    this.native = ids.register('trip', this.original.command.scope.trip_id);
    if (!paymentOriginalQueue.matches(deps.expected, this.original, this.native)) throw paymentRecoveryFailure();
    this.expected = structuredClone(deps.expected);
    const fence = createStayCommandFence(
      this.original.command.scope,
      repo,
      deps.auth ?? stayAuthIdentity,
      () => this.check(),
      paymentRecoveryFailure
    );
    this.fence = async (write = false) => {
      this.activeScope = await fence(write);
      return this.activeScope;
    };
    const call: ExpenseFxRpc = (name, args) =>
      withFamilyOperationContext({ assertCurrent: () => this.check() }, () => deps.call(name, args));
    const owner = {
      source: env.source,
      scope: (_trip: string) => {
        if (!this.activeScope) throw paymentRecoveryFailure();
        return this.activeScope;
      },
      assertCurrent: () => this.check(),
      surface: this.surface,
    };
    switch (this.original.format) {
      case 'family.payment-original.v1':
        this.client = createPaymentClient(paymentCommandPort(call), owner);
        break;
      case 'family.settlement-batch-original.v1':
        this.client = createSettlementBatchClient(settlementBatchPort(call), owner);
        break;
      case 'family.payment-governance-original.v1':
        this.client = createPaymentGovernanceClient(paymentGovernancePort(call), owner);
        break;
      case 'family.settlement-governance-original.v1':
        this.client = createSettlementGovernanceClient(settlementGovernancePort(call), owner);
        break;
    }
    this.check();
  }
  private check() {
    this.owner.assertCurrent();
    this.context.assertCurrent();
    const trip = useTripStore.getState().trip;
    if (
      !paymentRecoveryQualificationEnabled() ||
      this.env.disposed() ||
      this.env.source() !== this.original.source_url ||
      this.env.source() !== getSupabaseUrl() ||
      (isNativeApp() ? 'native' : 'web') !== this.surface ||
      this.repo.knownViews()?.ids !== this.ids ||
      this.repo.getLayer(this.original.command.scope.trip_id) !== 'published' ||
      (trip !== null && trip?.id !== this.native)
    )
      throw paymentRecoveryFailure();
  }
  private localOwner() {
    return { ...this.owner, assertCurrent: () => this.check() };
  }
  private async exact() {
    const before = await paymentArchiveSnapshot(this.localOwner()),
      archive = paymentArchivedOriginal(before, this.original, this.native),
      live = await paymentOriginalQueue.inspect(this.localOwner(), this.original, this.native),
      row = live ?? archive?.row;
    this.check();
    if (
      !row ||
      row.status === 'syncing' ||
      (this.expected && !same(row, this.expected)) ||
      (this.archived && !same(archive, this.archived)) ||
      (live && archive && !same(live, archive.row))
    )
      throw paymentRecoveryFailure();
    this.expected = live;
    this.archived = archive;
    return { before, row, live, archive };
  }
  private async noOtherWork() {
    const store = await openTripFileUploadStore(this.repo, this.original.command.scope.trip_id);
    this.check();
    await store.assertSettled();
    this.check();
    const before = await paymentArchiveSnapshot(this.localOwner()),
      domains = originalCommandDomains(before.meta);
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
      before.rows.some(
        (r) =>
          r.id !== this.original.command.operation_id &&
          creationAffects(r, this.original.command.scope.trip_id, this.native)
      ) ||
      (await this.owner.db.importFiles.count())
    )
      throw paymentRecoveryFailure();
    this.check();
  }
  private async inspectOutcome(cancel: boolean) {
    await this.fence();
    let raw: unknown;
    try {
      raw = await this.client.inspect(this.original, cancel);
    } finally {
      await this.fence();
    }
    const local = await this.exact(),
      outcome = checkedPaymentResult(raw, this.original);
    if (local.archive && local.archive.state !== 'pending') checkedPaymentArchiveTransition(local.archive, outcome);
    return outcome;
  }
  private async dispatch() {
    if (this.surface !== 'web' || !paymentRetryQualificationEnabled()) throw paymentRecoveryFailure();
    await this.fence(true);
    const local = await this.exact();
    if (!local.live || local.archive) throw paymentRecoveryFailure();
    await this.noOtherWork();
    await this.fence(true);
    await this.exact();
    try {
      const ack = await this.client.dispatch(this.original),
        scope = await this.fence(true),
        p = this.original;
      await this.exact();
      return checkedPaymentResult(
        {
          format: p.format.replace('-original.v1', '-outcome.v1'),
          current_scope: scope,
          operation_id: p.command.operation_id,
          status: 'kind' in p.command && p.command.kind === 'propose' ? 'proposed' : 'committed',
          acknowledgement: ack,
          ...(p.format === 'family.payment-original.v1' ? { payment_id: p.command.payment_id } : {}),
          ...('kind' in p.command ? { kind: p.command.kind } : {}),
        },
        p
      );
    } catch (error) {
      await this.fence(true);
      await this.exact();
      const next = await paymentOriginalQueue.park(this.localOwner(), this.original, this.native, error, local.live);
      if (next) this.expected = next;
      throw error;
    }
  }
  private async finish(outcome: Outcome): Promise<PaymentRecoveryResult> {
    if (outcome.status === 'unknown') return { status: 'unknown', outcome };
    await this.fence();
    await this.noOtherWork();
    const trip = this.original.command.scope.trip_id;
    this.repo.invalidate(trip);
    const revision = this.repo.captureContext(trip);
    let raw: unknown;
    try {
      raw = await withFamilyOperationContext({ assertCurrent: () => this.check() }, this.deps.readCurrent);
    } finally {
      await this.fence();
      revision.assertCurrent();
    }
    if (!this.activeScope) throw paymentRecoveryFailure();
    const current = checkedPaymentCurrent(raw, outcome, this.original, this.activeScope);
    if (!this.env.prepareCurrent)
      throw new FamilyApiError(
        503,
        'payment_refresh_required',
        'Current Trip balances must be refreshed. The original payment request remains retained.'
      );
    let local = await this.exact();
    const lease = await createConfirmedPaymentReadGuard(
      this.localOwner(),
      { uuid: trip, native: this.native, blockImports: true },
      local.live,
      paymentRecoveryFailure,
      { original: this.original, outcome, journal: local.archive }
    );
    let prepared: OriginalStayPreparedRefresh | undefined;
    try {
      prepared = await this.env.prepareCurrent(current, outcome, lease.guard);
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      const publication = prepared;
      await lease.guard.commit(() => {
        this.check();
        if (publication.publish() !== undefined) throw paymentRecoveryFailure();
        this.check();
      });
      await this.fence();
      revision.assertCurrent();
      await this.exact();
      await this.noOtherWork();
      await lease.guard.check();
      local = await this.exact();
      this.archived = await preservePaymentDecision(this.localOwner(), local.before, local.row, outcome);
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
  private async action(kind: Action) {
    this.check();
    if (kind === 'retry' && (this.surface !== 'web' || !paymentRetryQualificationEnabled()))
      throw paymentRecoveryFailure();
    await this.fence(kind === 'retry');
    const release = await acquireQueueLock(this.localOwner(), 'exclusive', true);
    try {
      await this.fence(kind === 'retry');
      let local = await this.exact();
      if (!release || isEffectivelyOffline())
        throw new FamilyApiError(503, 'payment_offline', 'Reconnect to check the retained payment request.');
      await this.noOtherWork();
      if (kind === 'cancel' && (!local.archive || local.archive.state === 'pending')) {
        this.archived = await preservePaymentDecision(this.localOwner(), local.before, local.row, null);
        local = await this.exact();
      }
      let outcome = await this.inspectOutcome(kind === 'cancel' && local.archive?.state === 'pending');
      if (outcome.status === 'unknown' && kind === 'retry') {
        if (local.archive) throw paymentRecoveryFailure();
        outcome = await this.dispatch();
      }
      return await this.finish(outcome);
    } finally {
      release?.();
    }
  }
  private run(kind: Action) {
    if (this.flight) return this.flight.kind === kind ? this.flight.promise : Promise.reject(paymentRecoveryFailure());
    const promise = Promise.resolve().then(() => this.action(kind)),
      slot = { kind, promise };
    this.flight = slot;
    const done = () => {
      if (this.flight === slot) this.flight = null;
    };
    void promise.then(done, done);
    return promise;
  }
  retry() {
    return this.run('retry');
  }
  reconcile(cancel = false) {
    return typeof cancel === 'boolean'
      ? this.run(cancel ? 'cancel' : 'inspect')
      : Promise.reject(paymentRecoveryFailure());
  }
}
