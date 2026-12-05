import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import type { PlannerBookingRequest, PlannerBookingSession } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { retainImportedBookingUnit, type BookingImportSaveReference } from './bookingImportSaveBinding';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { familyBookingUnitRepo } from './bookingUnitTransport';
import {
  bookingUnitOriginal as bookingUnitIntent,
  type BookingUnitAnyContext as BookingUnitContext,
  type BookingUnitOriginal as BookingUnitIntent,
} from './bookingUnitVersions';
import type { NativeImportRetention, NativeImportWriter } from './importNativeWriter';
import { nativeBookingUnitFields, nativeBookingUnitPeople } from './nativeBookingUnit';
import { nativeOrdinaryBookingFields } from './nativeOrdinaryBooking';
import { nativeTimedBookingFields } from './nativeTimedBooking';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { createStayCommandFence } from './stayCommandFence';

type CompleteOriginal = NonNullable<PlannerBookingRequest['original']> & {
  family_hotel_booking?: import('./hotelBookingProjection').HotelBookingSnapshot;
  family_booking_snapshot?: { record: Record<string, unknown>; dates: unknown };
  family_booking_allocation?: { person_ids: string[]; trip_revision: number };
  family_booking_venue?: { venue: unknown; trip_revision: number };
  family_booking_timing?: {
    reservation_id: string;
    timing: unknown;
    legacy_original_retained: boolean;
    trip_revision: number;
  };
};
function checkOriginal(c: BookingUnitContext, request: PlannerBookingRequest) {
  if (!request.original) return;
  const original = request.original as CompleteOriginal;
  const record = original.family_booking_snapshot?.record;
  if (!record || !original.family_booking_allocation || !c.state)
    bookingUnitFailure('Reload this booking with its complete traveler selection before editing.');
  const {
    conversion_original_sha256: _original,
    copy_origin_retained: _copy,
    booking_conversion_history_count: _history,
    booking_conversion_copy_retained: _origin,
    ...base
  } = record;
  if (c.format === 'family.booking-unit-context.v6') return checkConversionOriginal(c, original, base);
  const expected = {
    booking: { record: base, dates: original.family_booking_snapshot.dates },
    travelers: original.family_booking_allocation.person_ids,
    ...(['family.booking-unit-context.v2', 'family.booking-unit-context.v3'].includes(c.format)
      ? { venue: original.family_booking_venue?.venue }
      : {}),
    ...(c.format === 'family.booking-unit-context.v3'
      ? {
          timing: original.family_booking_timing?.timing,
          legacy_original_retained: original.family_booking_timing?.legacy_original_retained,
        }
      : {}),
  };
  checkHotelOriginal(c, original);
  if (
    c.format === 'family.booking-unit-context.v3' &&
    (original.family_booking_timing?.reservation_id !== c.reservation_id ||
      original.family_booking_timing?.trip_revision !== c.observation.trip_revision)
  )
    bookingUnitFailure('Reload the complete original booking timing before editing.');
  if (
    bookingUnitOriginalIdentity(expected) !== bookingUnitOriginalIdentity(c.state) ||
    original.family_booking_allocation.trip_revision !== c.observation.trip_revision
  )
    bookingUnitFailure('The booking or Trip changed before this form opened. Reload it before editing.');
}

function checkConversionOriginal(
  c: import('./bookingConversionContextContract').BookingConversionContext,
  original: CompleteOriginal,
  base: Record<string, unknown>
) {
  const timing = original.family_booking_timing;
  const venue = original.type === 'hotel' ? original.family_hotel_booking?.venue : original.family_booking_venue?.venue;
  const expected = {
    booking: { record: base, dates: original.family_booking_snapshot.dates },
    travelers: original.family_booking_allocation.person_ids,
    venue: venue ?? { location_id: null, address_text: null },
    timing: timing?.timing,
    legacy_original_retained: timing?.legacy_original_retained,
  };
  if (
    !timing ||
    timing.reservation_id !== c.reservation_id ||
    timing.trip_revision !== c.observation.trip_revision ||
    original.family_booking_allocation.trip_revision !== c.observation.trip_revision ||
    bookingUnitOriginalIdentity(expected) !== bookingUnitOriginalIdentity(c.state) ||
    (original.type === 'hotel' &&
      (!original.family_hotel_booking ||
        original.family_hotel_booking.trip_revision !== c.observation.trip_revision ||
        bookingUnitOriginalIdentity(original.family_hotel_booking.linked_stay) !==
          bookingUnitOriginalIdentity(c.linked_stay)))
  )
    bookingUnitFailure('Reload the complete saved booking, timing and stay relationship before conversion.');
}

function checkHotelOriginal(
  c: BookingUnitContext,
  original: NonNullable<PlannerBookingRequest['original']> & {
    family_hotel_booking?: import('./hotelBookingProjection').HotelBookingSnapshot;
  }
) {
  if (
    c.format === 'family.booking-unit-context.v5' &&
    (!original.family_hotel_booking ||
      original.family_hotel_booking.trip_revision !== c.observation.trip_revision ||
      bookingUnitOriginalIdentity(original.family_hotel_booking.venue) !== bookingUnitOriginalIdentity(c.hotel_venue) ||
      bookingUnitOriginalIdentity(original.family_hotel_booking.linked_stay) !==
        bookingUnitOriginalIdentity(c.linked_stay))
  )
    bookingUnitFailure('Reload the complete hotel venue and stay link before editing.');
}

type BookingUnitLifetime = {
  qualified: boolean;
  requireNativeControls?: boolean;
  ordinary?: boolean;
  timed?: boolean;
  hotel?: boolean;
  conversion?: boolean;
  disposed: () => boolean;
  source: () => string;
  auth?: typeof stayAuthIdentity;
  importReview?: BookingImportSaveReference;
  nativeImport?: NativeImportWriter;
};
function checkBookingUnitOpening(request: PlannerBookingRequest, lifetime: BookingUnitLifetime) {
  if (lifetime.nativeImport && (lifetime.importReview || request.original))
    bookingUnitFailure('Native import confirmation requires its own creation form.');
  if (lifetime.conversion && !request.original) bookingUnitFailure('A conversion requires a saved booking.');
  if (!lifetime.qualified) bookingUnitFailure('Booking traveler editing is not admitted in this planner session.');
}
export async function captureBookingUnitForm(
  repo: FamilyFrontendRepository,
  request: PlannerBookingRequest,
  lifetime: BookingUnitLifetime
) {
  checkBookingUnitOpening(request, lifetime);
  const captured = structuredClone(request),
    base = captureWriteSession(),
    origin = lifetime.source(),
    abort = new AbortController();
  const actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(request.tripId);
  const reservation = captured.original ? ids.uuid('reservation', captured.original.id) : crypto.randomUUID();
  const contextOwner = repo.captureContext(trip, { revision: false });
  const check = () => {
    base.assertCurrent();
    contextOwner.assertCurrent();
    if (
      abort.signal.aborted ||
      lifetime.disposed() ||
      lifetime.source() !== origin ||
      isEffectivelyOffline() ||
      ids !== repo.knownViews()?.ids ||
      repo.getLayer(trip) !== 'published' ||
      String(useTripStore.getState().trip?.id) !== String(ids.register('trip', trip))
    )
      bookingUnitFailure('The original booking form, account or server ended. Your original work remains retained.');
  };
  const openingFence = async () => {
    check();
    const now = await repo.session();
    check();
    if (now.userId !== actor.userId || now.familyId !== actor.familyId || now.personId !== actor.personId)
      bookingUnitFailure('The original booking actor changed.');
  };
  await openingFence();
  const ordinary =
    lifetime.ordinary === true &&
    (!captured.original || ['restaurant', 'event', 'tour', 'parking', 'other'].includes(captured.original.type));
  const c = await familyBookingUnitRepo.context(trip, reservation, captured.original ? 'update' : 'create', ordinary, {
    conversion: lifetime.conversion === true,
    timed: ordinary && lifetime.timed === true,
    hotel:
      lifetime.hotel === true &&
      (captured.original?.type === 'hotel' || (!captured.original && captured.kind === 'hotel')),
  });
  await openingFence();
  if (lifetime.requireNativeControls && c.native_controls !== true)
    bookingUnitFailure('This server has not admitted the complete booking controls. Your original work is kept.');
  if (
    c.reservation_id !== reservation ||
    c.scope.trip_id !== trip ||
    c.scope.user_id !== actor.userId ||
    c.scope.family_id !== actor.familyId ||
    c.scope.person_id !== actor.personId ||
    (!c.admission.direct && !c.admission.propose)
  )
    bookingUnitFailure('This booking is not available to the current actor.');
  checkOriginal(c, captured);
  const fence = createStayCommandFence(
    c.scope,
    repo,
    lifetime.auth ?? stayAuthIdentity,
    check,
    () =>
      new FamilyApiError(
        409,
        'booking_unit_session',
        'The original booking sign-in changed. Check or cancel its original.'
      )
  );
  await fence(true);
  const owner = { ...base, assertCurrent: check };
  return { captured, origin, trip, ids, reservation, c, fence, owner, abort };
}
function newBookingUnitIntent(
  c: BookingUnitContext,
  origin: string,
  reservation: string,
  desired: { publication: 'direct' | 'propose'; booking: unknown; travelers: string[] }
) {
  return bookingUnitIntent.parse({
    format:
      c.format === 'family.booking-unit-context.v3'
        ? 'family.booking-unit-intent.v3'
        : c.format === 'family.booking-unit-context.v2'
          ? 'family.booking-unit-intent.v2'
          : 'family.booking-unit-intent.v1',
    source_url: origin,
    command: {
      format:
        c.format === 'family.booking-unit-context.v3'
          ? 'family.booking-unit.v3'
          : c.format === 'family.booking-unit-context.v2'
            ? 'family.booking-unit.v2'
            : 'family.booking-unit.v1',
      operation_id: crypto.randomUUID(),
      reservation_id: reservation,
      scope: c.scope,
      observation: c.observation,
      action: c.action,
      ...desired,
    },
  });
}
/** Opt-in complete form path. Published startup and old v1 originals retain their own protocols. */
export async function openObservedBookingUnit(
  repo: FamilyFrontendRepository,
  request: PlannerBookingRequest,
  hydrate: (trip: string) => Promise<void>,
  lifetime: BookingUnitLifetime
): Promise<PlannerBookingSession> {
  const { captured, origin, trip, ids, reservation, c, fence, owner, abort } = await captureBookingUnitForm(
    repo,
    request,
    lifetime
  );
  if (
    c.format === 'family.booking-unit-context.v4' ||
    c.format === 'family.booking-unit-context.v5' ||
    c.format === 'family.booking-unit-context.v6'
  )
    bookingUnitFailure('Use the qualified whole-unit hotel form for this booking context.');
  const importReview = lifetime.importReview && structuredClone(lifetime.importReview);
  const prepareNative = lifetime.nativeImport?.prepare;
  let retainNative: NativeImportRetention | undefined;
  let intent: BookingUnitIntent | undefined, row: QueuedMutation | undefined;
  let flight: ReturnType<NonNullable<PlannerBookingSession['unit']>['save']> | undefined;
  const unit: NonNullable<PlannerBookingSession['unit']> = {
    initialTravelers: (c.state?.travelers ?? []).map((id) => ids.register('person', id)),
    publication: c.admission.direct ? 'direct' : 'propose',
    ...(c.format === 'family.booking-unit-context.v3' ? { timing: structuredClone(c) } : {}),
    save: async (data, effects, selected) => {
      await fence();
      if (!Array.isArray(selected)) bookingUnitFailure('The complete explicit traveler selection is required.');
      const fields =
          c.format === 'family.booking-unit-context.v3'
            ? nativeTimedBookingFields(c, captured, data, effects, ids)
            : c.format === 'family.booking-unit-context.v2'
              ? nativeOrdinaryBookingFields(c, captured, data, effects, ids)
              : nativeBookingUnitFields(c, captured, data, effects),
        travelers = nativeBookingUnitPeople(ids, selected, c.roster);
      if (
        intent &&
        bookingUnitOriginalIdentity({ booking: fields, travelers }) !==
          bookingUnitOriginalIdentity({ booking: intent.command.booking, travelers: intent.command.travelers })
      )
        bookingUnitFailure('Retry the original booking and travelers unchanged, or resolve that original first.');
      const desired = { publication: unit.publication, booking: fields, travelers };
      const admission = !intent && prepareNative ? await prepareNative(c, desired) : undefined;
      await fence();
      if (!intent) retainNative = admission;
      intent ??= newBookingUnitIntent(c, origin, reservation, desired);
      if (
        bookingUnitOriginalIdentity(desired) !==
        bookingUnitOriginalIdentity({
          publication: intent.command.publication,
          booking: intent.command.booking,
          travelers: intent.command.travelers,
        })
      )
        throw new Error('The concurrent save differs from the frozen original. Recover that original.');
      if (flight !== undefined) return flight;
      const p = intent;
      const execute = async () => {
        await fence();
        row ??= retainNative
          ? await retainNative(owner, p, ids.register('trip', trip))
          : importReview
            ? await retainImportedBookingUnit(repo, owner, p, ids.register('trip', trip), importReview)
            : await retainBookingUnit(owner, p, ids.register('trip', trip));
        await fence();
        const recovery = await createBookingUnitRecovery(repo, row, {
          owner,
          source: lifetime.source,
          disposed: lifetime.disposed,
          signal: abort.signal,
          auth: lifetime.auth,
        });
        const result = await recovery.retry();
        await fence();
        if (!['committed', 'proposed'].includes(result.status))
          bookingUnitFailure('This booking proposal or save is cancelled or rejected. Open a new form.');
        try {
          await hydrate(trip);
        } catch {
          await fence();
          bookingUnitFailure('The booking decision is confirmed. Retry the unchanged original to refresh its details.');
        }
        await fence();
        if (result.status === 'proposed') return { status: 'proposed' as const, operationId: p.command.operation_id };
        const saved = useTripStore
          .getState()
          .reservations.find((r) => r.id === ids.register('reservation', reservation));
        if (
          !saved ||
          !('family_booking_allocation' in saved) ||
          (c.format === 'family.booking-unit-context.v3' && !('family_booking_timing' in saved))
        )
          bookingUnitFailure('The confirmed booking has no complete refreshed traveler selection. Retry its original.');
        return { status: 'committed' as const, reservation: structuredClone(saved) };
      };
      flight = execute();
      try {
        return await flight;
      } finally {
        flight = undefined;
      }
    },
  };
  return {
    close: () => abort.abort(),
    unit,
    save: async () => bookingUnitFailure('Use the complete booking form with its explicit traveler selection.'),
  };
}
