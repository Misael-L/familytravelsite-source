import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { bookingJson } from './nativeBookingDetails';
import { createPlannerBookingReader } from './plannerBookings';
import type { PlannerCohortBookings } from './plannerCohortBookings';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import type { createPlannerViewReader } from './plannerView';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { transportDocumentState } from './transportDocumentContract';
import {
  newTransportFormDraft,
  transportFormDocument,
  transportFormDraft,
  type TransportFormDay,
} from './transportFormDraft';
import { assertConversionFacts, legacyTransportDraft } from './transportLegacyDraft';
import { createTransportNativeCatalog } from './transportNativeCatalog';

export type TransportNativeRequest = {
  tripId: number | string;
  reservationId?: number | string;
  importing?: boolean;
  automated?: boolean;
};
type Lifetime = {
  qualified?: boolean;
  source?: () => string;
  disposed?: () => boolean;
  refresh?: (trip: string) => Promise<void>;
};
type Reader = ReturnType<typeof createPlannerViewReader>;
type Bookings = Pick<PlannerCohortBookings, 'openTransportDocument' | 'openTransportConversion'>;
type Form =
  Awaited<ReturnType<Bookings['openTransportDocument']>> | Awaited<ReturnType<Bookings['openTransportConversion']>>;
type Dependencies = { repo: FamilyFrontendRepository; reader: Reader; bookings: Bookings; lifetime: Lifetime };
type Registration = { current: () => boolean; add: (fn: () => void) => void; remove: (fn: () => void) => void };
const changed = (message = 'This transport form ended. Original work is preserved.') =>
  new FamilyApiError(409, 'transport_native_changed', message);
/** Explicit candidate only. Default App admission remains a separate release qualification. */
export function createTransportNativePort(
  repo: FamilyFrontendRepository,
  reader: Reader,
  bookings: Bookings,
  lifetime: Lifetime = {}
) {
  let generation = 0;
  const sessions = new Set<() => void>();
  return {
    reset: () => {
      generation++;
      for (const close of sessions) close();
      sessions.clear();
    },
    open: (request: TransportNativeRequest) => {
      const epoch = generation;
      return openTransportForm({ repo, reader, bookings, lifetime }, request, {
        current: () => generation === epoch,
        add: (fn) => {
          sessions.add(fn);
        },
        remove: (fn) => {
          sessions.delete(fn);
        },
      });
    },
  };
}
async function openTransportForm(deps: Dependencies, request: TransportNativeRequest, registration: Registration) {
  const { repo, lifetime } = deps,
    refreshPlanner = lifetime.refresh;
  if (lifetime.qualified !== true || !refreshPlanner || request.importing || request.automated)
    throw changed(
      'Manual transport editing is the qualified path. Imports and automated transit need their complete integration.'
    );
  const source = lifetime.source ?? getSupabaseUrl,
    origin = source(),
    lease = captureReadSession(),
    owner = repo.captureContext(undefined, { revision: false }),
    actor = await repo.session(),
    trip = await repo.tripUuid(request.tripId),
    ids = (await repo.views()).ids,
    native = ids.register('trip', trip);
  let closed = false,
    retire = () => {};
  const current = () => {
    try {
      lease.assertCurrent();
      owner.assertCurrent();
      return (
        !closed &&
        registration.current() &&
        lifetime.disposed?.() !== true &&
        source() === origin &&
        useTripStore.getState().trip?.id === native &&
        repo.getLayer(trip) === 'published'
      );
    } catch {
      return false;
    }
  };
  const fence = async () => {
    if (!current()) throw changed();
    const now = await repo.session();
    if (
      !current() ||
      now.userId !== actor.userId ||
      now.familyId !== actor.familyId ||
      now.personId !== actor.personId ||
      (await repo.views()).ids !== ids
    )
      throw changed();
  };
  const close = () => {
    closed = true;
    retire();
    registration.remove(close);
  };
  registration.add(close);
  const own = (form: Form) => {
    retire = form.close;
  };
  try {
    const loaded = await loadTransportForm(deps, request, { trip, ids, source, fence, current, own });
    await fence();
    return {
      current,
      close,
      days: loaded.days,
      initial: structuredClone(loaded.initial),
      conversion: loaded.conversion,
      originalText: loaded.originalText,
      catalog: createTransportNativeCatalog(trip, fence),
      recovery: createPlannerCommandRecovery(repo, trip, { source, current }),
      refresh: async () => {
        await fence();
        repo.invalidate(trip);
        await refreshPlanner(trip);
        await fence();
      },
      save: transportFormSave({
        form: loaded.form,
        initial: loaded.initial,
        days: loaded.days,
        conversion: loaded.conversion !== null,
        fence,
        saved: (id) => useTripStore.getState().reservations.find((r) => r.id === ids.register('reservation', id)),
      }),
    };
  } catch (e) {
    close();
    throw e;
  }
}
type Opening = {
  trip: string;
  ids: Awaited<ReturnType<FamilyFrontendRepository['views']>>['ids'];
  source: () => string;
  fence: () => Promise<void>;
  current: () => boolean;
  own: (form: Form) => void;
};
async function loadTransportForm(
  { repo, reader, bookings }: Dependencies,
  request: TransportNativeRequest,
  o: Opening
) {
  await o.fence();
  const [view, snapshot] = await Promise.all([
    reader.read(o.trip, 'published'),
    createPlannerBookingReader(repo, () => !o.current(), o.source, true).read(o.trip),
  ]);
  await snapshot.fence();
  await o.fence();
  assertTransportChoices(view, snapshot.packet);
  const p = snapshot.packet,
    bookingId = request.reservationId === undefined ? undefined : o.ids.uuid('reservation', request.reservationId),
    saved = bookingId
      ? snapshot.reservations.find((r) => r.id === o.ids.register('reservation', bookingId))
      : undefined;
  if (bookingId && !saved) throw changed('This booking is no longer in the current Trip.');
  const normalized = saved && (saved as { family_transport_document?: unknown }).family_transport_document;
  const form =
    bookingId && !normalized
      ? await bookings.openTransportConversion({ tripId: o.trip, reservationId: bookingId })
      : await bookings.openTransportDocument({ tripId: o.trip, ...(bookingId ? { reservationId: bookingId } : {}) });
  o.own(form);
  await o.fence();
  if (form.context.observation.trip_revision !== p.trip_revision)
    throw changed('The Trip changed while this transport form opened.');
  const conversion = 'original' in form.context ? form.context : null;
  const initial = await openingTransportDraft(form, o.fence);
  if (
    normalized &&
    bookingJson(transportDocumentState.parse(normalized).document) !==
      bookingJson('state' in form.context ? form.context.state?.document : null)
  )
    throw changed('The saved transport changed while this form opened.');
  return {
    form,
    initial,
    conversion: conversion ? structuredClone(conversion.original) : null,
    originalText: conversion?.original_json ?? null,
    days: p.days.map((d) => ({ id: d.id, day_index: d.day_index, civil_day: d.civil_day })),
  };
}
async function openingTransportDraft(form: Form, fence: () => Promise<void>) {
  if ('original' in form.context) return legacyTransportDraft(form.context, fence);
  return form.context.state ? transportFormDraft(form.context.state.document) : newTransportFormDraft();
}
function assertTransportChoices(
  view: Awaited<ReturnType<Reader['read']>>,
  p: Awaited<ReturnType<ReturnType<typeof createPlannerBookingReader>['read']>>['packet']
) {
  if (
    view.state.trip_revision !== p.trip_revision ||
    view.scope.user_id !== p.user_id ||
    view.scope.person_id !== p.person_id ||
    view.scope.family_id !== p.family_id ||
    view.scope.trip_id !== p.trip_id ||
    bookingJson(view.state.days.map((d) => [d.id, d.day_index, d.civil_day])) !==
      bookingJson(p.days.map((d) => [d.id, d.day_index, d.civil_day]))
  )
    throw changed('The Trip changed while transport choices loaded. Reopen the form.');
}
function transportFormSave({
  form,
  initial,
  days,
  conversion,
  fence,
  saved,
}: {
  form: Form;
  initial: ReturnType<typeof newTransportFormDraft>;
  days: TransportFormDay[];
  conversion: boolean;
  fence: () => Promise<void>;
  saved: (id: string) => import('../../types').Reservation | undefined;
}) {
  let original: { document: ReturnType<typeof transportFormDocument>; note: string } | undefined;
  return async (draft: typeof initial, note: string, confirmed: boolean) => {
    await fence();
    const document = transportFormDocument(draft, days);
    if (conversion) {
      assertConversionFacts(initial, document);
      if (!confirmed || !note.trim() || new TextEncoder().encode(note).length > 4096)
        throw changed('Review the original booking and explain the chosen clocks before converting.');
    }
    const next = { document, note: conversion ? note : '' };
    if (original && bookingJson(original) !== bookingJson(next))
      throw changed('Resolve the original transport save before changing its fields.');
    original ??= structuredClone(next);
    if ('original' in form.context)
      await (form as Awaited<ReturnType<Bookings['openTransportConversion']>>).save(original.document, original.note);
    else await (form as Awaited<ReturnType<Bookings['openTransportDocument']>>).save(original.document);
    await fence();
    const result = saved(original.document.reservation_id);
    if (!result) throw changed('The saved transport needs a complete planner refresh. Retry its original save.');
    return structuredClone(result);
  };
}
export type TransportNativePort = ReturnType<typeof createTransportNativePort>;
export type TransportNativeSession = Awaited<ReturnType<TransportNativePort['open']>>;
