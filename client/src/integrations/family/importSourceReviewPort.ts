import type { FamilyImportFollowups } from '../../db/familyImportRows';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { openFamilyImportStore } from './bookingImportRetention';
import type { BookingImportSaveReference } from './bookingImportSaveBinding';
import { checkedImportSourceReview, type ImportSourceCheck } from './bookingImportSourceReview';
import { assertCurrentImportItem } from './importReviewLineage';
import type { FamilyFrontendRepository } from './repository';

/** Candidate source review only. This port is not installed by application startup. */
export function createImportSourceReviewPort(
  repo: FamilyFrontendRepository,
  lifetime: {
    qualified?: boolean;
    source: () => string;
    disposed: () => boolean;
  }
) {
  return {
    open: async (tripId: string | number) => {
      if (!lifetime.qualified) throw new Error('Booking import source review is not available in this session.');
      const lease = captureReadSession(),
        actor = await repo.session(),
        ids = (await repo.views()).ids,
        trip = await repo.tripUuid(tripId),
        context = repo.captureContext(trip, { revision: false }),
        store = await openFamilyImportStore(repo, trip),
        source = lifetime.source();
      let closed = false;
      const current = () => {
        try {
          lease.assertCurrent();
          context.assertCurrent();
          store.assertCurrent();
          return (
            !closed &&
            !lifetime.disposed() &&
            lifetime.source() === source &&
            repo.knownViews()?.ids === ids &&
            repo.getLayer(trip) === 'published' &&
            useTripStore.getState().trip?.id === ids.register('trip', trip)
          );
        } catch {
          return false;
        }
      };
      const fence = async () => {
        if (!current()) throw new Error('This source review session ended. Original work is kept.');
        const now = await repo.session();
        if (
          !current() ||
          now.userId !== actor.userId ||
          now.familyId !== actor.familyId ||
          now.personId !== actor.personId
        )
          throw new Error('This source review account changed. Original work is kept.');
      };
      const run = async <T>(fn: () => Promise<T>) => {
        await fence();
        const value = await fn();
        await fence();
        return value;
      };
      await fence();
      return {
        current,
        close: () => {
          closed = true;
        },
        list: () => run(store.list),
        read: (job: string) => run(() => store.read(job)),
        files: (job: string) => run(() => store.files(job)),
        rereview: (ref: BookingImportSaveReference) => run(() => store.continuation.rereview(ref)),
        confirm: (
          ref: BookingImportSaveReference,
          checks: readonly ImportSourceCheck[],
          followups: FamilyImportFollowups
        ) => run(() => store.reviewSource(ref.jobId, ref.itemId, ref.revision, checks, followups)),
        skip: (ref: BookingImportSaveReference) =>
          run(() => store.review(ref.jobId, ref.itemId, ref.revision, { kind: 'skipped' })),
        ready: async (ref: BookingImportSaveReference) =>
          run(async () => {
            const saved = await store.read(ref.jobId),
              item = saved.items.find((i) => i.id === ref.itemId);
            if (!item || item.revision !== ref.revision || item.decision !== 'reviewed')
              throw new Error('Reopen the current retained review before continuing.');
            if (item.save === undefined) {
              assertCurrentImportItem(saved.job, item.id);
              checkedImportSourceReview(item.original, item.revision, item.sourceReview);
            }
            return structuredClone(ref);
          }),
      };
    },
  };
}
export type ImportSourceReviewPort = ReturnType<typeof createImportSourceReviewPort>;
export type ImportSourceReviewSession = Awaited<ReturnType<ImportSourceReviewPort['open']>>;
