import { z } from 'zod';
import { checkedTransportBookingView, transportBookingView } from './transportBookingRead';
import { transportConversionState } from './transportConversionContract';
import { verifyTransportOriginalText } from './transportConversionOperations';
export const transportConversionBookingView = transportBookingView
  .extend({
    format: z.literal('family.transport-booking-view.v2'),
    conversions: z.array(transportConversionState).max(2000),
  })
  .strict()
  .refine(
    (p) => new TextEncoder().encode(JSON.stringify(p)).length <= 8388608,
    'Complete provenance exceeds the read bound.'
  );
const refuse = (): never => {
  throw new Error('Complete transport provenance and current booking facts disagree.');
};
/** A V2 packet cannot be downgraded or published before all preserved text hashes verify. */
export async function checkedTransportConversionBookingView(raw: unknown) {
  const p = transportConversionBookingView.parse(raw);
  const result = checkedTransportBookingView({
    format: 'family.transport-booking-view.v1',
    booking_view: p.booking_view,
    documents: p.documents,
  });
  const conversions = new Map(p.conversions.map((s) => [s.reservation_id, s]));
  if (conversions.size !== p.conversions.length) refuse();
  for (const row of result.packet.bookings) {
    const marker = row.record.conversion_original_sha256,
      original = conversions.get(row.record.id);
    if (marker !== null && (typeof marker !== 'string' || !/^[a-f0-9]{64}$/.test(marker))) refuse();
    if ((marker === null) !== !original || (original && original.original_sha256 !== marker)) refuse();
  }
  for (const s of conversions.values()) {
    if (s.trip_id !== result.packet.trip_id) refuse();
    const current = result.documents.get(s.reservation_id);
    if (
      s.state
        ? JSON.stringify(current) !== JSON.stringify(s.state)
        : result.packet.bookings.some((b) => b.record.id === s.reservation_id)
    )
      refuse();
    await verifyTransportOriginalText(s.original_json, s.original_sha256);
  }
  return { ...result, conversions };
}
