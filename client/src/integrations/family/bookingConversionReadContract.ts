import { z } from 'zod';
import { locationId } from './planLocationContract';
import type { PlannerBookingView } from './plannerBookingContract';

const kind = z.enum(['hotel', 'restaurant', 'event', 'tour', 'parking', 'other']);
export const bookingConversionSource = z
  .object({
    trip_id: locationId,
    reservation_id: locationId,
    last_conversion_operation_id: locationId.nullable(),
    inherited_copy_retained: z.boolean(),
  })
  .strict()
  .refine((s) => s.last_conversion_operation_id !== null || s.inherited_copy_retained);
export const bookingConversionEvent = z
  .object({
    operation_id: locationId,
    sequence: z.number().int().positive().safe(),
    from_type: kind,
    to_type: kind,
    reason: z.string().refine((s) => !!s && s === s.trim() && new TextEncoder().encode(s).length <= 2000),
    actor_person_id: locationId,
    recorded_at: z.string().datetime({ offset: true }),
  })
  .strict()
  .refine((e) => (e.from_type === 'hotel') !== (e.to_type === 'hotel'));
export const bookingConversionRegistry = z
  .array(
    z
      .object({
        reservation_id: locationId,
        state: z.enum(['active', 'deleted']),
        events: z.array(bookingConversionEvent).max(2000),
        copy_origin: z
          .object({ source_retained: z.literal(true), source: bookingConversionSource.nullable() })
          .strict()
          .nullable(),
      })
      .strict()
  )
  .max(2000);

const refuse = (): never => {
  throw new Error('The complete booking conversion provenance disagrees.');
};
function checkCurrentMarker(
  row: PlannerBookingView['bookings'][number] | undefined,
  entry: z.infer<typeof bookingConversionRegistry>[number]
) {
  if ((entry.state === 'active') !== !!row || (!row && !entry.events.length && !entry.copy_origin)) refuse();
  if (
    row &&
    (row.record.booking_conversion_history_count !== entry.events.length ||
      row.record.booking_conversion_copy_retained !== (entry.copy_origin !== null))
  )
    refuse();
}
/** Raw private snapshots never belong in this controlled public registry. */
export function checkBookingConversionRegistry(
  entries: z.infer<typeof bookingConversionRegistry>,
  count: number,
  bookings: PlannerBookingView
) {
  const rows = new Map(bookings.bookings.map((r) => [r.record.id, r]));
  const seen = new Set<string>(),
    operations = new Set<string>();
  if (count !== entries.length) refuse();
  for (const [i, entry] of entries.entries()) {
    if (seen.has(entry.reservation_id) || (i > 0 && entries[i - 1].reservation_id >= entry.reservation_id)) refuse();
    seen.add(entry.reservation_id);
    checkCurrentMarker(rows.get(entry.reservation_id), entry);
    for (const [n, event] of entry.events.entries()) {
      if (operations.has(event.operation_id) || event.sequence !== n + 1) refuse();
      operations.add(event.operation_id);
    }
    const source = entry.copy_origin?.source;
    if (source && (source.trip_id === bookings.trip_id || source.reservation_id === entry.reservation_id)) refuse();
  }
  if (bookings.bookings.some((r) => !seen.has(r.record.id))) refuse();
}
