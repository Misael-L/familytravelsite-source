import { z } from 'zod';
import type { Reservation } from '../../types';
import { bookingCreationScope } from './bookingCreationContract';
import { checkedCompletePlannerView, completeConversionBookingPlannerView } from './completePlannerContract';
import { bookingJson } from './nativeBookingDetails';
import { locationId } from './planLocationContract';
import type { PlannerScope } from './plannerViewContract';
import { FamilyApiError } from './repository';

export const bookingLifecycleState = z
  .object({
    format: z.literal('family.booking-lifecycle-state.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    revision: z.number().int().nonnegative().safe(),
    trashed_at: z.string().datetime({ offset: true }).nullable(),
    trashed_by_person_id: locationId.nullable(),
  })
  .strict()
  .refine(
    (s) => (s.trashed_at === null) === (s.trashed_by_person_id === null) && (s.revision !== 0 || s.trashed_at === null),
    'A Trash state requires a retained generation, timestamp and actor'
  );

export const completeLifecyclePlannerView = z
  .object({
    format: z.literal('family.complete-planner-view.v7'),
    scope: bookingCreationScope,
    revision: z.number().int().positive().safe(),
    complete: completeConversionBookingPlannerView,
    lifecycle: z.array(bookingLifecycleState).max(2000),
    native_controls: z.literal(false),
  })
  .strict();

/** Native release grammar is separate: v7 with native_controls=true remains invalid. */
export const nativeLifecyclePlannerView = completeLifecyclePlannerView.extend({
  format: z.literal('family.complete-planner-view.v8'),
  native_controls: z.literal(true),
});

/** A checked complete source plus the native retained set; never an authority grant. */
export type BookingLifecycleSnapshot = {
  view: z.infer<typeof completeLifecyclePlannerView> | z.infer<typeof nativeLifecyclePlannerView>;
  retainedReservations: Reservation[];
};

const refuse = (): never => {
  throw new FamilyApiError(
    502,
    'booking_lifecycle_read_inconsistent',
    'The booking Trash state disagrees with this Trip. Reload the Trip.'
  );
};

/** Candidate grammar only. All source facts stay intact; this does not admit a writer or replace a production read. */
export async function checkedLifecyclePlannerView(raw: unknown, scope: PlannerScope, native = false) {
  if (new TextEncoder().encode(JSON.stringify(raw)).length > 20971520) refuse();
  const view = (native ? nativeLifecyclePlannerView : completeLifecyclePlannerView).parse(raw);
  if (view.revision !== view.complete.revision || bookingJson(view.scope) !== bookingJson(view.complete.scope))
    refuse();
  const complete = await checkedCompletePlannerView(view.complete, scope);
  const bookings = new Set(complete.transport.packet.bookings.map((b) => b.record.id));
  const seen = new Set<string>();
  const activeReservationIds: string[] = [],
    trashedReservationIds: string[] = [];
  if (view.lifecycle.length !== bookings.size) refuse();
  for (const [i, state] of view.lifecycle.entries()) {
    const id = state.reservation_id;
    if (
      state.trip_id !== view.scope.trip_id ||
      id !== id.toLowerCase() ||
      !bookings.has(id) ||
      seen.has(id) ||
      (i > 0 && view.lifecycle[i - 1].reservation_id >= id)
    )
      refuse();
    seen.add(id);
    if (state.trashed_at !== null) {
      if (view.complete.stay_links.some((l) => l.reservation_id === id && l.state === 'active')) refuse();
      const row = complete.transport.packet.bookings.find((b) => b.record.id === id);
      if (
        row?.record.schedule_item_id &&
        complete.planner.state.visits.some((v) => v.id === row.record.schedule_item_id && v.deleted_at === null)
      )
        refuse();
      trashedReservationIds.push(id);
    } else activeReservationIds.push(id);
  }
  return { view, complete, activeReservationIds, trashedReservationIds };
}
