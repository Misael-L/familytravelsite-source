import {
  parseExpenseBundleUploadPreflight,
  type ExpenseBundleUploadPreflight,
} from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import { expenseId, parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { getSupabaseBrowserClient } from '@family/backend/supabase/client';
import { getSupabaseUrl } from '@family/backend/supabase/env';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { resumeTripFileUpload, TripFileUploadRequestFenceError } from '@family/backend/supabase/tripFileUploadAttempt';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { FamilyApiError } from './errors';
import { pendingExpenseUploadSelections, withdrawnExpenseUploadIds } from './expenseUploadSelectionState';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';

export type ExpenseUploadRegistrationEnvironment = Parameters<typeof openExpenseUploadSelectionStore>[1];
type Environment = ExpenseUploadRegistrationEnvironment;
type Selection = Awaited<ReturnType<Awaited<ReturnType<typeof openExpenseUploadSelectionStore>>['read']>>;
export type ExpenseUploadRegistrationResult = {
  status: 'registered';
  selection: Selection;
  current_files_required: true;
};
const failure = () =>
  new FamilyApiError(
    409,
    'expense_upload_registration',
    'The receipt upload context or retained selection changed. Its originals remain preserved.'
  );
function metadata(row: FamilyFileUploadRow) {
  if (!(row?.original?.blob instanceof Blob)) throw failure();
  return {
    ...row,
    original: { ...row.original, blob: { size: row.original.blob.size, type: row.original.blob.type } },
  };
}
export type ExpenseUploadRegistrationPolicy = Readonly<{
  format: 'family.expense-upload-selection.v1' | 'family.expense-upload-selection.v2';
  supportedFormats: readonly string[];
  legacyNativeAdmission: boolean;
  eachRequestAdmission: boolean;
  check: () => void;
  admit?: (args: {
    selection: Selection;
    scope: ReturnType<typeof parseExpenseScope>;
    preflight: ExpenseBundleUploadPreflight;
    check: () => void;
    fence: () => Promise<void>;
  }) => Promise<void>;
}>;
type Run = {
  policy: ExpenseUploadRegistrationPolicy;
  owner: ReturnType<typeof captureWriteSession>;
  trip: string;
  native: number;
  selection: Selection;
  expected: Map<string, ReturnType<typeof metadata>>;
  check: () => void;
};
/** Compare only plain descriptors in the short read transaction. Each selected
 * Blob is fully hash-checked before its request and again in the final read. */
async function exact(c: Run) {
  c.check();
  const db = c.owner.db;
  await db.transaction(
    'r',
    [
      db.familyExpenseUploads,
      db.familyExpenseUploadWithdrawals,
      db.familyFileUploads,
      db.mutationQueue,
      db.syncMeta,
      db.importFiles,
    ],
    async () => {
      c.check();
      const selections = await db.familyExpenseUploads.toArray();
      const own = await pendingExpenseUploadSelections(db, c.trip, c.native);
      if (
        selections.some(
          (r) => !c.policy.supportedFormats.includes(r.original?.format) || typeof r.tripId !== 'string'
        ) ||
        c.selection.row.original.format !== c.policy.format ||
        own.length !== 1 ||
        !same(own[0], c.selection.row)
      )
        throw failure();
      const inactive = await withdrawnExpenseUploadIds(db, c.trip, c.native);
      const rows = await db.familyFileUploads.toArray();
      if (
        rows.some(
          (r) =>
            r.format !== 'family.retained-trip-file.v1' ||
            r.original?.format !== 'family.trip-file-upload.v1' ||
            typeof r.tripId !== 'string' ||
            (r.tripId === c.trip && !c.expected.has(r.id) && r.state !== 'confirmed' && !inactive.has(r.id))
        )
      )
        throw failure();
      for (const [id, expected] of c.expected) {
        const current = rows.find((r) => r.id === id);
        if (!current || !same(metadata(current), expected)) throw failure();
      }
      const queue = await db.mutationQueue.toArray();
      const journal = originalCommandDomains(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
      if (
        !journal ||
        queue.some((r) => creationAffects(r, c.trip, c.native)) ||
        (await db.importFiles.count()) ||
        Object.values(journal).some((entries) =>
          entries.some((e) => e.state === 'pending' && creationAffects(e.row, c.trip, c.native))
        )
      )
        throw failure();
      c.check();
    }
  );
  c.check();
}
/** Explicit registration only: no queue replay, financial preparation,
 * publication, file confirmation, deletion or permission from old receipts. */
export class ExpenseUploadRegistrationEngine {
  private owner = captureWriteSession();
  private scope;
  private source;
  private client;
  private flight: { id: string; promise: Promise<ExpenseUploadRegistrationResult> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: Environment,
    private policy: ExpenseUploadRegistrationPolicy
  ) {
    this.scope = parseExpenseScope(env.scope);
    this.source = env.source;
    this.client = getSupabaseBrowserClient();
    this.check();
  }
  private check = () => {
    this.owner.assertCurrent();
    this.env.check();
    if (
      getSupabaseUrl() !== this.source ||
      getSupabaseBrowserClient() !== this.client ||
      this.env.source !== this.source ||
      !same(this.env.scope, this.scope)
    )
      throw failure();
    this.policy.check();
  };
  private fence = async () => {
    this.check();
    if (isEffectivelyOffline()) throw failure();
    await this.env.fence();
    this.check();
    if (isEffectivelyOffline()) throw failure();
  };
  private async admission(c: Run) {
    await this.fence();
    const p = c.selection.row.original;
    const result = parseExpenseBundleUploadPreflight(
      await this.env.preflight({
        trip_id: this.scope.trip_id,
        expense_id: p.expense_id,
        ...p.targets,
        publication: p.publication,
      })
    );
    await this.fence();
    if (
      !same(result.scope, this.scope) ||
      result.expense_id !== p.expense_id ||
      result.publication !== p.publication ||
      !same(result.targets, p.targets) ||
      result.observation.currency_minor_unit !== p.currency_minor_unit ||
      !Object.values(result.authority).every((v) => v === true) ||
      !result.admission.uploads ||
      !result.admission.commands ||
      (this.policy.legacyNativeAdmission && !result.admission.native_controls)
    )
      throw failure();
    await this.policy.admit?.({
      selection: c.selection,
      scope: this.scope,
      preflight: result,
      check: this.check,
      fence: this.fence,
    });
    await exact(c);
  }
  private async action(id: string): Promise<ExpenseUploadRegistrationResult> {
    this.check();
    if (await this.owner.db.familyExpenseUploadWithdrawals.get(id)) throw failure();
    this.check();
    await this.fence();
    const owner = {
      ...this.owner,
      current: () => {
        try {
          this.check();
          return true;
        } catch {
          return false;
        }
      },
    };
    const release = await acquireQueueLock(owner, 'exclusive', true);
    if (!release) throw failure();
    try {
      await this.fence();
      const store = await openExpenseUploadSelectionStore(this.repo, this.env),
        selection = await store.read(id);
      const native = this.repo.knownViews()?.ids.register('trip', this.scope.trip_id);
      if (native === undefined) throw failure();
      const c: Run = {
        policy: this.policy,
        owner: this.owner,
        trip: this.scope.trip_id,
        native,
        selection,
        expected: new Map(selection.files.map((r) => [r.id, metadata(r)])),
        check: this.check,
      };
      const uploads = await openTripFileUploadStore(this.repo, c.trip);
      await exact(c);
      await this.admission(c);
      for (const file of selection.files) {
        if (file.state !== 'retained') continue;
        if (!this.policy.eachRequestAdmission) await this.admission(c);
        const localFence = async () => {
          await this.fence();
          await exact(c);
        };
        const requestFence = this.policy.eachRequestAdmission ? () => this.admission(c) : localFence;
        const result = await withFamilyOperationContext({ assertCurrent: this.check }, () =>
          resumeTripFileUpload(uploads.owner, file.original, requestFence)
        );
        await localFence();
        if ([...c.expected].some(([other, r]) => other !== file.id && r.result?.fileId === result.fileId))
          throw failure();
        const registered = await uploads.registered(file.id, file.originalKey, result);
        c.expected.set(file.id, metadata(registered));
        await localFence();
      }
      await this.admission(c);
      const current = await store.read(id);
      await this.fence();
      await exact(c);
      if (current.files.some((r) => r.state === 'retained')) throw failure();
      return { status: 'registered', selection: current, current_files_required: true };
    } catch (error) {
      if (error instanceof TripFileUploadRequestFenceError) throw failure();
      throw error;
    } finally {
      release();
    }
  }
  register(id: string) {
    try {
      expenseId(id);
      this.check();
    } catch (error) {
      return Promise.reject(error);
    }
    if (this.flight) return this.flight.id === id ? this.flight.promise : Promise.reject(failure());
    const promise = Promise.resolve().then(() => this.action(id)),
      slot = { id, promise };
    this.flight = slot;
    const done = () => {
      if (this.flight === slot) this.flight = null;
    };
    void promise.then(done, done);
    return promise;
  }
}
