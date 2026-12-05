import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { familyBookingUnitRepo } from './bookingUnitTransport';
import { type FamilyFrontendRepository } from './repository';
import { transportDocumentState } from './transportDocumentContract';
import { newTransportFormDraft, transportFormDraft } from './transportFormDraft';
import {
  transportProposalCommand,
  transportProposalIntent,
  type TransportProposalIntent,
} from './transportProposalContract';
import { captureTransportProposalSession, type TransportProposalLifetime } from './transportProposalSession';

/** Candidate form engine. Installation in native controls is separately qualified. */
export async function openObservedTransportProposal(
  repo: FamilyFrontendRepository,
  request: { tripId: string | number; reservationId?: string | number; createReservationId?: string },
  hydrate: (trip: string) => Promise<void>,
  lifetime: TransportProposalLifetime
) {
  const captured = structuredClone(request);
  const { trip, ids, origin, abort, opening, bind, owner } = await captureTransportProposalSession(
    repo,
    captured.tripId,
    lifetime
  );
  const reservation =
    captured.reservationId === undefined
      ? (captured.createReservationId ?? crypto.randomUUID())
      : ids.uuid('reservation', captured.reservationId);
  const action = captured.reservationId === undefined ? 'create' : 'update';
  const workspace = lifetime.workspace
    ? await familyBookingUnitRepo.transportWorkspace(trip, reservation, action)
    : undefined;
  const context = workspace?.context ?? (await familyBookingUnitRepo.transportContext(trip, reservation, action));
  await opening();
  if (
    (!context.admission.direct && !context.admission.propose) ||
    (lifetime.requireNativeControls !== false && !context.native_controls)
  )
    bookingUnitFailure('The current server has not admitted this complete transport opening.');
  const fence = bind(context.scope);
  await fence(true);
  const initial = context.state ? transportFormDraft(context.state.document) : newTransportFormDraft();
  initial.reservation_id = reservation;
  if (lifetime.nativeImport && action !== 'create')
    bookingUnitFailure('Native import requires a fresh complete creation context.');
  let retainNative: import('./importNativeWriter').NativeImportRetention | undefined;
  let original: TransportProposalIntent | undefined,
    row: QueuedMutation | undefined,
    flight: Promise<Awaited<ReturnType<Awaited<ReturnType<typeof createBookingUnitRecovery>>['retry']>>> | undefined;
  type Desired = { publication: 'direct' | 'propose'; document: unknown; travelers: string[] };
  const prepare = (desired: Desired) => {
    if (!context.admission[desired.publication]) bookingUnitFailure('Choose a currently allowed publication.');
    const command = transportProposalCommand.parse({
      ...desired,
      format: 'family.booking-unit.v7',
      action: context.action,
      operation_id: original?.command.operation_id ?? crypto.randomUUID(),
      reservation_id: reservation,
      scope: context.scope,
      observation: context.observation,
    });
    if (command.travelers.some((id) => !context.roster.includes(id)))
      bookingUnitFailure('Every selected Person must belong to the current Trip roster.');
    const next = transportProposalIntent.parse({
      format: 'family.booking-unit-intent.v7',
      source_url: origin,
      command,
    });
    if (original && bookingUnitOriginalIdentity(original) !== bookingUnitOriginalIdentity(next))
      bookingUnitFailure('Resolve the exact original transport save before changing its publication or fields.');
    return next;
  };
  return {
    scope: structuredClone(context.scope),
    context: structuredClone(context),
    workspace: workspace && structuredClone(workspace),
    current: transportCurrent(owner),
    initial: structuredClone(initial),
    close: () => abort.abort(),
    validate: prepare,
    save: async (desired: Desired) => {
      await fence(true);
      const next = prepare(desired);
      if (lifetime.nativeImport) retainNative ??= await lifetime.nativeImport.prepare(context, desired);
      const retain = retainNative ?? retainBookingUnit;
      original ??= next;
      if (flight !== undefined) return flight;
      const p = original;
      const execute = async () => {
        await fence(true);
        row ??= await retain(owner, p, ids.register('trip', trip));
        await fence(true);
        const recovery = await createBookingUnitRecovery(repo, row, {
          owner,
          source: lifetime.source,
          disposed: lifetime.disposed,
          signal: abort.signal,
          auth: lifetime.auth,
        });
        const result = await recovery.retry();
        await fence(true);
        if (!['committed', 'proposed'].includes(result.status))
          bookingUnitFailure('This original transport was rejected or cancelled. Open a separate new form.');
        try {
          await hydrate(trip);
        } catch {
          await fence(true);
          bookingUnitFailure('The transport decision is retained. Retry its original save to refresh the Trip.');
        }
        await fence(true);
        if (result.status === 'committed') {
          const saved = useTripStore
            .getState()
            .reservations.find((r) => r.id === ids.register('reservation', reservation));
          const state = transportDocumentState.parse(
            (saved as { family_transport_document?: unknown } | undefined)?.family_transport_document
          );
          if (state.trip_id !== trip || state.document.reservation_id !== reservation)
            bookingUnitFailure('The refreshed transport belongs to another booking. Keep the original.');
        }
        return result;
      };
      const pending = execute();
      flight = pending;
      try {
        return await pending;
      } finally {
        if (flight === pending) flight = undefined;
      }
    },
  };
}

function transportCurrent(owner: { assertCurrent: () => void }) {
  return () => {
    try {
      owner.assertCurrent();
      return true;
    } catch {
      return false;
    }
  };
}
