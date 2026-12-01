import { expect, it } from 'vitest';
import { transferFixture } from '../../../tests/helpers/familyTransportTransfer';
import { checkedTransportTransferBookingView } from './transportTransferRead';
it('preserves copied current facts and an authorized reference without embedding the old original', async () => {
  const f = await transferFixture();
  const result = await checkedTransportTransferBookingView(f.view);
  expect(result.origins.get(f.origin.reservation_id)).toEqual(f.origin);
  expect(result.packet).toEqual(f.view.booking_view);
  expect(f.document.header.confirmation_code).toBeNull();
  expect(f.document.route.legs.every((l) => l.confirmation_code === null)).toBe(true);
});
it('keeps lineage present when its original reference is restricted', async () => {
  const f = await transferFixture();
  const origin = { ...f.origin, original: null };
  expect(
    (await checkedTransportTransferBookingView({ ...f.view, copy_origins: [origin] })).origins.get(
      origin.reservation_id
    )?.original
  ).toBeNull();
});
it('keeps deleted copy lineage without inventing a live booking', async () => {
  const f = await transferFixture();
  const origin = { ...f.origin, state: null };
  expect(
    (
      await checkedTransportTransferBookingView({
        ...f.view,
        booking_view: { ...f.view.booking_view, bookings: [] },
        documents: [],
        copy_origins: [origin],
      })
    ).origins.get(origin.reservation_id)
  ).toEqual(origin);
});
for (const marker of [undefined, null, 1, 'true', false])
  it('refuses an absent or inconsistent live copy marker', async () => {
    const f = await transferFixture();
    const b = f.view.booking_view.bookings[0];
    await expect(
      checkedTransportTransferBookingView({
        ...f.view,
        booking_view: {
          ...f.view.booking_view,
          bookings: [{ ...b, record: { ...b.record, copy_origin_retained: marker } }],
        },
      })
    ).rejects.toThrow();
  });
it('refuses silently omitting marked lineage', async () => {
  const f = await transferFixture();
  await expect(checkedTransportTransferBookingView({ ...f.view, copy_origins: [] })).rejects.toThrow();
});
it('refuses duplicate lineage', async () => {
  const f = await transferFixture();
  await expect(
    checkedTransportTransferBookingView({ ...f.view, copy_origins: [f.origin, f.origin] })
  ).rejects.toThrow();
});
it('refuses a different Trip or live state in lineage', async () => {
  const f = await transferFixture();
  await expect(
    checkedTransportTransferBookingView({ ...f.view, copy_origins: [{ ...f.origin, trip_id: f.source.state.trip_id }] })
  ).rejects.toThrow();
  await expect(
    checkedTransportTransferBookingView({
      ...f.view,
      copy_origins: [{ ...f.origin, state: { ...f.origin.state, trip_revision: 4 } }],
    })
  ).rejects.toThrow();
});
it('refuses a reference to the copied booking as its own original', async () => {
  const f = await transferFixture();
  await expect(
    checkedTransportTransferBookingView({
      ...f.view,
      copy_origins: [{ ...f.origin, original: { trip_id: f.origin.trip_id, reservation_id: f.origin.reservation_id } }],
    })
  ).rejects.toThrow();
});
it('does not accept v2 as a complete lineage read', async () => {
  const f = await transferFixture();
  await expect(
    checkedTransportTransferBookingView({ ...f.view, format: 'family.transport-booking-view.v2' })
  ).rejects.toThrow();
});
it('retains direct conversion provenance on a v3 Trip without copy lineage', async () => {
  const f = await transferFixture();
  const source = f.source.view;
  const view = {
    ...source,
    format: 'family.transport-booking-view.v3',
    copy_origins: [],
    booking_view: {
      ...source.booking_view,
      bookings: source.booking_view.bookings.map((b) => ({
        ...b,
        record: { ...b.record, copy_origin_retained: false },
      })),
    },
  };
  expect((await checkedTransportTransferBookingView(view)).conversions.get(f.source.state.reservation_id)).toEqual(
    f.source.state
  );
});
