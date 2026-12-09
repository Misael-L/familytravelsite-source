import { expenseId, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { getSupabaseBrowserClient } from '@family/backend/supabase/client';
import { getSupabaseUrl } from '@family/backend/supabase/env';
import type { QueuedMutation } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import type { ExpenseBundleArchiveSnapshot as UploadHandoffSnapshot } from './expenseBundleArchive';
import { expenseBundleFailure as failure } from './expenseBundleOriginal';
import { expenseUploadMetadata as metadata, type ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { pendingExpenseUploadSelections, withdrawnExpenseUploadIds } from './expenseUploadSelectionState';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
type Environment = Parameters<typeof openExpenseUploadSelectionStore>[1];
type Selection = ExpenseUploadBinding;
export type ExpenseUploadHandoffControls = {
  scope: ExpenseScope;
  fence: () => Promise<void>;
  exact: () => Promise<void>;
};
export type ExpenseUploadHandoffResultOf<P> = {
  status: 'retained';
  original: P;
  automatic_dispatch: false;
  current_publication_required: true;
};
export type ExpenseUploadHandoffPort<P> = {
  format: 'family.expense-upload-selection.v1' | 'family.expense-upload-selection.v2';
  supportedFormats: readonly string[];
  check: () => void;
  snapshot: (owner: OriginalStayOwner) => Promise<UploadHandoffSnapshot>;
  bind: (selection: Selection, raw: unknown) => P;
  queue: {
    matches: (row: QueuedMutation, p: P, native: number) => boolean;
    retain: (owner: OriginalStayOwner, p: P, native: number) => Promise<unknown>;
  };
  prepare: (selection: Selection, controls: ExpenseUploadHandoffControls) => Promise<P>;
};
export function recoverExpenseUploadHandoff<P>(
  selection: Selection,
  before: UploadHandoffSnapshot,
  native: number,
  port: Pick<ExpenseUploadHandoffPort<P>, 'bind' | 'queue'>
) {
  const id = selection.row.id,
    archived = before.entries.find((e) => e.id === id),
    live = before.rows.find((r) => r.id === id);
  if (!archived && !live) return null;
  const row = archived?.row ?? live;
  if (!row || row.status === 'syncing' || (archived && live && !same(archived.row, live))) throw failure();
  const original = port.bind(selection, row.body);
  if (!port.queue.matches(row, original, native)) throw failure();
  return original;
}
/** Explicit preparation, never a financial send or publication. Existing
 * originals are returned unchanged, including after a cold/successor sign-in. */
export class ExpenseUploadHandoffEngine<P> {
  private owner = captureWriteSession();
  private client = getSupabaseBrowserClient();
  private source;
  private scope;
  private flight: { id: string; promise: Promise<ExpenseUploadHandoffResultOf<P>> } | null = null;
  constructor(
    private repo: FamilyFrontendRepository,
    private env: Environment,
    private port: ExpenseUploadHandoffPort<P>
  ) {
    this.scope = structuredClone(env.scope);
    this.source = env.source;
    this.check();
  }
  private check = () => {
    this.owner.assertCurrent();
    this.env.check();
    if (
      getSupabaseUrl() !== this.source ||
      this.env.source !== this.source ||
      getSupabaseBrowserClient() !== this.client ||
      !same(this.env.scope, this.scope)
    )
      throw failure();
    this.port.check();
  };
  private fence = async () => {
    this.check();
    if (isEffectivelyOffline()) throw failure();
    await this.env.fence();
    this.check();
    if (isEffectivelyOffline()) throw failure();
  };
  private async exact(selection: Selection, before: UploadHandoffSnapshot, native: number) {
    this.check();
    const db = this.owner.db;
    const parents = await db.familyExpenseUploads.toArray();
    if (await db.familyExpenseUploadWithdrawals.get(selection.row.id)) throw failure();
    const pending = await pendingExpenseUploadSelections(db, this.scope.trip_id, native);
    const own = parents.filter((r) => r.id === selection.row.id || pending.some((p) => p.id === r.id));
    const inactive = await withdrawnExpenseUploadIds(db, this.scope.trip_id, native);
    const files = await db.familyFileUploads.toArray(),
      expected = new Map(selection.files.map((r) => [r.id, metadata(r)]));
    const rows = await db.mutationQueue.toArray(),
      meta = await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
    const domains = originalCommandDomains(before.meta);
    if (
      parents.some((r) => !this.port.supportedFormats.includes(r.original?.format) || typeof r.tripId !== 'string') ||
      selection.row.original.format !== this.port.format ||
      own.length !== 1 ||
      !same(own[0], selection.row) ||
      !same(rows, before.rows) ||
      !same(meta, before.meta) ||
      !domains ||
      Object.values(domains)
        .flat()
        .some((e) => e.id === selection.row.id && !before.entries.some((own) => same(own, e))) ||
      (await db.importFiles.count()) ||
      before.rows.some((r) => r.id !== selection.row.id && creationAffects(r, this.scope.trip_id, native)) ||
      Object.values(domains).some((entries) =>
        entries.some(
          (e) =>
            e.id !== selection.row.id && e.state === 'pending' && creationAffects(e.row, this.scope.trip_id, native)
        )
      ) ||
      files.some(
        (r) =>
          r.format !== 'family.retained-trip-file.v1' ||
          r.original?.format !== 'family.trip-file-upload.v1' ||
          typeof r.tripId !== 'string' ||
          (r.tripId === this.scope.trip_id && !expected.has(r.id) && r.state !== 'confirmed' && !inactive.has(r.id))
      ) ||
      [...expected].some(([id, value]) => {
        const current = files.find((r) => r.id === id);
        return !current || !same(metadata(current), value);
      })
    )
      throw failure();
    this.check();
  }
  private async action(id: string): Promise<ExpenseUploadHandoffResultOf<P>> {
    this.check();
    if (await this.owner.db.familyExpenseUploadWithdrawals.get(id)) throw failure();
    this.check();
    await this.fence();
    const lockOwner = {
      ...this.owner,
      assertCurrent: this.check,
      current: () => {
        try {
          this.check();
          return true;
        } catch {
          return false;
        }
      },
    };
    const release = await acquireQueueLock(lockOwner, 'exclusive', true);
    if (!release) throw failure();
    try {
      await this.fence();
      const store = await openExpenseUploadSelectionStore(this.repo, this.env),
        selection = await store.read(id);
      if (selection.files.some((f) => f.state === 'retained' || !f.result)) throw failure();
      const native = this.repo.knownViews()?.ids.register('trip', this.scope.trip_id);
      if (native === undefined) throw failure();
      const before = await this.port.snapshot({ ...this.owner, assertCurrent: this.check });
      await this.exact(selection, before, native);
      let original = recoverExpenseUploadHandoff(selection, before, native, this.port);
      if (!original) {
        original = await this.port.prepare(selection, {
          scope: this.scope,
          fence: this.fence,
          exact: () => this.exact(selection, before, native),
        });
        const bound = original;
        const db = this.owner.db;
        await db.transaction(
          'rw',
          [
            db.familyExpenseUploads,
            db.familyExpenseUploadWithdrawals,
            db.familyFileUploads,
            db.mutationQueue,
            db.syncMeta,
            db.importFiles,
          ],
          async () => {
            await this.exact(selection, before, native);
            await this.port.queue.retain({ ...this.owner, assertCurrent: this.check }, bound, native);
            this.check();
          }
        );
      }
      await this.fence();
      const current = await store.read(id);
      if (!same(current.row, selection.row) || !same(current.files.map(metadata), selection.files.map(metadata)))
        throw failure();
      const after = await this.port.snapshot({ ...this.owner, assertCurrent: this.check });
      await this.exact(current, after, native);
      const retained = after.rows.find((r) => r.id === id) ?? after.entries.find((e) => e.id === id)?.row;
      if (
        !retained ||
        !this.port.queue.matches(retained, original, native) ||
        !same(this.port.bind(current, retained.body), original)
      )
        throw failure();
      return { status: 'retained', original, automatic_dispatch: false, current_publication_required: true };
    } finally {
      release();
    }
  }
  prepare(id: string) {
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
