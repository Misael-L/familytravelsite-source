import { z } from 'zod';
import { checkedTransportConversionBookingView, transportConversionBookingView } from './transportConversionRead';
import { transportCopyOrigin } from './transportTransferContract';
export const transportTransferBookingView = z
  .object({
    ...transportConversionBookingView.shape,
    format: z.literal('family.transport-booking-view.v3'),
    copy_origins: z.array(transportCopyOrigin).max(2000),
  })
  .strict()
  .refine(
    (p) => new TextEncoder().encode(JSON.stringify(p)).length <= 8388608,
    'Complete transfer read exceeds its bound.'
  );
const refuse = (): never => {
  throw new Error('Copy lineage and current booking facts disagree.');
};
export async function checkedTransportTransferBookingView(raw: unknown) {
  const p = transportTransferBookingView.parse(raw);
  const result = await checkedTransportConversionBookingView({
    format: 'family.transport-booking-view.v2',
    booking_view: p.booking_view,
    documents: p.documents,
    conversions: p.conversions,
  });
  const origins = new Map(p.copy_origins.map((o) => [o.reservation_id, o]));
  if (origins.size !== p.copy_origins.length) refuse();
  for (const row of result.packet.bookings) {
    const marker = row.record.copy_origin_retained;
    if (
      typeof marker !== 'boolean' ||
      marker !== origins.has(row.record.id) ||
      (marker && result.conversions.has(row.record.id))
    )
      refuse();
  }
  for (const o of origins.values()) {
    if (o.trip_id !== result.packet.trip_id || result.conversions.has(o.reservation_id)) refuse();
    if (
      o.state
        ? JSON.stringify(o.state) !== JSON.stringify(result.documents.get(o.reservation_id))
        : result.packet.bookings.some((b) => b.record.id === o.reservation_id)
    )
      refuse();
  }
  return { ...result, origins };
}
