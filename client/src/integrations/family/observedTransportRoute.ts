import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import type { Reservation } from '../../types';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { transportRouteCommand, transportRouteIntent, type TransportRouteIntent } from './transportRouteContract';
import { retainTransportRoute, transportOriginalIdentity } from './transportRouteQueue';
import { createTransportRouteRecovery } from './transportRouteRecovery';
import { familyTransportRouteRepo } from './transportRouteTransport';

/** Qualified form port only. Native controls and their complete companion writers remain gated. */
export async function openObservedTransportRoute(
  repo: FamilyFrontendRepository,
  request: { tripId: number | string; reservationId: number | string },
  hydrate: (trip: string) => Promise<void>,
  lifetime: { qualified?: boolean; disposed: () => boolean; source: () => string }
) {
  if (lifetime.qualified !== true)
    throw new FamilyApiError(
      409,
      'transport_route_admission',
      'Transport editing is not available in this planner session yet.'
    );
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
        'transport_route_changed',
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
      throw new FamilyApiError(409, 'transport_route_changed', 'The original transport account or Trip changed.');
    owner.assertCurrent();
  };
  await fence();
  const context = await familyTransportRouteRepo.context(trip, booking);
  await fence();
  if (
    context.reservation_id !== booking ||
    context.scope.trip_id !== trip ||
    context.scope.user_id !== actor.userId ||
    context.scope.family_id !== actor.familyId ||
    context.scope.person_id !== actor.personId ||
    !context.admission.save
  )
    throw new FamilyApiError(
      403,
      'transport_route_admission',
      'This transport route cannot be edited in the current session.'
    );
  let intent: TransportRouteIntent | undefined, row: QueuedMutation | undefined;
  let inFlight: Promise<Reservation> | undefined;
  return {
    close: () => abort.abort(),
    save: async (route: unknown) => {
      await fence();
      const desired = transportRouteCommand.shape.route.parse(route);
      if (intent && transportOriginalIdentity(desired) !== transportOriginalIdentity(intent.command.route))
        throw new FamilyApiError(
          409,
          'transport_route_retry_changed',
          'Resolve the original transport save before changing it.'
        );
      intent ??= transportRouteIntent.parse({
        format: 'family.transport-route-intent.v1',
        source_url: source,
        command: {
          format: 'family.transport-route.v1',
          operation_id: crypto.randomUUID(),
          reservation_id: booking,
          scope: context.scope,
          observation: context.observation,
          route: desired,
        },
      });
      if (inFlight !== undefined) return inFlight;
      const p = intent;
      const execute = async () => {
        await fence();
        row ??= await retainTransportRoute(owner, p, ids.register('trip', trip));
        await fence();
        const recovery = await createTransportRouteRecovery(repo, row, {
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
            'transport_route_cancelled',
            'This original transport save was cancelled. Open a new form.'
          );
        try {
          await hydrate(trip);
        } catch {
          await fence();
          throw new FamilyApiError(
            409,
            'transport_route_refresh',
            'The route was saved. Retry the original save to refresh its details.'
          );
        }
        await fence();
        const saved = useTripStore.getState().reservations.find((r) => r.id === ids.register('reservation', booking));
        if (!saved)
          throw new FamilyApiError(
            409,
            'transport_route_refresh',
            'The saved route could not be refreshed. Retry the original save.'
          );
        return structuredClone(saved);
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
