import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { resumeTripFileUpload } from '@family/backend/supabase/tripFileUploadAttempt';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import type { PlannerFileUploadPort } from '../../repo/plannerFileUploadPort';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { parseExpenseUploadSelectionRow } from './expenseUploadSelectionContract';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';

type Options = {
  source: () => string;
  disposed: () => boolean;
  allowed: () => boolean;
  refresh: (trip: string) => Promise<void>;
};
const failure = (message: string): never => {
  throw new FamilyApiError(409, 'file_upload_recovery', message);
};

/** Optional candidate only. Each explicit action owns its source, Trip and sign-in until completion. */
export class RetainedTripFileUploadPort implements PlannerFileUploadPort {
  private epoch = 0;
  private forms = new WeakMap<
    FormData,
    {
      trip: string;
      source: FormDataEntryValue;
      check: () => void;
      pending: boolean;
      id?: string;
      promise: ReturnType<PlannerFileUploadPort['upload']>;
    }
  >();
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private notify() {
    for (const listener of this.listeners) listener();
  }
  reset() {
    this.epoch++;
    this.forms = new WeakMap();
  }
  constructor(
    private repo: FamilyFrontendRepository,
    private options: Options
  ) {}
  private async capture(tripKey: number | string) {
    const local = captureReadSession(),
      origin = this.options.source(),
      epoch = this.epoch;
    const context = this.repo.captureContext(undefined, { revision: false });
    const check = () => {
      local.assertCurrent();
      context.assertCurrent();
      if (this.options.disposed() || this.epoch !== epoch || this.options.source() !== origin)
        failure('The original file upload context ended. Its retained bytes were preserved.');
    };
    check();
    const trip = await context.perform(() => this.repo.tripUuid(tripKey));
    check();
    const ids = (await context.perform(() => this.repo.views())).ids,
      layer = this.repo.getLayer(trip);
    const scope = this.repo.captureContext(trip, { revision: false });
    const current = () => {
      check();
      scope.assertCurrent();
      if (
        this.repo.knownViews()?.ids !== ids ||
        this.repo.getLayer(trip) !== layer ||
        String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip))
      )
        failure('Reopen the original Trip to recover this upload. Its original was preserved.');
    };
    current();
    const store = await context.perform(() => openTripFileUploadStore(this.repo, trip));
    current();
    if (origin !== store.owner.source) failure('The upload belongs to a different verified source.');
    return { local, trip, ids, layer, store, check: current };
  }
  private async locked<T>(c: Awaited<ReturnType<RetainedTripFileUploadPort['capture']>>, work: () => Promise<T>) {
    c.check();
    captureWriteSession().assertCurrent();
    if (isEffectivelyOffline()) failure('Reconnect to recover the original upload. Its bytes remain on this device.');
    const release = await acquireQueueLock(c.local, 'exclusive', true);
    if (!release) failure('The upload session ended before a cross-tab lock was acquired.');
    try {
      c.check();
      return await work();
    } finally {
      release();
    }
  }
  private async finish(c: Awaited<ReturnType<RetainedTripFileUploadPort['capture']>>, row: FamilyFileUploadRow) {
    await c.store.assertIndependent(row.id);
    let result = row.result;
    if (row.state === 'retained') {
      if (c.layer !== 'published' || !this.options.allowed())
        failure('Upload permission is unavailable. The original remains retained.');
      if ((await this.repo.mode(c.trip, 'trip.files.upload')) !== 'direct')
        failure('This Trip does not permit a direct upload.');
      c.check();
      result = await withFamilyOperationContext({ assertCurrent: c.check }, () =>
        resumeTripFileUpload(c.store.owner, row.original, async () => {
          c.check();
          await c.store.assertIndependent(row.id);
          c.check();
        })
      );
      c.check();
      await c.store.registered(row.id, row.originalKey, result);
      c.check();
      this.notify();
    }
    return { ...result, originalId: row.id, originalKey: row.originalKey };
  }
  private async refresh(
    c: Awaited<ReturnType<RetainedTripFileUploadPort['capture']>>,
    result: Awaited<ReturnType<RetainedTripFileUploadPort['finish']>>
  ) {
    c.check();
    this.repo.invalidate(c.trip);
    await this.options.refresh(c.trip); // Lock released: the complete read acquires its own guard.
    c.check();
    const file = useTripStore.getState().files.find((f) => c.ids.uuid('file', f.id) === result.fileId);
    if (!file)
      failure(
        'Registration is retained, but the file is not in the current active list. Check access or Trash before retrying.'
      );
    if (
      file.filename !== result.storagePath ||
      file.trip_id !== c.ids.register('trip', c.trip) ||
      file.deleted_at != null
    )
      failure('The refreshed file does not match the registered original. Its bytes and receipt were preserved.');
    await c.store.confirmed(result.originalId, result.originalKey);
    c.check();
    this.notify();
    return { file };
  }
  async list(trip: number | string) {
    const c = await this.capture(trip),
      rows = await c.store.list();
    const parents = (await c.local.db.familyExpenseUploads.toArray()).map(parseExpenseUploadSelectionRow);
    const owned = new Set(parents.flatMap((p) => p.original.uploads.map((ref) => ref.id)));
    c.check();
    return rows
      .filter((row) => row.state !== 'confirmed' && !owned.has(row.id))
      .map((row) => ({
        id: row.id,
        name: row.original.originalName,
        bytes: row.original.sizeBytes,
        state: row.state === 'retained' ? ('retained' as const) : ('registered' as const),
      }));
  }
  upload(trip: number | string, body: FormData) {
    // Duplicate invocations of this exact native intent share one completion,
    // including its failure. Explicit recovery uses the durable original ID.
    const prior = this.forms.get(body);
    if (prior) {
      try {
        prior.check();
        if (
          prior.trip !== String(trip) ||
          body.getAll('file').length !== 1 ||
          body.get('file') !== prior.source ||
          Array.from(body.keys()).some((key) => key !== 'file')
        )
          failure('The upload intent changed. Recover its retained original first.');
        return prior.pending || !prior.id ? prior.promise : this.retry(trip, prior.id);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    const local = captureReadSession(),
      context = this.repo.captureContext(undefined, { revision: false }),
      source = this.options.source(),
      epoch = this.epoch;
    const check = () => {
      local.assertCurrent();
      context.assertCurrent();
      if (this.options.disposed() || source !== this.options.source() || epoch !== this.epoch)
        failure('The original upload session ended. Its original was preserved.');
    };
    const settled = () => {
      const entry = this.forms.get(body);
      if (entry) entry.pending = false;
    };
    const promise = this.start(trip, body).then(
      (result) => {
        settled();
        check();
        return result;
      },
      (error) => {
        settled();
        check();
        throw error;
      }
    );
    this.forms.set(body, { trip: String(trip), source: body.get('file'), check, pending: true, promise });
    return promise;
  }
  private async start(trip: number | string, body: FormData) {
    if (
      Array.from(body.keys()).some((key) => key !== 'file') ||
      body.getAll('file').length !== 1 ||
      !(body.get('file') instanceof File)
    )
      failure('This upload accepts one file. Metadata and attachment companions need their qualified controls.');
    const source = body.get('file') as File,
      c = await this.capture(trip),
      requestId = crypto.randomUUID();
    if (c.layer !== 'published' || !this.options.allowed())
      failure('A current published Trip with direct upload permission is required.');
    const result = await this.locked(c, async () => {
      const original = await withFamilyOperationContext({ assertCurrent: c.check }, () => c.store.prepare(source));
      c.check();
      const row = await c.store.retain(requestId, original);
      c.check();
      const entry = this.forms.get(body);
      if (entry) entry.id = row.id;
      this.notify();
      return this.finish(c, row);
    });
    return this.refresh(c, result);
  }
  async retry(trip: number | string, id: string) {
    const c = await this.capture(trip);
    const result = await this.locked(c, async () => {
      const row = await c.store.read(id);
      c.check();
      return this.finish(c, row);
    });
    return this.refresh(c, result);
  }
}
