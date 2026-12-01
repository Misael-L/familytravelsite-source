import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { bookingJson } from './nativeBookingDetails';
import { locationId } from './planLocationContract';
import type { PlannerBookingView } from './plannerBookingContract';
import { assertBookingCalendar, validatePlannerBookingRows } from './plannerBookings';
import { checkedPlannerView, plannerViewSchema, type PlannerScope } from './plannerViewContract';
import { FamilyApiError } from './repository';
import { stayManagementView } from './stayChangeContract';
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
function checkScope(view: CompletePlannerView, p: Planner, b: PlannerBookingView, scope: PlannerScope) {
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
function checkStay(s: Lodging, view: CompletePlannerView, p: Planner, b: PlannerBookingView) {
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
function checkStayBooking(s: Lodging, view: CompletePlannerView, b: PlannerBookingView) {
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
  const { conversion_original_sha256: original, copy_origin_retained: copied, ...record } = row.record;
  if (original !== null || copied !== false || !same(s.booking, { record, dates: row.dates })) refused();
}
function checkLinks(view: CompletePlannerView, b: PlannerBookingView) {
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
export async function checkedCompletePlannerView(raw: unknown, scope: PlannerScope) {
  if (new TextEncoder().encode(JSON.stringify(raw)).length > 16777216) refused();
  const view = completePlannerView.parse(raw),
    p = checkedPlannerView(view.planner, scope),
    transport = await checkedTransportTransferBookingView(view.transport),
    b = transport.packet;
  checkScope(view, p, b, scope);
  validatePlannerBookingRows(b);
  assertBookingCalendar(b, p.state);
  checkLinks(view, b);
  for (const s of view.lodgings.stays) checkStay(s, view, p, b);
  return { view, planner: p, transport };
}
