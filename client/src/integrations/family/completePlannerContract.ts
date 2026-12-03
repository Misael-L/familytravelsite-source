import { z } from 'zod';
import { bookingConversionRegistry, checkBookingConversionRegistry } from './bookingConversionReadContract';
import { bookingCreationScope } from './bookingCreationContract';
import { checkHotelBookingVenue, completeHotelBookingVenues } from './hotelBookingReadContract';
import { bookingJson } from './nativeBookingDetails';
import { bookingReferences, bookingVenue, checkBookingReferences } from './ordinaryBookingContract';
import { locationId } from './planLocationContract';
import type { PlannerBookingView } from './plannerBookingContract';
import { assertBookingCalendar, validatePlannerBookingRows } from './plannerBookings';
import { checkedPlannerView, plannerViewSchema, type PlannerScope } from './plannerViewContract';
import { FamilyApiError } from './repository';
import { stayManagementView } from './stayChangeContract';
import { checkCompleteBookingTimings, completeBookingTimings } from './timedBookingReadContract';
import { checkedTransportTransferBookingView, transportTransferBookingView } from './transportTransferRead';
const link = z
  .object({ reservation_id: locationId, stay_id: locationId, state: z.enum(['active', 'retained']) })
  .strict();
export const completePlannerView = z
  .object({
    format: z.literal('family.complete-planner-view.v1'),
    scope: bookingCreationScope,
    revision: z.number().int().positive().safe(),
    planner: plannerViewSchema,
    transport: transportTransferBookingView,
    lodgings: stayManagementView,
    stay_links: z.array(link).max(2000),
  })
  .strict();
export type CompletePlannerView = z.infer<typeof completePlannerView>;
const canonicalIds = z
  .array(locationId)
  .max(2000)
  .refine(
    (ids) => ids.every((id, i) => id === id.toLowerCase() && (i === 0 || ids[i - 1] < id)),
    'Distinct sorted canonical Person identities required'
  );
export const completeBookingPlannerView = completePlannerView
  .extend({
    format: z.literal('family.complete-planner-view.v2'),
    booking_roster: z
      .array(
        z
          .object({
            person_id: locationId,
            display_name: z.string(),
            is_guest: z.boolean(),
            active: z.boolean(),
          })
          .strict()
      )
      .max(2000),
    booking_allocations: z.array(z.object({ reservation_id: locationId, person_ids: canonicalIds }).strict()).max(2000),
  })
  .strict();
export const completeOrdinaryBookingPlannerView = completeBookingPlannerView
  .extend({
    format: z.literal('family.complete-planner-view.v3'),
    booking_venues: z.array(z.object({ reservation_id: locationId, venue: bookingVenue }).strict()).max(2000),
    booking_references: bookingReferences,
  })
  .strict();
export const completeTimedBookingPlannerView = completeOrdinaryBookingPlannerView
  .extend({
    format: z.literal('family.complete-planner-view.v4'),
    booking_timings: completeBookingTimings,
  })
  .strict();
export const completeHotelBookingPlannerView = completeTimedBookingPlannerView
  .extend({ format: z.literal('family.complete-planner-view.v5'), booking_venues: completeHotelBookingVenues })
  .strict();
export const completeConversionBookingPlannerView = completeHotelBookingPlannerView
  .extend({
    format: z.literal('family.complete-planner-view.v6'),
    booking_conversion_provenance: bookingConversionRegistry,
    booking_conversion_provenance_count: z.number().int().nonnegative().max(2000),
  })
  .strict();
type ReadView =
  | CompletePlannerView
  | z.infer<typeof completeBookingPlannerView>
  | z.infer<typeof completeOrdinaryBookingPlannerView>
  | z.infer<typeof completeTimedBookingPlannerView>
  | z.infer<typeof completeHotelBookingPlannerView>
  | z.infer<typeof completeConversionBookingPlannerView>;
const same = (a: unknown, b: unknown) => bookingJson(a) === bookingJson(b);
const refused = (): never => {
  throw new FamilyApiError(
    502,
    'complete_planner_inconsistent',
    'The complete planner facts disagree. Reload the Trip.'
  );
};
type Planner = ReturnType<typeof checkedPlannerView>;
type Lodging = CompletePlannerView['lodgings']['stays'][number];
function checkScope(view: ReadView, p: Planner, b: PlannerBookingView, scope: PlannerScope) {
  const l = view.lodgings;
  if (
    scope.layer !== 'published' ||
    !same(view.scope, l.scope) ||
    Object.entries(scope).some(([k, v]) => view.scope[k as keyof typeof view.scope] !== v) ||
    view.revision !== p.state.trip_revision ||
    view.revision !== b.trip_revision ||
    view.revision !== l.revision ||
    ['trip_id', 'family_id', 'user_id', 'person_id'].some(
      (k) => b[k as keyof typeof b] !== view.scope[k as keyof typeof view.scope]
    )
  )
    refused();
}
function checkStay(s: Lodging, view: ReadView, p: Planner, b: PlannerBookingView) {
  const location = p.state.locations.find((r) => r.id === s.location.id);
  if (
    s.calendar.trip_id !== view.scope.trip_id ||
    s.calendar.trip_revision !== view.revision ||
    !s.calendar.active ||
    !same(location, s.location)
  )
    refused();
  const dates = s.calendar.dates;
  if (dates.kind === 'trip_days')
    for (const day of [dates.arrival, dates.departure]) {
      const actual = p.state.days.find((r) => r.id === day.id);
      if (!actual || actual.day_index !== day.day_index || actual.civil_day !== day.civil_day) refused();
    }
  checkStayBooking(s, view, b);
  if (s.arrival) {
    const visit = p.state.visits.find((v) => v.id === s.arrival?.id);
    if (
      !visit ||
      visit.plan_location_id !== s.location.id ||
      visit.trip_day_id !== s.arrival.day_id ||
      visit.revision !== s.arrival.revision ||
      visit.deleted_at !== null ||
      !s.arrival.active
    )
      refused();
  }
}
function checkStayBooking(s: Lodging, view: ReadView, b: PlannerBookingView) {
  if (!s.booking) {
    if (view.stay_links.some((r) => r.stay_id === s.calendar.stay_id && r.state === 'active')) refused();
    return;
  }
  const row = b.bookings.find((r) => r.record.id === s.booking?.record.id),
    bound = view.stay_links.find((r) => r.reservation_id === s.booking?.record.id);
  if (!row || row.record.type !== 'hotel' || !bound || bound.state !== 'active' || bound.stay_id !== s.calendar.stay_id)
    refused();
  // V3 adds these transport-only markers to every record. The lodging reader
  // returns the underlying booking row; compare all other fields without loss.
  const {
    conversion_original_sha256: original,
    copy_origin_retained: copied,
    booking_conversion_history_count: _history,
    booking_conversion_copy_retained: _origin,
    ...record
  } = row.record;
  if (original !== null || copied !== false || !same(s.booking, { record, dates: row.dates })) refused();
}
function checkLinks(view: ReadView, b: PlannerBookingView) {
  const links = new Map(view.stay_links.map((r) => [r.reservation_id, r]));
  if (
    links.size !== view.stay_links.length ||
    new Set(view.stay_links.map((r) => r.stay_id)).size !== view.stay_links.length ||
    new Set(view.lodgings.stays.map((s) => s.calendar.stay_id)).size !== view.lodgings.stays.length
  )
    refused();
  const bookings = new Map(b.bookings.map((r) => [r.record.id, r]));
  for (const bound of links.values()) {
    if (bookings.get(bound.reservation_id)?.record.type !== 'hotel') refused();
    const s = view.lodgings.stays.find((r) => r.calendar.stay_id === bound.stay_id);
    if (bound.state === 'active' ? !s || s.booking?.record.id !== bound.reservation_id : !!s) refused();
  }
}
type OrdinaryView =
  | z.infer<typeof completeOrdinaryBookingPlannerView>
  | z.infer<typeof completeTimedBookingPlannerView>
  | z.infer<typeof completeHotelBookingPlannerView>
  | z.infer<typeof completeConversionBookingPlannerView>;
function checkOrdinaryBooking(
  row: PlannerBookingView['bookings'][number],
  venue: z.infer<typeof bookingVenue> | undefined,
  view: OrdinaryView
) {
  if (
    !venue ||
    (venue.location_id && !view.booking_references.locations.some((l) => l.id === venue.location_id)) ||
    (row.record.schedule_item_id && !view.booking_references.visits.some((v) => v.id === row.record.schedule_item_id))
  )
    refused();
  if (
    (venue.location_id || venue.address_text) &&
    (!['restaurant', 'event', 'tour', 'parking', 'other'].includes(row.record.type) ||
      row.record.place_id ||
      row.record.hotel_id)
  )
    refused();
}
function checkOrdinaryFacts(view: OrdinaryView, p: Planner, b: PlannerBookingView) {
  checkBookingReferences(view.booking_references, view.scope.trip_id);
  const venues = new Map<string, z.infer<typeof bookingVenue> | null>(
    view.booking_venues.map((v) => [v.reservation_id, v.venue] as const)
  );
  if (venues.size !== view.booking_venues.length || venues.size !== b.bookings.length) refused();
  for (const row of b.bookings) {
    const venue = venues.get(row.record.id);
    if (
      ['family.complete-planner-view.v5', 'family.complete-planner-view.v6'].includes(view.format) &&
      row.record.type === 'hotel'
    )
      checkHotelBookingVenue(
        row,
        venue,
        view.booking_references,
        view.lodgings.stays,
        view.stay_links.find((l) => l.reservation_id === row.record.id)
      );
    else checkOrdinaryBooking(row, venue ?? undefined, view);
  }
  for (const l of p.state.locations)
    if (
      !same(
        l,
        view.booking_references.locations.find((r) => r.id === l.id)
      )
    )
      refused();
  for (const visit of p.state.visits) {
    const ref = view.booking_references.visits.find((r) => r.id === visit.id);
    if (
      !ref ||
      ['revision', 'plan_location_id', 'trip_day_id', 'deleted_at'].some(
        (k) => ref[k as keyof typeof ref] !== visit[k as keyof typeof visit]
      )
    )
      refused();
  }
}
export async function checkedCompletePlannerView(raw: unknown, scope: PlannerScope) {
  if (new TextEncoder().encode(JSON.stringify(raw)).length > 16777216) refused();
  const view = z
      .discriminatedUnion('format', [
        completePlannerView,
        completeBookingPlannerView,
        completeOrdinaryBookingPlannerView,
        completeTimedBookingPlannerView,
        completeHotelBookingPlannerView,
        completeConversionBookingPlannerView,
      ])
      .parse(raw),
    p = checkedPlannerView(view.planner, scope),
    transport = await checkedTransportTransferBookingView(view.transport),
    b = transport.packet;
  checkScope(view, p, b, scope);
  validatePlannerBookingRows(b);
  assertBookingCalendar(b, p.state);
  checkLinks(view, b);
  if (view.format !== 'family.complete-planner-view.v1') {
    const roster = new Set(view.booking_roster.map((r) => r.person_id));
    const allocations = new Set(view.booking_allocations.map((a) => a.reservation_id));
    if (
      roster.size !== view.booking_roster.length ||
      allocations.size !== view.booking_allocations.length ||
      allocations.size !== b.bookings.length ||
      b.bookings.some((r) => !allocations.has(r.record.id)) ||
      view.booking_allocations.some((a) => a.person_ids.some((id) => !roster.has(id)))
    )
      refused();
  }
  if ('booking_references' in view) checkOrdinaryFacts(view, p, b);
  if ('booking_timings' in view)
    checkCompleteBookingTimings(
      view.booking_timings,
      b,
      p.state.days,
      view.format === 'family.complete-planner-view.v6'
    );
  if (view.format === 'family.complete-planner-view.v6')
    checkBookingConversionRegistry(view.booking_conversion_provenance, view.booking_conversion_provenance_count, b);
  for (const s of view.lodgings.stays) checkStay(s, view, p, b);
  return { view, planner: p, transport };
}
