import { parseExpenseBundleOutcome } from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import type { ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { parseExpenseFxOutcome } from '@family/backend/lib/costs/expenseFxCommand';
import { parseExpenseReviewOriginal } from '@family/backend/lib/costs/expenseReviewClient';
import Dexie from 'dexie';
import { BOOKING_CREATION_ARCHIVE_KEY, bookingCreationArchiveEntries } from '../../db/bookingCreationArchive';
import { CREATION_TERMINAL_ARCHIVE_KEY, hasPendingCreationTerminal } from '../../db/creationTerminalArchive';
import type { QueuedMutation, TrekOfflineDb } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandDomains,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureReadSession, type ReadSession } from '../../sync/readSession';
import { creationAffects } from './creationIntentQueue';
import { FamilyApiError } from './errors';
import { checkedExpenseBundleArchiveEntry, checkedExpenseBundleArchiveTransition } from './expenseBundleArchive';
import {
  checkedExpenseBundleResult,
  expenseBundleOriginalUrl,
  expenseBundleQueue,
  parseRetainedExpenseBundle,
} from './expenseBundleOriginal';
import { checkedExpenseArchiveEntry, checkedExpenseArchiveTransition } from './expenseCommandArchive';
import { checkedExpenseResult, expenseCommandQueue, expenseOriginalUrl } from './expenseCommandOriginal';
import { checkedExpenseFxArchiveEntry, checkedExpenseFxArchiveTransition } from './expenseFxArchive';
import {
  checkedExpenseFxResult,
  expenseFxOriginalDomain,
  expenseFxOriginalUrl,
  expenseFxQueue,
  parseRetainedExpenseFx,
} from './expenseFxOriginal';
import { checkedExpensePlanningDeleteEntry } from './expensePlanningDeleteJournal';
import { assertExpensePlanningDeleteOwner, expensePlanningDeleteDomain } from './expensePlanningDeleteOriginal';
import { checkedExpenseReviewArchiveEntry, checkedExpenseReviewArchiveTransition } from './expenseReviewArchive';
import { checkedExpenseReviewResult, expenseReviewOriginalUrl, expenseReviewQueue } from './expenseReviewOriginal';
import { assertExpenseUploadBinding } from './expenseUploadCommandBinding';
import { confirmExpenseUploadPublication } from './expenseUploadPublication';
import {
  bindExpenseFxUploadSelection,
  bindExpenseUploadSelection,
  expenseUploadMetadata,
  type ExpenseUploadBinding,
} from './expenseUploadSelectionContract';
import { hasPendingExpenseUploadSelection, withdrawnExpenseUploadIds } from './expenseUploadSelectionState';
import { fileCommandQueue, fileOriginal, fileOriginalUrl } from './fileCommandOriginal';
import { bindFileReceipt } from './fileCommandV2Contract';
import { bindFileSelectionReceipt } from './fileSelectionContract';
import { fileSelectionOriginal, fileSelectionOriginalUrl, fileSelectionQueue } from './fileSelectionOriginal';
import { governanceCommand, governanceReceipt } from './governanceContract';
import { sameOriginalStayRow, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
import { checkedPaymentArchiveEntry, checkedPaymentArchiveTransition } from './paymentArchive';
import {
  checkedPaymentResult,
  parseRetainedPayment,
  paymentOriginalDomain,
  paymentOriginalQueue,
  paymentOriginalUrl,
} from './paymentOriginal';
import { checkedReceiptArchiveEntry, checkedReceiptArchiveTransition } from './receiptArchive';
import { checkedReceiptResult, parseRetainedReceipt, receiptOriginalUrl, receiptQueue } from './receiptOriginal';
import type { FamilyFrontendRepository } from './repository';

/** Capture the original account and Trip before issuing a canonical task or packing read. */
export async function preparePlannerReadScope(
  repo: FamilyFrontendRepository,
  value: number | string,
  {
    disposed,
    source,
    signal,
    kind,
  }: { disposed: () => boolean; source: () => string; signal?: AbortSignal; kind: 'task' | 'packing' }
) {
  const owner = captureReadSession();
  const original = repo.captureContext(undefined, { revision: false });
  const origin = source();
  const check = () => {
    owner.assertCurrent();
    original.assertCurrent();
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (disposed() || source() !== origin)
      throw new FamilyApiError(409, `${kind}_view_changed`, `The original ${kind} read session ended.`);
  };
  check();
  if (isEffectivelyOffline())
    throw new FamilyApiError(
      503,
      `${kind}_view_offline`,
      kind === 'task' ? 'A canonical task read needs a connection.' : 'Reconnect to read canonical packing.'
    );
  const session = await repo.session();
  check();
  const trip = await repo.tripUuid(value);
  check();
  const { ids } = await repo.views();
  check();
  const context = repo.captureContext(trip);
  const layer = repo.getLayer(trip);
  const fence = async () => {
    check();
    context.assertCurrent();
    const current = await repo.session();
    check();
    context.assertCurrent();
    if (
      current.userId !== session.userId ||
      current.personId !== session.personId ||
      current.familyId !== session.familyId ||
      repo.knownViews()?.ids !== ids ||
      repo.getLayer(trip) !== layer
    )
      throw new FamilyApiError(409, `${kind}_view_changed`, `The original ${kind} context changed.`);
  };
  return { owner, session, trip, ids, fence };
}

const rowTables = [
  'days',
  'places',
  'packingItems',
  'todoItems',
  'budgetItems',
  'reservations',
  'tripFiles',
  'accommodations',
] as const;
type Trip = { uuid: string; native: number; blockImports?: boolean; blockUploads?: boolean };
type ReadOriginals = {
  retained?: QueuedMutation;
  expenseJournal?: OriginalCommandEntry;
  expenseReviewJournal?: OriginalCommandEntry;
  receiptJournal?: OriginalCommandEntry;
  expenseBundleJournal?: OriginalCommandEntry;
  expenseFxJournal?: OriginalCommandEntry;
  planningDeleteJournal?: OriginalCommandEntry;
  paymentJournal?: OriginalCommandEntry;
  expenseUploads?: { selection: ExpenseUploadBinding; scope: ExpenseScope; minimumRevision: number; outcome: string };
};
function tables(db: TrekOfflineDb, trip?: Trip) {
  return [
    db.mutationQueue,
    db.syncMeta,
    db.trips,
    db.tripMembers,
    ...rowTables.map((name) => db.table(name)),
    ...(trip?.blockImports ? [db.importFiles] : []),
    ...(trip?.blockUploads ? [db.familyFileUploads, db.familyExpenseUploads, db.familyExpenseUploadWithdrawals] : []),
  ];
}
async function fingerprint(
  db: TrekOfflineDb,
  trip: Trip,
  blocked: () => Error,
  exemptions: ReadOriginals = {}
): Promise<string> {
  const {
    retained,
    expenseJournal,
    expenseReviewJournal,
    receiptJournal,
    expenseBundleJournal,
    expenseFxJournal,
    planningDeleteJournal,
    paymentJournal,
  } = exemptions;
  const uploads = trip.blockUploads ? await db.familyFileUploads.where('tripId').equals(trip.uuid).toArray() : [];
  if (trip.blockUploads && exemptions.expenseUploads) {
    await assertExpenseUploadBinding(db, exemptions.expenseUploads.selection, trip.native);
  } else {
    const inactive = trip.blockUploads
      ? await withdrawnExpenseUploadIds(db, trip.uuid, trip.native)
      : new Set<string>();
    if (uploads.some((row) => row.state !== 'confirmed' && !inactive.has(row.id))) throw blocked();
    if (trip.blockUploads && (await hasPendingExpenseUploadSelection(db, trip.uuid, trip.native))) throw blocked();
  }
  const receiptDomain =
    receiptJournal && parseRetainedReceipt(receiptJournal.row.body).format === 'family.expense-receipt-intent.v1'
      ? 'receipt_commands'
      : 'receipt_reviews';
  const bundleDomain =
    expenseBundleJournal &&
    parseRetainedExpenseBundle(expenseBundleJournal.row.body).format === 'family.expense-bundle-intent.v1'
      ? 'expense_bundles'
      : 'expense_bundle_reviews';
  const fxDomain = expenseFxJournal
    ? expenseFxOriginalDomain(parseRetainedExpenseFx(expenseFxJournal.row.body))
    : undefined;
  const planningDeleteDomain = planningDeleteJournal
    ? expensePlanningDeleteDomain(checkedExpensePlanningDeleteEntry(planningDeleteJournal).original)
    : undefined;
  const paymentDomain = paymentJournal
    ? paymentOriginalDomain(parseRetainedPayment(paymentJournal.row.body))
    : undefined;
  if (trip.blockImports && (await db.importFiles.count())) throw blocked();
  if (hasPendingCreationTerminal(await db.syncMeta.get(CREATION_TERMINAL_ARCHIVE_KEY), trip.uuid)) throw blocked();
  const bookingDecisions = bookingCreationArchiveEntries(await db.syncMeta.get(BOOKING_CREATION_ARCHIVE_KEY));
  if (
    !bookingDecisions ||
    bookingDecisions.some((e) => e.state === 'pending' && creationAffects(e.row, trip.uuid, trip.native))
  )
    throw blocked();
  const originals = originalCommandDomains(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
  if (
    !originals ||
    (planningDeleteJournal &&
      (!planningDeleteDomain ||
        !originals[planningDeleteDomain].some((e) => sameOriginalStayRow(e, planningDeleteJournal)))) ||
    (expenseJournal && !originals.expense_commands.some((e) => sameOriginalStayRow(e, expenseJournal))) ||
    (expenseReviewJournal && !originals.expense_reviews.some((e) => sameOriginalStayRow(e, expenseReviewJournal))) ||
    (receiptJournal && !originals[receiptDomain].some((e) => sameOriginalStayRow(e, receiptJournal))) ||
    (expenseBundleJournal && !originals[bundleDomain].some((e) => sameOriginalStayRow(e, expenseBundleJournal))) ||
    (expenseFxJournal && (!fxDomain || !originals[fxDomain].some((e) => sameOriginalStayRow(e, expenseFxJournal)))) ||
    (paymentJournal &&
      (!paymentDomain || !originals[paymentDomain].some((e) => sameOriginalStayRow(e, paymentJournal)))) ||
    Object.entries(originals).some(([domain, entries]) =>
      entries.some(
        (e) =>
          e.state === 'pending' &&
          creationAffects(e.row, trip.uuid, trip.native) &&
          !(domain === 'expense_commands' && expenseJournal && sameOriginalStayRow(e, expenseJournal)) &&
          !(domain === receiptDomain && receiptJournal && sameOriginalStayRow(e, receiptJournal)) &&
          !(domain === bundleDomain && expenseBundleJournal && sameOriginalStayRow(e, expenseBundleJournal)) &&
          !(domain === 'expense_reviews' && expenseReviewJournal && sameOriginalStayRow(e, expenseReviewJournal)) &&
          !(domain === fxDomain && expenseFxJournal && sameOriginalStayRow(e, expenseFxJournal)) &&
          !(domain === paymentDomain && paymentJournal && sameOriginalStayRow(e, paymentJournal))
      )
    )
  )
    throw blocked();
  const rows = await db.mutationQueue.toArray();
  if (
    planningDeleteJournal &&
    (rows.some((r) => r.id === planningDeleteJournal.id) ||
      packingDependencyProtectedIds(rows).has(planningDeleteJournal.id))
  )
    throw blocked();
  if (
    retained &&
    !sameOriginalStayRow(
      rows.find((row) => row.id === retained.id),
      retained
    )
  )
    throw blocked();
  if (rows.some((row) => row.id !== retained?.id && creationAffects(row, trip.uuid, trip.native))) throw blocked();
  return JSON.stringify(
    await Promise.all([
      db.trips.get(trip.native),
      db.tripMembers.where('tripId').equals(trip.native).toArray(),
      ...rowTables.map((name) => db.table(name).where('trip_id').equals(trip.native).toArray()),
      ...(trip.blockUploads
        ? [
            uploads.map(expenseUploadMetadata),
            db.familyExpenseUploads.where('tripId').equals(trip.uuid).toArray(),
            db.familyExpenseUploadWithdrawals.where('tripId').equals(trip.uuid).toArray(),
          ]
        : []),
    ])
  );
}
/** One explicitly passed lease avoids nested shared-lock acquisition behind a waiting replay. */
export class PlannerReadGuard {
  private expenseUploadFilesConfirmed = false;
  confirmExpenseUploadFiles(raw: unknown, financial: unknown) {
    const confirmation = this.originals.expenseUploads;
    if (!confirmation) return;
    this.session.assertCurrent();
    confirmExpenseUploadPublication(confirmation.selection, raw, financial, confirmation);
    this.expenseUploadFilesConfirmed = true;
  }
  assertExpenseUploadPublication() {
    this.session.assertCurrent();
    if (this.originals.expenseUploads && !this.expenseUploadFilesConfirmed) throw this.blocked();
  }
  constructor(
    private session: ReadSession,
    private trip: Trip,
    private before: string,
    private blocked: () => Error,
    private originals: ReadOriginals = {}
  ) {}
  assertTrip(trip: Trip) {
    this.session.assertCurrent();
    if (trip.uuid !== this.trip.uuid || trip.native !== this.trip.native) throw this.blocked();
  }
  private async assertUnchanged() {
    this.session.assertCurrent();
    if ((await fingerprint(this.session.db, this.trip, this.blocked, this.originals)) !== this.before)
      throw this.blocked();
    this.session.assertCurrent();
  }
  check() {
    return this.session.db.transaction('r!', tables(this.session.db, this.trip), () => this.assertUnchanged());
  }
  /** Short local cache/publish work only. Never put HTTP/RPC or a user wait here. */
  commit<T>(work: () => Promise<T> | T): Promise<T> {
    return this.session.db.transaction('r!', tables(this.session.db, this.trip), async () => {
      await this.assertUnchanged();
      // Keep native queue/cache writers out until the separate scoped-cache
      // transaction commits. That transaction must use rw!, never join this one.
      const result = await Dexie.waitFor(Dexie.ignoreTransaction(() => Promise.resolve().then(work)));
      this.session.assertCurrent();
      return result;
    });
  }
}
export async function guardedPlannerRead<T>(
  session: ReadSession,
  trip: Trip,
  blocked: () => Error,
  work: (guard: PlannerReadGuard) => Promise<T>,
  inherited?: PlannerReadGuard
): Promise<T> {
  if (inherited) {
    session.assertCurrent();
    inherited.assertTrip(trip);
    await inherited.check();
    return work(inherited);
  }
  const release = await acquireQueueLock(session, 'shared', true);
  try {
    session.assertCurrent();
    if (!release && !isEffectivelyOffline()) throw blocked();
    const before = await session.db.transaction('r!', tables(session.db, trip), () =>
      fingerprint(session.db, trip, blocked)
    );
    const guard = new PlannerReadGuard(session, trip, before, blocked);
    const result = await work(guard);
    await guard.check();
    return result;
  } finally {
    release?.();
  }
}

/** Fresh payment admission owns the exclusive queue lock while checking and retaining; no network in this callback. */
export async function retainNewPaymentOriginal(
  session: ReturnType<typeof import('../../sync/writeSession').captureWriteSession>,
  trip: Trip,
  raw: import('./paymentOriginal').RetainedPayment,
  beforeRetain: () => Promise<void>
) {
  const blocked = () =>
      new FamilyApiError(409, 'payment_local_work', 'Resolve the original Trip work before recording a payment.'),
    release = await acquireQueueLock(session, 'exclusive', true),
    checkedTrip = { ...trip, blockUploads: true, blockImports: true };
  try {
    session.assertCurrent();
    if (!release || isEffectivelyOffline()) throw blocked();
    const before = await session.db.transaction('r!', tables(session.db, checkedTrip), () =>
        fingerprint(session.db, checkedTrip, blocked)
      ),
      guard = new PlannerReadGuard(session, checkedTrip, before, blocked);
    await beforeRetain();
    session.assertCurrent();
    await guard.check();
    await paymentOriginalQueue.retain(session, raw, trip.native);
    session.assertCurrent();
    const retained = await paymentOriginalQueue.inspect(session, raw, trip.native);
    if (!retained) throw blocked();
    return retained;
  } finally {
    release?.();
  }
}

/** Called only under the original stay session's exclusive queue lock. No nested lock or generic exemption. */
export async function createOriginalStayReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error
) {
  const retained = expected ? structuredClone(expected) : undefined;
  if (
    retained &&
    (retained.tripId !== trip.native ||
      retained.status === 'syncing' ||
      retained.method !== 'POST' ||
      retained.retentionPolicy !== 'family-original-v1' ||
      !retained.url.startsWith(`/trips/${trip.uuid}/family/native-stays/`))
  )
    throw blocked();
  return createRetainedReadGuard(session, trip, retained, blocked);
}
/** A separately checked file protocol; the native-stay exemption remains unchanged. */
export async function createConfirmedFileReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: { original: unknown; acknowledgement: unknown }
) {
  const p = fileOriginal.parse(confirmation.original);
  bindFileReceipt(confirmation.acknowledgement, p.command);
  const retained = expected ? structuredClone(expected) : undefined;
  if (
    p.command.scope.trip_id !== trip.uuid ||
    (retained &&
      (!fileCommandQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== fileOriginalUrl(p)))
  )
    throw blocked();
  return createRetainedReadGuard(session, trip, retained, blocked);
}
export async function createConfirmedSelectionReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: { original: unknown; acknowledgement: unknown }
) {
  const p = fileSelectionOriginal.parse(confirmation.original);
  bindFileSelectionReceipt(confirmation.acknowledgement, p.command);
  const retained = expected ? structuredClone(expected) : undefined;
  if (
    p.command.scope.trip_id !== trip.uuid ||
    (retained &&
      (!fileSelectionQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== fileSelectionOriginalUrl(p)))
  )
    throw blocked();
  return createRetainedReadGuard(session, trip, retained, blocked);
}
/** Only after this exact governance receipt was checked, under its exclusive queue lock. */
export async function createConfirmedGovernanceReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation,
  acknowledgement: unknown,
  blocked: () => Error
) {
  const retained = structuredClone(expected),
    command = governanceCommand.parse(retained.body),
    receipt = governanceReceipt.parse(acknowledgement);
  if (
    retained.tripId !== trip.native ||
    retained.id !== command.operation_id ||
    retained.status === 'syncing' ||
    retained.method !== 'POST' ||
    retained.retentionPolicy !== 'family-original-v1' ||
    command.scope.trip_id !== trip.uuid ||
    retained.url !== `/trips/${trip.uuid}/family/governance/commands` ||
    receipt.trip_id !== trip.uuid ||
    receipt.operation_id !== command.operation_id ||
    receipt.action !== command.action ||
    receipt.target_id !== command.target_id
  )
    throw blocked();
  return createRetainedReadGuard(session, trip, retained, blocked);
}
/** Expense acceptance has its own dialect, including proposals and terminal unknown cancellation. */
export async function createConfirmedExpenseReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: {
    original: unknown;
    outcome: unknown;
    journal?: OriginalCommandEntry;
    selection?: ExpenseUploadBinding;
  }
) {
  const p = parseExpenseOriginal(confirmation.original),
    o = checkedExpenseResult(confirmation.outcome, p);
  const retained = expected ? structuredClone(expected) : undefined;
  if (
    o.status === 'unknown' ||
    p.command.scope.trip_id !== trip.uuid ||
    (retained &&
      (!expenseCommandQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== expenseOriginalUrl(p)))
  )
    throw blocked();
  const journal = confirmation.journal ? structuredClone(confirmation.journal) : undefined;
  if (journal) {
    const entry = checkedExpenseArchiveEntry(journal);
    if (
      !sameOriginalStayRow(entry.original, p) ||
      journal.row.tripId !== trip.native ||
      journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
    )
      throw blocked();
    checkedExpenseArchiveTransition(journal, o);
  }
  return createRetainedReadGuard(session, trip, retained, blocked, { expenseJournal: journal });
}
/** Reviewer receipts keep their own dialect, including superseded and rejected business decisions. */
export async function createConfirmedExpenseReviewReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: {
    original: unknown;
    outcome: unknown;
    journal?: OriginalCommandEntry;
    selection?: ExpenseUploadBinding;
  }
) {
  const p = parseExpenseReviewOriginal(confirmation.original),
    o = checkedExpenseReviewResult(confirmation.outcome, p);
  const retained = expected ? structuredClone(expected) : undefined;
  if (
    o.status === 'unknown' ||
    p.command.scope.trip_id !== trip.uuid ||
    (retained &&
      (!expenseReviewQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== expenseReviewOriginalUrl(p)))
  )
    throw blocked();
  const journal = confirmation.journal ? structuredClone(confirmation.journal) : undefined;
  if (journal) {
    const entry = checkedExpenseReviewArchiveEntry(journal);
    if (
      !sameOriginalStayRow(entry.original, p) ||
      journal.row.tripId !== trip.native ||
      journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
    )
      throw blocked();
    checkedExpenseReviewArchiveTransition(journal, o);
  }
  return createRetainedReadGuard(session, trip, retained, blocked, { expenseReviewJournal: journal });
}
/** Only the exact checked receipt original/proof can cross the complete-current read barrier. */
export async function createConfirmedReceiptReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: {
    original: unknown;
    outcome: unknown;
    journal?: OriginalCommandEntry;
    selection?: ExpenseUploadBinding;
  }
) {
  const p = parseRetainedReceipt(confirmation.original),
    o = checkedReceiptResult(confirmation.outcome, p),
    retained = expected ? structuredClone(expected) : undefined;
  if (
    o.status === 'unknown' ||
    p.command.scope.trip_id !== trip.uuid ||
    (retained &&
      (!receiptQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== receiptOriginalUrl(p)))
  )
    throw blocked();
  const journal = confirmation.journal ? structuredClone(confirmation.journal) : undefined;
  if (journal) {
    const e = checkedReceiptArchiveEntry(journal);
    if (
      !sameOriginalStayRow(e.original, p) ||
      journal.row.tripId !== trip.native ||
      journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
    )
      throw blocked();
    checkedReceiptArchiveTransition(journal, o);
  }
  return createRetainedReadGuard(session, trip, retained, blocked, { receiptJournal: journal });
}
/** Only one exact bundle original and checked proof may cross this read boundary. */
export async function createConfirmedExpenseBundleReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: {
    original: unknown;
    outcome: unknown;
    journal?: OriginalCommandEntry;
    selection?: ExpenseUploadBinding;
  }
) {
  const p = parseRetainedExpenseBundle(confirmation.original),
    o = checkedExpenseBundleResult(confirmation.outcome, p),
    retained = expected ? structuredClone(expected) : undefined;
  if (
    o.status === 'unknown' ||
    p.command.scope.trip_id !== trip.uuid ||
    (retained &&
      (!expenseBundleQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== expenseBundleOriginalUrl(p)))
  )
    throw blocked();
  const journal = confirmation.journal ? structuredClone(confirmation.journal) : undefined;
  if (journal) {
    const e = checkedExpenseBundleArchiveEntry(journal);
    if (
      !sameOriginalStayRow(e.original, p) ||
      journal.row.tripId !== trip.native ||
      journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
    )
      throw blocked();
    checkedExpenseBundleArchiveTransition(journal, o);
  }
  return createRetainedReadGuard(session, { ...trip, blockUploads: true }, retained, blocked, {
    expenseBundleJournal: journal,
    ...(confirmation.selection ? { expenseUploads: checkedUploadConfirmation(confirmation.selection, p, o) } : {}),
  });
}
/** Only the exact FX original and checked result can cross the canonical v3 publication barrier. */
export async function createConfirmedExpenseFxReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: {
    original: unknown;
    outcome: unknown;
    journal?: OriginalCommandEntry;
    selection?: ExpenseUploadBinding;
  }
) {
  const p = parseRetainedExpenseFx(confirmation.original),
    o = checkedExpenseFxResult(confirmation.outcome, p);
  const retained = expected ? structuredClone(expected) : undefined,
    journal = confirmation.journal ? structuredClone(confirmation.journal) : undefined;
  if (
    o.status === 'unknown' ||
    p.command.scope.trip_id !== trip.uuid ||
    (!retained && !journal) ||
    (retained &&
      (!expenseFxQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== expenseFxOriginalUrl(p)))
  )
    throw blocked();
  if (journal) {
    const e = checkedExpenseFxArchiveEntry(journal);
    if (
      !sameOriginalStayRow(e.original, p) ||
      journal.row.tripId !== trip.native ||
      journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
    )
      throw blocked();
    checkedExpenseFxArchiveTransition(journal, o);
  }
  return createRetainedReadGuard(session, { ...trip, blockUploads: true }, retained, blocked, {
    expenseFxJournal: journal,
    ...(confirmation.selection ? { expenseUploads: checkedFxUploadConfirmation(confirmation.selection, p, o) } : {}),
  });
}
/** Terminal v2 removal proof is pinned by every read/commit fingerprint. No pending row exemption. */
export async function createConfirmedExpensePlanningDeleteReadGuard(
  session: OriginalStayOwner,
  trip: Trip,
  entry: OriginalCommandEntry,
  blocked: () => Error
) {
  session.assertCurrent();
  const journal = structuredClone(entry),
    checked = checkedExpensePlanningDeleteEntry(journal);
  assertExpensePlanningDeleteOwner(session, checked.original, trip.native);
  if (
    !checked.outcome ||
    !['committed', 'proposed', 'cancelled'].includes(checked.phase) ||
    journal.row.tripId !== trip.native ||
    checked.original.command.scope.trip_id !== trip.uuid ||
    journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
  )
    throw blocked();
  session.assertCurrent();
  return createRetainedReadGuard(session, { ...trip, blockImports: true, blockUploads: true }, undefined, blocked, {
    planningDeleteJournal: journal,
  });
}
/** A payment receipt exempts only its exact original and journal, under the exclusive recovery lock. */
export async function createConfirmedPaymentReadGuard(
  session: ReadSession,
  trip: Trip,
  expected: QueuedMutation | undefined,
  blocked: () => Error,
  confirmation: { original: unknown; outcome: unknown; journal?: OriginalCommandEntry }
) {
  const p = parseRetainedPayment(confirmation.original),
    o = checkedPaymentResult(confirmation.outcome, p),
    retained = expected ? structuredClone(expected) : undefined,
    journal = confirmation.journal ? structuredClone(confirmation.journal) : undefined;
  if (
    o.status === 'unknown' ||
    p.command.scope.trip_id !== trip.uuid ||
    (!retained && !journal) ||
    (retained &&
      (!paymentOriginalQueue.matches(retained, p, trip.native) ||
        retained.status === 'syncing' ||
        retained.url !== paymentOriginalUrl(p)))
  )
    throw blocked();
  if (journal) {
    const e = checkedPaymentArchiveEntry(journal);
    if (
      !sameOriginalStayRow(e.original, p) ||
      journal.row.tripId !== trip.native ||
      journal.row_sha256 !== (await packingDependencyHash(journal.row, true))
    )
      throw blocked();
    checkedPaymentArchiveTransition(journal, o);
  }
  return createRetainedReadGuard(session, { ...trip, blockUploads: true }, retained, blocked, {
    paymentJournal: journal,
  });
}
function checkedFxUploadConfirmation(selection: ExpenseUploadBinding, original: unknown, outcome: unknown) {
  const p = bindExpenseFxUploadSelection(selection, original),
    o = parseExpenseFxOutcome(outcome, p.command);
  return {
    selection: structuredClone(selection),
    scope: o.current_scope,
    minimumRevision: o.acknowledgement?.trip_revision_after ?? p.command.context.money.observation.trip_revision,
    outcome: o.status,
  };
}
function checkedUploadConfirmation(selection: ExpenseUploadBinding, original: unknown, outcome: unknown) {
  const p = bindExpenseUploadSelection(selection, original),
    o = parseExpenseBundleOutcome(outcome, p.command);
  return {
    selection: structuredClone(selection),
    scope: o.current_scope,
    minimumRevision: o.acknowledgement?.trip_revision_after ?? p.command.observation.trip_revision,
    outcome: o.status,
  };
}

async function createRetainedReadGuard(
  session: ReadSession,
  trip: Trip,
  retained: QueuedMutation | undefined,
  blocked: () => Error,
  journals: Omit<ReadOriginals, 'retained'> = {}
) {
  let active = true;
  const owner = {
    ...session,
    current: () => active && session.current(),
    assertCurrent: () => {
      session.assertCurrent();
      if (!active) throw blocked();
    },
  };
  owner.assertCurrent();
  const before = await owner.db.transaction('r!', tables(owner.db, trip), () =>
    fingerprint(owner.db, trip, blocked, { retained, ...journals })
  );
  owner.assertCurrent();
  const guard = new PlannerReadGuard(owner, trip, before, blocked, {
    retained,
    ...journals,
  });
  return {
    guard,
    close: () => {
      active = false;
    },
  };
}
