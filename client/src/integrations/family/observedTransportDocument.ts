import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import type { BookingImportSaveReference } from './bookingImportSaveBinding';
import { assertImportedTransportChoice, retainImportedTransportDocument } from './bookingImportTransportBinding';
import type { NativeImportRetention, NativeImportWriter } from './importNativeWriter';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { transportDocument, transportDocumentState } from './transportDocumentContract';
import { transportDocumentIntent, type TransportDocumentIntent } from './transportDocumentOperations';
import { retainTransportDocument, transportDocumentOriginalIdentity } from './transportDocumentQueue';
import { createTransportDocumentRecovery } from './transportDocumentRecovery';
import { familyTransportDocumentRepo } from './transportDocumentTransport';

type DocumentRequest = { tripId: number | string; reservationId?: number | string };
type DocumentLifetime = {
  qualified?: boolean;
  disposed: () => boolean;
  source: () => string;
  importReview?: BookingImportSaveReference;
  nativeImport?: NativeImportWriter;
};
async function captureDocumentSession(
  repo: FamilyFrontendRepository,
  request: DocumentRequest,
  lifetime: DocumentLifetime
) {
  const captured = structuredClone(request),
    base = captureWriteSession(),
    source = lifetime.source(),
    abort = new AbortController();
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(captured.tripId);
  const booking = captured.reservationId === undefined ? undefined : ids.uuid('reservation', captured.reservationId),
    contextOwner = repo.captureContext(trip, { revision: false });
  const assertCurrent = () => {
    base.assertCurrent();
    contextOwner.assertCurrent();
    if (
      abort.signal.aborted ||
      lifetime.disposed() ||
      lifetime.source() !== source ||
      isEffectivelyOffline() ||
      String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip))
    )
      throw new FamilyApiError(
        409,
        'transport_document_changed',
        'The original transport form changed. Nothing was removed.'
      );
  };
  const owner = { ...base, assertCurrent };
  const fence = async () => {
    owner.assertCurrent();
    const now = await repo.session();
    if (
      ids !== (await repo.views()).ids ||
      now.userId !== actor.userId ||
      now.familyId !== actor.familyId ||
      now.personId !== actor.personId ||
      repo.getLayer(trip) !== 'published'
    )
      throw new FamilyApiError(409, 'transport_document_changed', 'The original transport account or Trip changed.');
    owner.assertCurrent();
  };
  return { trip, booking, actor, ids, source, abort, owner, fence };
}

function admissionFailure(status: 403 | 409, message: string) {
  return new FamilyApiError(status, 'transport_document_admission', message);
}
/** Qualified form port only. Native controls and their complete companion writers remain gated. */
export async function openObservedTransportDocument(
  repo: FamilyFrontendRepository,
  request: DocumentRequest,
  hydrate: (trip: string) => Promise<void>,
  lifetime: DocumentLifetime
) {
  if (lifetime.qualified !== true)
    throw admissionFailure(409, 'Transport editing is not available in this planner session yet.');
  const { trip, booking, actor, ids, source, abort, owner, fence } = await captureDocumentSession(
    repo,
    request,
    lifetime
  );
  const importReview = lifetime.importReview && structuredClone(lifetime.importReview);
  const prepareNative = lifetime.nativeImport?.prepare;
  let retainNative: NativeImportRetention | undefined;
  if (lifetime.nativeImport && (importReview || booking))
    throw admissionFailure(409, 'Native import confirmation requires its own creation form.');
  if (importReview && booking) throw admissionFailure(409, 'Retained imports create their own original transport.');
  await fence();
  const context = await familyTransportDocumentRepo.context(trip, booking);
  await fence();
  if (
    context.reservation_id !== (booking ?? null) ||
    context.scope.trip_id !== trip ||
    context.scope.user_id !== actor.userId ||
    context.scope.family_id !== actor.familyId ||
    context.scope.person_id !== actor.personId ||
    !context.admission.save
  )
    throw admissionFailure(403, 'This transport cannot be edited in the current session.');
  let intent: TransportDocumentIntent | undefined, row: QueuedMutation | undefined;
  let inFlight: Promise<ReturnType<typeof transportDocumentState.parse>> | undefined;
  return {
    context: structuredClone(context),
    close: () => abort.abort(),
    save: async (document: unknown) => {
      await fence();
      const desired = transportDocument.parse(document);
      if (booking && desired.reservation_id !== booking)
        throw new FamilyApiError(409, 'transport_document_identity', 'The original transport identity changed.');
      if (importReview) {
        await assertImportedTransportChoice(repo, trip, importReview, desired);
        await fence();
      }
      if (
        intent &&
        transportDocumentOriginalIdentity(desired) !== transportDocumentOriginalIdentity(intent.command.document)
      )
        throw new FamilyApiError(
          409,
          'transport_document_retry_changed',
          'Resolve the original transport save before changing it.'
        );
      const admission = !intent && prepareNative ? await prepareNative(context, desired) : undefined;
      await fence();
      if (!intent) retainNative = admission;
      intent ??= transportDocumentIntent.parse({
        format: 'family.transport-document-intent.v1',
        source_url: source,
        command: {
          format: 'family.transport-document-command.v1',
          operation_id: crypto.randomUUID(),
          mode: context.mode,
          scope: context.scope,
          observation: context.observation,
          document: desired,
        },
      });
      if (transportDocumentOriginalIdentity(desired) !== transportDocumentOriginalIdentity(intent.command.document))
        throw new Error('The concurrent save differs from the frozen original. Recover that original.');
      if (inFlight !== undefined) return inFlight;
      const p = intent;
      const execute = async () => {
        await fence();
        row ??= retainNative
          ? await retainNative(owner, p, ids.register('trip', trip))
          : importReview
            ? await retainImportedTransportDocument(repo, owner, p, ids.register('trip', trip), importReview)
            : await retainTransportDocument(owner, p, ids.register('trip', trip));
        await fence();
        const recovery = await createTransportDocumentRecovery(repo, row, {
          owner,
          source: lifetime.source,
          disposed: lifetime.disposed,
          signal: abort.signal,
        });
        const outcome = await recovery.retry();
        await fence();
        if (outcome.status !== 'committed')
          throw new FamilyApiError(
            409,
            'transport_document_cancelled',
            'This original transport save was cancelled. Open a new form.'
          );
        try {
          await hydrate(trip);
        } catch {
          await fence();
          throw new FamilyApiError(
            409,
            'transport_document_refresh',
            'The transport was saved. Retry the original save to refresh its details.'
          );
        }
        await fence();
        return refreshedTransportState(ids, trip, p.command.document.reservation_id);
      };
      inFlight = execute();
      try {
        return await inFlight;
      } finally {
        inFlight = undefined;
      }
    },
  };
}

function refreshedTransportState(
  ids: Awaited<ReturnType<FamilyFrontendRepository['views']>>['ids'],
  trip: string,
  reservation: string
) {
  const saved = useTripStore.getState().reservations.find((r) => r.id === ids.register('reservation', reservation));
  if (!saved)
    throw new FamilyApiError(
      409,
      'transport_document_refresh',
      'The saved transport could not be refreshed. Retry the original save.'
    );
  const state = transportDocumentState.parse(
    (saved as { family_transport_document?: unknown }).family_transport_document
  );
  if (state.trip_id !== trip || state.document.reservation_id !== reservation)
    throw new FamilyApiError(502, 'transport_document_refresh', 'The refreshed transport belongs to another Trip.');
  return structuredClone(state);
}
