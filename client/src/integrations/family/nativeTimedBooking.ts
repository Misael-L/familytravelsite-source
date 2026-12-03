import type { PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { bookingTimingDraftChoice } from './bookingTimingDraft';
import { bookingUnitFailure } from './bookingUnitContract';
import type { FamilyIdentityRegistry } from './identity';
import { bookingJson, nativeBookingBaseline } from './nativeBookingDetails';
import { nativeOrdinaryBookingFields } from './nativeOrdinaryBooking';
import { ordinaryBookingContext } from './ordinaryBookingContract';
import { timedBookingChanges, timedBookingCreation, type TimedBookingContext } from './timedBookingUnitContract';
/** Complete native payload, explicit temporal intent, and supported companions move together. */
export function nativeTimedBookingFields(
  c: TimedBookingContext,
  request: PlannerBookingRequest,
  data: Record<string, unknown>,
  effects: readonly string[],
  ids: FamilyIdentityRegistry
) {
  const { family_timing, ...base } = data;
  const choice = bookingTimingDraftChoice(c, family_timing);
  if (request.original) {
    const before = nativeBookingBaseline(request.original, request);
    for (const key of ['reservation_time', 'reservation_end_time'])
      if (bookingJson(base[key]) !== bookingJson(before[key]))
        bookingUnitFailure('Use the explicit timing controls to change booking dates and clocks.');
  } else {
    if (!choice) bookingUnitFailure('Complete new booking timing is required.');
    for (const event of ['start', 'end'] as const) {
      const date = choice.intent[event].date;
      base[event === 'start' ? 'reservation_time' : 'reservation_end_time'] =
        date.kind === 'civil'
          ? date.value
          : date.kind === 'day' && choice.intent[event].utc_offset_seconds !== null
            ? date.observed_civil_day
            : null;
    }
  }
  const { days: _days, ...context } = c;
  const { days_sha256: _hash, ...observation } = c.observation;
  const old = ordinaryBookingContext.parse({
    ...context,
    format: 'family.booking-unit-context.v2',
    observation,
    state: c.state ? { booking: c.state.booking, travelers: c.state.travelers, venue: c.state.venue } : null,
  });
  const fields = nativeOrdinaryBookingFields(old, request, base, effects, ids);
  const result = { ...fields, ...(choice ? { timing: choice } : {}) };
  return c.action === 'create' ? timedBookingCreation.parse(result) : timedBookingChanges.parse(result);
}
