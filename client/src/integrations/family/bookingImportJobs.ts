import { extractBookingFiles } from '@family/backend/booking-import';
import { bookingImportModeSchema, type BookingImportPreviewResponse } from '@trek/shared';
import { useBackgroundTasksStore } from '../../store/backgroundTasksStore';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
/** Only the local deterministic parser is configured. Never silently downgrade requested AI. */
export function assertFamilyImportMode(form: FormData) {
  const modes = form.getAll('mode'),
    mode = bookingImportModeSchema.safeParse(modes[0] ?? 'no-ai');
  if (modes.length > 1 || !mode.success)
    throw new FamilyApiError(422, 'invalid_import_mode', 'Choose one supported booking extraction mode.');
  if (mode.data !== 'no-ai')
    throw new FamilyApiError(422, 'family_action_unavailable', 'AI extraction is not configured.');
}
type Job = {
  owner: ReturnType<FamilyFrontendRepository['captureContext']>;
  retained: Awaited<ReturnType<typeof openFamilyImportStore>>;
  userId: string;
  tripId: string;
  status: 'running' | 'done' | 'error';
  done: number;
  total: number;
  result?: BookingImportPreviewResponse;
  error?: string;
};
const jobs = new Map<string, Job>();
function ownsJob(id: string, job: Job) {
  if (jobs.get(id) !== job) return false;
  try {
    job.owner.assertCurrent();
    job.retained.assertCurrent();
    return true;
  } catch {
    jobs.delete(id);
    return false;
  }
}
function parse(id: string, job: Job, files: File[], viewTripId: string) {
  jobs.set(id, job);
  void (async () => {
    try {
      const result = await extractBookingFiles(files);
      if (!ownsJob(id, job)) return;
      const saved = await job.retained.complete(id, {
        items: result.items.map(familyImportPreview),
        warnings: result.warnings,
      });
      if (!ownsJob(id, job)) return;
      job.result = { items: saved.items.map((item) => item.original), warnings: saved.job.warnings };
      job.status = 'done';
      job.done = files.length;
      useBackgroundTasksStore.getState().setDone(id, viewTripId, job.result.items, job.result.warnings);
    } catch (error) {
      if (!ownsJob(id, job)) return;
      job.error = error instanceof Error ? error.message : 'Booking extraction failed.';
      try {
        await job.retained.failed(id, job.error);
      } catch {
        /* Keep the durable originals on cancellation or a failed write. */
      }
      if (!ownsJob(id, job)) return;
      job.status = 'error';
      useBackgroundTasksStore.getState().setError(id, viewTripId, job.error);
    }
  })();
}
export async function startFamilyImport(repo: FamilyFrontendRepository, tripId: string, files: File[]) {
  const owner = repo.captureContext();
  const session = await owner.perform(() => repo.session()),
    v = await owner.perform(() => repo.views());
  const retained = await owner.perform(() => openFamilyImportStore(repo, tripId));
  if (
    !files.length ||
    files.length > 5 ||
    files.some((file) => file.size > 10 * 1024 * 1024 || !/\.(eml|pdf|pkpass|html?|txt)$/i.test(file.name))
  )
    throw new FamilyApiError(
      422,
      'invalid_import_files',
      'Choose up to five booking documents, each no larger than 10 MB.'
    );
  const jobId = `family-local-${crypto.randomUUID()}`;
  await owner.perform(() => retained.create(jobId, files));
  parse(
    jobId,
    { owner, retained, userId: session.userId, tripId, status: 'running', done: 0, total: files.length },
    files,
    String(v.ids.register('trip', tripId))
  );
  return { jobId };
}
export async function familyImportStatus(repo: FamilyFrontendRepository, tripId: string, jobId: string) {
  const owner = repo.captureContext();
  const session = await owner.perform(() => repo.session()),
    v = await owner.perform(() => repo.views());
  const retained = await owner.perform(() => openFamilyImportStore(repo, tripId));
  let job = jobs.get(jobId);
  if (!job && /^family-local-[0-9a-f-]{36}$/.test(jobId)) {
    const saved = await owner.perform(() => retained.read(jobId));
    if (saved.job.status !== 'parsing')
      return {
        status: saved.job.status === 'ready' ? 'done' : 'error',
        done: saved.documents.length,
        total: saved.documents.length,
        result:
          saved.job.status === 'ready'
            ? { items: saved.items.map((item) => item.original), warnings: saved.job.warnings }
            : undefined,
        error: saved.job.error ?? undefined,
      };
    const files = await owner.perform(() => retained.files(jobId));
    job = { owner, retained, userId: session.userId, tripId, status: 'running', done: 0, total: files.length };
    parse(jobId, job, files, String(v.ids.register('trip', tripId)));
  }
  if (!job || !ownsJob(jobId, job) || job.userId !== session.userId || job.tripId !== tripId)
    throw new FamilyApiError(404, 'import_unavailable', 'This import is unavailable.');
  return { status: job.status, done: job.done, total: job.total, result: job.result, error: job.error };
}
export function clearFamilyImportJobs() {
  jobs.clear();
}
