import { extractBookingFiles } from '@family/backend/booking-import';
import { File as NativeFile } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { parsedItemToDraft } from '../../components/Planner/parsedItemToDraft';
import { familyImportPreview } from './bookingImportPreview';

const file = (name: string, value: unknown) =>
  new NativeFile([`<script type="application/ld+json">${JSON.stringify(value)}</script>`], name) as unknown as File;
describe('Family source facts reach the review draft', () => {
  it('retains cross-zone clocks, subminute precision and the original decimal quote through extraction, preview and form draft', async () => {
    const doc = {
      '@type': 'FlightReservation',
      totalPrice: '801.7600',
      priceCurrency: 'USD',
      reservationFor: {
        name: 'Flight',
        departureTime: '2026-12-20T00:00:12.123456-05:00',
        arrivalTime: '2026-12-21T09:30:45+09:00',
      },
    };
    const parsed = await extractBookingFiles([file('flight.html', doc)]);
    const preview = familyImportPreview(parsed.items[0], 0),
      draft = parsedItemToDraft(preview);
    expect(preview.source).toEqual({ fileName: 'flight.html', index: 0, fileIndex: 0 });
    expect(draft.reservation_time).toBe(doc.reservationFor.departureTime);
    expect(draft.reservation_end_time).toBe(doc.reservationFor.arrivalTime);
    expect(draft.endpoints?.[0]).toMatchObject({
      local_date: '2026-12-20',
      local_time: '00:00:12.123456',
      timezone: null,
    });
    expect(draft.endpoints?.[1]).toMatchObject({ local_date: '2026-12-21', local_time: '09:30:45', timezone: null });
    expect(draft.metadata).toMatchObject({ price: '801.7600', priceCurrency: 'USD' });
    expect(preview.needs_review).toBe(true);
    expect(draft.id).toBeUndefined();
  });
  it('retains the hotel address, date-only range and requested stay facts without creating anything', async () => {
    const doc = {
      '@type': 'LodgingReservation',
      reservationNumber: 'HTL123',
      checkinTime: '2026-12-20',
      checkoutTime: '2026-12-22',
      reservationFor: { name: 'Hotel', address: 'Booked address' },
    };
    const result = await extractBookingFiles([file('hotel.html', doc)]),
      draft = parsedItemToDraft(familyImportPreview(result.items[0], 0));
    expect(draft.reservation_time).toBe('2026-12-20');
    expect(draft.reservation_end_time).toBe('2026-12-22');
    expect(draft._venue).toEqual({ name: 'Hotel', address: 'Booked address' });
    expect(draft._accommodation).toEqual({ check_in: '2026-12-20', check_out: '2026-12-22', confirmation: 'HTL123' });
    expect(draft.id).toBeUndefined();
  });
  it('retains an incomplete quoted price for explicit correction instead of supplying a currency', async () => {
    const doc = { '@type': 'EventReservation', totalPrice: '1.234,50', reservationFor: { name: 'Event' } };
    const result = await extractBookingFiles([file('event.html', doc)]),
      preview = familyImportPreview(result.items[0], 0);
    expect(preview.metadata).toMatchObject({ price: '1.234,50', priceCurrency: null });
    expect(result.warnings).toHaveLength(2);
    expect(preview.needs_review).toBe(true);
  });
  it('does not manufacture hotel companions for a document without dates', async () => {
    const result = await extractBookingFiles([
      file('hotel.html', { '@type': 'LodgingReservation', reservationFor: { name: 'Hotel' } }),
    ]);
    const preview = familyImportPreview(result.items[0], 0);
    expect(preview._accommodation).toEqual({});
    expect(preview.reservation_time).toBeNull();
    expect(preview.reservation_end_time).toBeNull();
  });
});
