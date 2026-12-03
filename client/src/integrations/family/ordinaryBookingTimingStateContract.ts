import { z } from 'zod';
import {
  ordinaryBookingTiming,
  ordinaryBookingTimingArithmetic,
  ordinaryBookingTimingResult,
} from './ordinaryBookingTimingContract';
import { locationId } from './planLocationContract';

/** Private storage projection. A future complete read must bind Trip/booking identity and authority. */
export const ordinaryBookingTimingState = z
  .object({
    format: z.literal('family.ordinary-booking-timing-state.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    revision: z.number().int().positive().safe(),
    intent: ordinaryBookingTiming,
    derived: ordinaryBookingTimingResult,
  })
  .strict()
  .superRefine((s, ctx) => {
    if (!ordinaryBookingTiming.safeParse(s.intent).success) return;
    const expected = ordinaryBookingTimingArithmetic(s.intent);
    for (const field of Object.keys(expected) as (keyof typeof expected)[])
      if (expected[field] !== s.derived[field])
        ctx.addIssue({ code: 'custom', path: ['derived', field], message: 'Timing projection disagrees with intent.' });
  });

export type OrdinaryBookingTimingState = z.infer<typeof ordinaryBookingTimingState>;
