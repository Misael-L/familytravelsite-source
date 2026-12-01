import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import {
  checkedTransportConversionState,
  transportConversionIntent,
  type TransportConversionIntent,
} from './transportConversionOperations';
import { retainTransportConversion, transportConversionOriginalIdentity } from './transportConversionQueue';
import { createTransportConversionRecovery } from './transportConversionRecovery';
import { familyTransportConversionRepo } from './transportConversionTransport';
import { transportDocument, transportDocumentState } from './transportDocumentContract';

type ConversionRequest = { tripId: number | string; reservationId: number | string };
type ConversionLifetime = { qualified?: boolean; disposed: () => boolean; source: () => string };
async function captureConversionSession(
  repo: FamilyFrontendRepository,
  request: ConversionRequest,
  lifetime: ConversionLifetime
) {
  const captured = structuredClone(request),
    base = captureWriteSession(),
    source = lifetime.source(),
    abort = new AbortController();
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(captured.tripId);
  const booking = ids.uuid('reservation', captured.reservationId),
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
        'transport_conversion_changed',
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
      throw new FamilyApiError(409, 'transport_conversion_changed', 'The original transport account or Trip changed.');
    owner.assertCurrent();
  };
  return { trip, booking, actor, ids, source, abort, owner, fence };
}

async function refreshedConversion(saved: unknown, trip: string, booking: string, fence: () => Promise<void>) {
  const state = transportDocumentState.parse(
    (saved as { family_transport_document?: unknown }).family_transport_document
  );
  if (state.trip_id !== trip || state.document.reservation_id !== booking)
    throw new FamilyApiError(502, 'transport_conversion_refresh', 'The refreshed transport belongs to another Trip.');
  const conversion = await checkedTransportConversionState(
    (saved as { family_transport_conversion?: unknown }).family_transport_conversion
  );
  await fence();
  if (
    conversion.trip_id !== trip ||
    conversion.reservation_id !== booking ||
    !conversion.state ||
    transportConversionOriginalIdentity(conversion.state) !== transportConversionOriginalIdentity(state)
  )
    throw new FamilyApiError(502, 'transport_conversion_refresh', 'The refreshed original and transport disagree.');
  return structuredClone(conversion);
}
function admissionFailure(status: 403 | 409, message: string) {
  return new FamilyApiError(status, 'transport_conversion_admission', message);
}
/** Qualified form port only. Native controls and their complete companion writers remain gated. */
export async function openObservedTransportConversion(
  repo: FamilyFrontendRepository,
  request: ConversionRequest,
  hydrate: (trip: string) => Promise<void>,
  lifetime: ConversionLifetime
) {
  if (lifetime.qualified !== true)
    throw admissionFailure(409, 'Transport editing is not available in this planner session yet.');
  const { trip, booking, actor, ids, source, abort, owner, fence } = await captureConversionSession(
    repo,
    request,
    lifetime
  );
  await fence();
  const context = await familyTransportConversionRepo.context(trip, booking);
  await fence();
  if (
    context.reservation_id !== (booking ?? null) ||
    context.scope.trip_id !== trip ||
    context.scope.user_id !== actor.userId ||
    context.scope.family_id !== actor.familyId ||
    context.scope.person_id !== actor.personId ||
    !context.admission.convert
  )
    throw admissionFailure(403, 'This transport cannot be edited in the current session.');
  let intent: TransportConversionIntent | undefined, row: QueuedMutation | undefined;
  let inFlight: Promise<Awaited<ReturnType<typeof checkedTransportConversionState>>> | undefined;
  return {
    context: structuredClone(context),
    close: () => abort.abort(),
    save: async (document: unknown, resolution_note: string) => {
      await fence();
      const desired = transportDocument.parse(document);
      if (booking && desired.reservation_id !== booking)
        throw new FamilyApiError(409, 'transport_conversion_identity', 'The original transport identity changed.');
      if (
        intent &&
        transportConversionOriginalIdentity({ document: desired, resolution_note }) !==
          transportConversionOriginalIdentity({
            document: intent.command.document,
            resolution_note: intent.command.resolution_note,
          })
      )
        throw new FamilyApiError(
          409,
          'transport_conversion_retry_changed',
          'Resolve the original transport save before changing it.'
        );
      intent ??= transportConversionIntent.parse({
        format: 'family.transport-conversion-intent.v1',
        source_url: source,
        command: {
          format: 'family.transport-conversion-command.v1',
          operation_id: crypto.randomUUID(),
          scope: context.scope,
          observation: context.observation,
          document: desired,
          resolution_note,
        },
      });
      if (inFlight !== undefined) return inFlight;
      const p = intent;
      const execute = async () => {
        await fence();
        row ??= await retainTransportConversion(owner, p, ids.register('trip', trip));
        await fence();
        const recovery = await createTransportConversionRecovery(repo, row, {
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
            'transport_conversion_cancelled',
            'This original transport save was cancelled. Open a new form.'
          );
        try {
          await hydrate(trip);
        } catch {
          await fence();
          throw new FamilyApiError(
            409,
            'transport_conversion_refresh',
            'The transport was saved. Retry the original save to refresh its details.'
          );
        }
        await fence();
        const saved = useTripStore
          .getState()
          .reservations.find((r) => r.id === ids.register('reservation', p.command.document.reservation_id));
        if (!saved)
          throw new FamilyApiError(
            409,
            'transport_conversion_refresh',
            'The saved transport could not be refreshed. Retry the original save.'
          );
        return refreshedConversion(saved, trip, p.command.document.reservation_id, fence);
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
