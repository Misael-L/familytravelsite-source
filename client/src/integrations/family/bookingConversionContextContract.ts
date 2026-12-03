import { z } from 'zod';
import { bookingConversionCommand } from './bookingConversionUnitContract';
import { bookingUnitContext } from './bookingUnitContract';
import { hotelBookingContext } from './hotelBookingUnitContract';
import { hotelLocationContext } from './hotelLocationUnitContract';
import { bookingReferences, bookingVenue, checkBookingReferences } from './ordinaryBookingContract';
import { checkBookingTimingEntry } from './timedBookingReadContract';
import { timedBookingContext, timedBookingDays } from './timedBookingUnitContract';

/** Conversion is a new update operation, not an invented hotel/ordinary context. */
const contextShape = z
  .object({
    ...bookingUnitContext.shape,
    format: z.literal('family.booking-unit-context.v6'),
    action: z.literal('update'),
    state: timedBookingContext.shape.state.unwrap(),
    observation: bookingConversionCommand.shape.observation,
    venue: bookingVenue.nullable(),
    stays: hotelBookingContext.shape.stays,
    linked_stay: hotelBookingContext.shape.linked_stay,
    references: bookingReferences,
    days: timedBookingDays,
    location_impacts: hotelLocationContext.shape.location_impacts,
    location_admission: bookingUnitContext.shape.admission,
    native_controls: z.boolean(),
  })
  .strict();
type Context = z.infer<typeof contextShape>;
export const bookingConversionContext = contextShape.superRefine((c, ctx) => {
  try {
    const { companions_sha256: _companions, locations_sha256: _locations, ...observation } = c.observation;
    bookingUnitContext.parse({
      format: 'family.booking-unit-context.v1',
      action: c.action,
      scope: c.scope,
      reservation_id: c.reservation_id,
      roster: c.roster,
      admission: c.admission,
      native_controls: c.native_controls,
      observation,
      state: { booking: c.state.booking, travelers: c.state.travelers },
    });
    const record = c.state.booking.record;
    if (!['hotel', 'restaurant', 'event', 'tour', 'parking', 'other'].includes(record.type)) throw new Error();
    checkBookingReferences(c.references, c.scope.trip_id);
    checkBookingTimingEntry(
      c.state.booking,
      {
        reservation_id: c.reservation_id,
        timing: c.state.timing,
        legacy_original_retained: c.state.legacy_original_retained,
      },
      c.days,
      true
    );
    if (
      c.days.some((d, i) => d.trip_id !== c.scope.trip_id || d.day_index !== i + 1) ||
      new Set(c.days.map((d) => d.id)).size !== c.days.length
    )
      throw new Error();
    const venue = c.venue ?? { location_id: null, address_text: null };
    if (c.state.venue.location_id !== venue.location_id || c.state.venue.address_text !== venue.address_text)
      throw new Error();
    if (c.venue?.location_id && !c.references.locations.some((l) => l.id === c.venue?.location_id)) throw new Error();
    checkCompanions(c);
    if (new TextEncoder().encode(JSON.stringify(c)).length > 16777216) throw new Error();
  } catch {
    ctx.addIssue({
      code: 'custom',
      message: 'The complete conversion context must bind its actual booking, clocks, venue, stay, roster and Trip.',
    });
  }
});
function checkCompanions(c: Context) {
  if (
    new Set(c.stays.map((s) => s.calendar.stay_id)).size !== c.stays.length ||
    c.stays.some(
      (s) =>
        s.calendar.trip_id !== c.scope.trip_id ||
        !s.calendar.active ||
        s.calendar.trip_revision !== c.observation.trip_revision ||
        s.location.trip_id !== c.scope.trip_id
    )
  )
    throw new Error();
  if (c.linked_stay && c.linked_stay.active !== c.stays.some((s) => s.calendar.stay_id === c.linked_stay?.stay_id))
    throw new Error();
  if (c.state.booking.record.type !== 'hotel' && c.linked_stay) throw new Error();
  const active = c.references.locations
    .filter((l) => !l.deleted_at)
    .map((l) => l.id)
    .sort();
  if (JSON.stringify(active) !== JSON.stringify(c.location_impacts.map((i) => i.location_id))) throw new Error();
  if ((c.location_admission.direct && !c.admission.direct) || (c.location_admission.propose && !c.admission.propose))
    throw new Error();
}
export type BookingConversionContext = z.infer<typeof bookingConversionContext>;
