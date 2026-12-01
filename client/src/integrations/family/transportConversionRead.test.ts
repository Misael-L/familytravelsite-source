import { expect, it } from 'vitest';
import { conversionProtocolFixture } from '../../../tests/helpers/familyTransportConversion';
import { checkedTransportConversionBookingView } from './transportConversionRead';
it('retains both live canonical facts and verified original provenance', async () => {
  const f = await conversionProtocolFixture();
  const result = await checkedTransportConversionBookingView(f.view);
  expect(result.packet).toEqual(f.view.booking_view);
  expect(result.conversions.get(f.state.reservation_id)).toEqual(f.state);
});
it('retains deleted originals without inventing a current booking', async () => {
  const f = await conversionProtocolFixture();
  const original = { ...f.state, state: null };
  const result = await checkedTransportConversionBookingView({
    ...f.view,
    booking_view: { ...f.view.booking_view, bookings: [] },
    documents: [],
    conversions: [original],
  });
  expect(result.conversions.get(f.state.reservation_id)).toEqual(original);
});
it('accepts an explicit unconverted Trip with null markers', async () => {
  const f = await conversionProtocolFixture();
  const view = {
    ...f.view,
    conversions: [],
    booking_view: {
      ...f.view.booking_view,
      bookings: f.view.booking_view.bookings.map((b) => ({
        ...b,
        record: { ...b.record, conversion_original_sha256: null },
      })),
    },
  };
  expect((await checkedTransportConversionBookingView(view)).conversions.size).toBe(0);
});
for (const marker of [undefined, 1, false, 'bad'])
  it('refuses a missing or malformed provenance marker', async () => {
    const f = await conversionProtocolFixture();
    f.view.booking_view.bookings[0].record.conversion_original_sha256 = marker as string;
    await expect(checkedTransportConversionBookingView(f.view)).rejects.toThrow();
  });
it('refuses omitting a marked original', async () => {
  const f = await conversionProtocolFixture();
  await expect(checkedTransportConversionBookingView({ ...f.view, conversions: [] })).rejects.toThrow();
});
it('refuses duplicate originals', async () => {
  const f = await conversionProtocolFixture();
  await expect(checkedTransportConversionBookingView({ ...f.view, conversions: [f.state, f.state] })).rejects.toThrow();
});
it('refuses silently clearing the marker', async () => {
  const f = await conversionProtocolFixture();
  const row = f.view.booking_view.bookings[0];
  const view = {
    ...f.view,
    booking_view: {
      ...f.view.booking_view,
      bookings: [{ ...row, record: { ...row.record, conversion_original_sha256: null } }],
    },
  };
  await expect(checkedTransportConversionBookingView(view)).rejects.toThrow();
});
it('refuses a mismatched original digest', async () => {
  const f = await conversionProtocolFixture();
  f.view.booking_view.bookings[0].record.conversion_original_sha256 = 'a'.repeat(64);
  await expect(checkedTransportConversionBookingView(f.view)).rejects.toThrow();
});
it('refuses a matching marker with corrupted preserved bytes', async () => {
  const f = await conversionProtocolFixture();
  f.state.original_sha256 = 'a'.repeat(64);
  f.view.booking_view.bookings[0].record.conversion_original_sha256 = f.state.original_sha256;
  await expect(checkedTransportConversionBookingView(f.view)).rejects.toThrow('digest');
});
it('refuses mixing current states from different revisions', async () => {
  const f = await conversionProtocolFixture();
  f.state.state = structuredClone(f.state.state);
  f.state.state.trip_revision++;
  await expect(checkedTransportConversionBookingView(f.view)).rejects.toThrow();
});
it('refuses an old aggregate packet as a complete provenance read', async () => {
  const f = await conversionProtocolFixture();
  await expect(
    checkedTransportConversionBookingView({ ...f.view, format: 'family.transport-booking-view.v1' })
  ).rejects.toThrow();
});
