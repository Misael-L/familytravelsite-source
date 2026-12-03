import { isAxiosError } from 'axios';
import type { PlannerBookingRequest, PlannerBookingSession } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { mutationQueue } from '../../sync/mutationQueue';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureQueueSession } from '../../sync/queueSession';
import type { Reservation } from '../../types';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { bookingJson } from './nativeBookingDetails';
import { openObservedBookingConversion } from './observedBookingConversion';
import { openObservedBookingCreation } from './observedBookingCreation';
import { openObservedBookingEditor } from './observedBookingEditor';
import { openObservedBookingUnit } from './observedBookingUnit';
import { openObservedHotelBookingUnit } from './observedHotelBookingUnit';
import { openObservedTransportConversion } from './observedTransportConversion';
import { openObservedTransportDocument } from './observedTransportDocument';
import { openObservedTransportRoute } from './observedTransportRoute';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';

export class PlannerCohortBookings {
  private epoch = 0;
  private sessions = new Set<() => void>();
  private creationIntegration: boolean | 'native';
  private transportIntegration: boolean;
  private documentIntegration: boolean;
  private conversionIntegration: boolean;
  private unitIntegration: boolean;
  private requireNativeControls: boolean;
  private ordinaryIntegration: boolean;
  private timedIntegration: boolean;
  private hotelIntegration: boolean;
  private bookingConversionIntegration: boolean;
  get conversionMode() {
    return this.bookingConversionIntegration;
  }
  get hotelMode() {
    return this.hotelIntegration;
  }
  get unitMode() {
    return this.unitIntegration;
  }
  get proposalMode() {
    return this.unitIntegration && this.requireNativeControls;
  }
  constructor(
    private repo: FamilyFrontendRepository,
    private hydrate: (trip: number | string) => Promise<void>,
    private disposed: () => boolean,
    private source: () => string = getSupabaseUrl,
    integration:
      | boolean
      | 'native'
      | {
          creation?: boolean | 'native';
          bookingUnits?: boolean;
          requireNativeControls?: boolean;
          ordinaryBookings?: boolean;
          timedBookings?: boolean;
          hotelBookings?: boolean;
          bookingConversions?: boolean;
          transport?: boolean;
          transportDocument?: boolean;
          transportConversion?: boolean;
        } = false
  ) {
    this.creationIntegration = typeof integration === 'object' ? (integration.creation ?? false) : integration;
    this.unitIntegration = typeof integration === 'object' && integration.bookingUnits === true;
    this.requireNativeControls = typeof integration === 'object' && integration.requireNativeControls === true;
    this.bookingConversionIntegration = typeof integration === 'object' && integration.bookingConversions === true;
    this.hotelIntegration = typeof integration === 'object' && integration.hotelBookings === true;
    this.timedIntegration = typeof integration === 'object' && integration.timedBookings === true;
    this.ordinaryIntegration = typeof integration === 'object' && integration.ordinaryBookings === true;
    this.transportIntegration = typeof integration === 'object' && integration.transport === true;
    this.documentIntegration = typeof integration === 'object' && integration.transportDocument === true;
    this.conversionIntegration = typeof integration === 'object' && integration.transportConversion === true;
  }
  reset() {
    this.epoch++;
    for (const close of this.sessions) close();
    this.sessions.clear();
  }
  async openConversion(request: PlannerBookingRequest) {
    const epoch = this.epoch;
    const form = await openObservedBookingConversion(this.repo, request, this.hydrate, {
      qualified: this.bookingConversionIntegration,
      requireNativeControls: this.requireNativeControls,
      source: this.source,
      disposed: () => this.disposed() || epoch !== this.epoch,
    });
    const close = () => {
      form.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    return { ...form, close };
  }
  async openTransportConversion(request: { tripId: number | string; reservationId: number | string }) {
    const epoch = this.epoch;
    const form = await openObservedTransportConversion(this.repo, request, this.hydrate, {
      qualified: this.conversionIntegration,
      source: this.source,
      disposed: () => this.disposed() || epoch !== this.epoch,
    });
    const close = () => {
      form.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    return { ...form, close };
  }
  async openTransportDocument(request: { tripId: number | string; reservationId?: number | string }) {
    const epoch = this.epoch;
    const form = await openObservedTransportDocument(this.repo, request, this.hydrate, {
      qualified: this.documentIntegration,
      source: this.source,
      disposed: () => this.disposed() || epoch !== this.epoch,
    });
    const close = () => {
      form.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    return { ...form, close };
  }
  async openTransportRoute(request: { tripId: number | string; reservationId: number | string }) {
    const epoch = this.epoch;
    const form = await openObservedTransportRoute(this.repo, request, this.hydrate, {
      qualified: this.transportIntegration,
      source: this.source,
      disposed: () => this.disposed() || epoch !== this.epoch,
    });
    const close = () => {
      form.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    return { ...form, close };
  }
  private async openUnit(request: PlannerBookingRequest): Promise<PlannerBookingSession> {
    const epoch = this.epoch;
    const open =
      this.hotelIntegration && (request.original?.type === 'hotel' || (!request.original && request.kind === 'hotel'))
        ? openObservedHotelBookingUnit
        : openObservedBookingUnit;
    const form = await open(this.repo, request, this.hydrate, {
      qualified: true,
      requireNativeControls: this.requireNativeControls,
      ordinary: this.ordinaryIntegration,
      timed: this.timedIntegration,
      source: this.source,
      disposed: () => this.disposed() || epoch !== this.epoch,
    });
    const close = () => {
      form.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    return { ...form, close };
  }
  private async openCreation(request: PlannerBookingRequest): Promise<PlannerBookingSession> {
    const epoch = this.epoch;
    const created = await openObservedBookingCreation(this.repo, request, this.hydrate, {
      disposed: () => this.disposed() || epoch !== this.epoch,
      source: this.source,
      requireNativeControls: this.creationIntegration === 'native',
    });
    const close = () => {
      created.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    return { ...created, close };
  }
  async open(request: PlannerBookingRequest): Promise<PlannerBookingSession> {
    if (this.unitIntegration) return this.openUnit(request);
    const original = request.original;
    if (!original && this.creationIntegration) return this.openCreation(request);
    if (!original)
      throw new FamilyApiError(
        409,
        'booking_create_pending',
        'Creating bookings is not available in this planner session yet.'
      );
    const captured = structuredClone({ ...request, original }),
      owner = captureQueueSession(),
      epoch = this.epoch,
      source = this.source(),
      session = await this.repo.session(),
      ids = (await this.repo.views()).ids,
      trip = await this.repo.tripUuid(captured.tripId),
      layer = this.repo.getLayer(trip);
    let closed = false;
    const fence = async () => {
      owner.assertCurrent();
      const now = await this.repo.session();
      if (
        closed ||
        this.disposed() ||
        epoch !== this.epoch ||
        source !== this.source() ||
        layer !== 'published' ||
        this.repo.getLayer(trip) !== layer ||
        ids !== (await this.repo.views()).ids ||
        now.userId !== session.userId ||
        now.familyId !== session.familyId ||
        now.personId !== session.personId ||
        String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip))
      )
        throw new FamilyApiError(
          409,
          'booking_editor_changed',
          'The original booking session changed. Open the form again.'
        );
      owner.assertCurrent();
    };
    await fence();
    const observed = await openObservedBookingEditor(this.repo, trip, captured.original, captured);
    try {
      await fence();
    } catch (error) {
      observed.close();
      throw error;
    }
    const close = () => {
      closed = true;
      observed.close();
      this.sessions.delete(close);
    };
    this.sessions.add(close);
    let inFlight: Promise<Reservation> | null = null;
    return {
      close,
      save: async (data, effects) => {
        await fence();
        if (isEffectivelyOffline())
          throw new FamilyApiError(
            503,
            'booking_save_offline',
            'Reconnect before saving this booking. Your edits are still here.'
          );
        const command = await observed.prepare(data, effects);
        if (inFlight !== null) return inFlight;
        const execute = async () => {
          await fence();
          await retainBookingIntent(command, ids.register('trip', trip), owner);
          await fence();
          try {
            await observed.save(data, effects);
          } catch (error) {
            await parkKnownBookingRefusal(command, error, owner);
            throw error;
          }
          await fence();
          await acknowledgeBookingIntent(command, owner);
          try {
            await this.hydrate(trip);
          } catch {
            // Fresh coherent read, never an historical acknowledgement row.
            await fence();
            throw new FamilyApiError(
              409,
              'booking_refresh',
              'The booking was saved, but its details could not be refreshed. Retry the original save to refresh them.'
            );
          }
          await fence();
          const saved = useTripStore.getState().reservations.find((r) => r.id === captured.original.id);
          if (!saved)
            throw new FamilyApiError(
              409,
              'booking_refresh',
              'The saved booking could not be refreshed. Retry the original save.'
            );
          return structuredClone(saved);
        };
        inFlight = execute();
        try {
          return await inFlight;
        } finally {
          inFlight = null;
        }
      },
    };
  }
}

type RetainedIntent = Awaited<ReturnType<Awaited<ReturnType<typeof openObservedBookingEditor>>['prepare']>>;
type QueueOwner = ReturnType<typeof captureQueueSession>;
async function retainBookingIntent(command: RetainedIntent, tripId: number, owner: QueueOwner) {
  const db = owner.db;
  await db.transaction('rw', db.mutationQueue, async () => {
    const rows = await db.mutationQueue.toArray();
    owner.assertCurrent();
    const roots = [command.packet.scope.trip_id, String(tripId)].map((key) => '/trips/' + key + '/');
    if (
      rows.some(
        (row) =>
          row.id !== command.packet.operation_id &&
          roots.some(
            (root) => row.url.startsWith(root + 'reservations') || row.url.startsWith(root + 'family/booking-details/')
          )
      )
    )
      throw new FamilyApiError(
        409,
        'booking_pending_intent',
        'Resolve the older booking save before submitting another edit.'
      );
    const prior = rows.find((row) => row.id === command.packet.operation_id);
    if (prior) {
      if (prior.url !== command.url || bookingJson(prior.body) !== bookingJson(command.packet))
        throw new FamilyApiError(
          409,
          'booking_queue_changed',
          'The retained booking save changed. Resolve it before retrying.'
        );
      return;
    }
    await mutationQueue.enqueue({
      id: command.packet.operation_id,
      tripId,
      method: 'POST',
      url: command.url,
      body: command.packet,
    });
    // A retired connection must abort this retention transaction, not adopt the successor session.
    owner.assertCurrent();
  });
  owner.assertCurrent();
}
async function acknowledgeBookingIntent(command: RetainedIntent, owner: QueueOwner) {
  const db = owner.db;
  await db.transaction('rw', db.mutationQueue, async () => {
    const prior = await db.mutationQueue.get(command.packet.operation_id);
    owner.assertCurrent();
    if (!prior) return; // The ordinary queue may already have acknowledged the same original intent.
    if (prior.url !== command.url || bookingJson(prior.body) !== bookingJson(command.packet))
      throw new FamilyApiError(
        409,
        'booking_queue_changed',
        'The retained booking save changed after acknowledgement.'
      );
    await db.mutationQueue.delete(command.packet.operation_id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
}

async function parkKnownBookingRefusal(command: RetainedIntent, error: unknown, owner: QueueOwner) {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (!status || status < 400 || status >= 500 || status === 408 || status === 429) return;
  const db = owner.db;
  await db.transaction('rw', db.mutationQueue, async () => {
    const prior = await db.mutationQueue.get(command.packet.operation_id);
    owner.assertCurrent();
    if (prior?.url === command.url && bookingJson(prior.body) === bookingJson(command.packet))
      await db.mutationQueue.update(prior.id, {
        status: status === 409 ? 'conflict' : 'failed',
        lastError: error instanceof Error ? error.message : 'Booking save refused',
      });
    owner.assertCurrent();
  });
  owner.assertCurrent();
}
