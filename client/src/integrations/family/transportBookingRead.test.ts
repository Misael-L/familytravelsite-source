import { expect, it } from 'vitest';
import { transportFixture, transportSnapshot } from '../../../tests/helpers/familyTransportDocuments';
import { FamilyIdentityRegistry } from './identity';
import { projectBooking } from './plannerBookings';
import { checkedTransportBookingView } from './transportBookingRead';
import { FamilyViews } from './views';
const id = (n: number) => `f0260000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = { trip_id: id(1), family_id: id(2), user_id: id(3), person_id: id(4) };
const packet = () => transportSnapshot(transportFixture(), scope);
it('retains the full canonical document and unknown geometry', () => {
  const p = packet(),
    c = checkedTransportBookingView(p),
    row = c.packet.bookings[0];
  const projected = projectBooking(
    row,
    c.packet,
    new FamilyViews(new FamilyIdentityRegistry(scope.user_id)),
    c.documents.get(row.record.id)
  );
  expect(projected.family_transport_document?.document).toEqual(transportFixture());
  expect(projected.family_booking_snapshot.endpoints).toHaveLength(2);
  expect(projected.endpoints).toEqual([]);
  expect(projected.reservation_time).toBeNull();
  expect(projected.reservation_end_time).toBeNull();
});
it('refuses normalized rows without their canonical schedule instead of flattening them', () => {
  const c = checkedTransportBookingView(packet());
  expect(() =>
    projectBooking(c.packet.bookings[0], c.packet, new FamilyViews(new FamilyIdentityRegistry(scope.user_id)))
  ).toThrow('complete transport');
});
it.each(['missing', 'extra', 'duplicate'] as const)('refuses %s canonical documents', (kind) => {
  const p = packet();
  if (kind === 'missing') p.documents = [];
  if (kind === 'extra') p.booking_view.bookings = [];
  if (kind === 'duplicate') p.documents.push(structuredClone(p.documents[0]));
  expect(() => checkedTransportBookingView(p)).toThrow();
});
it.each(['title', 'status', 'notes', 'confirmation_code', 'url'] as const)(
  'refuses a mismatched header %s',
  (field) => {
    const p = packet();
    Object.assign(p.booking_view.bookings[0].record, { [field]: 'Different' });
    expect(() => checkedTransportBookingView(p)).toThrow();
  }
);
it('refuses a document from another Trip or revision', () => {
  let p = packet();
  p.documents[0].trip_id = id(9);
  expect(() => checkedTransportBookingView(p)).toThrow();
  p = packet();
  p.documents[0].trip_revision = 2;
  expect(() => checkedTransportBookingView(p)).toThrow();
});
it('refuses competing legacy endpoint clocks on normalized rows', () => {
  const p = packet();
  Object.assign(p.booking_view.bookings[0].endpoints[0], { local_time: '10:00' });
  expect(() => checkedTransportBookingView(p)).toThrow();
});
it('requires the selected source UUIDs and per-leg reference to agree with owned rows', () => {
  let p = packet();
  Object.assign(p.booking_view.bookings[0].endpoints[0], { airport_id: id(9) });
  expect(() => checkedTransportBookingView(p)).toThrow();
  p = packet();
  p.booking_view.bookings[0].legs[0].confirmation_code = 'Other';
  expect(() => checkedTransportBookingView(p)).toThrow();
});
it('retains numbered-day identity and unknown date while projecting only that day', () => {
  const p = packet(),
    d = p.documents[0].document;
  p.booking_view.days = [{ id: id(8), revision: 1, civil_day: null, day_index: 1, title: null }] as never;
  d.schedule.legs[0].departure.date = { kind: 'day', day_id: id(8), observed_civil_day: null };
  d.schedule.legs[0].departure.local_time = '13:20:30.123456';
  const c = checkedTransportBookingView(p),
    ids = new FamilyIdentityRegistry(scope.user_id),
    projected = projectBooking(c.packet.bookings[0], c.packet, new FamilyViews(ids), c.documents.get(d.reservation_id));
  expect(JSON.parse(projected.metadata ?? '').legs[0].dep_day_id).toBe(ids.register('day', id(8)));
  expect(projected.family_transport_document?.document.schedule.legs[0].departure).toEqual(
    d.schedule.legs[0].departure
  );
  expect(projected.reservation_time).toBeNull();
});
it('refuses stale or foreign day observations', () => {
  const p = packet();
  p.documents[0].document.schedule.legs[0].departure.date = { kind: 'day', day_id: id(8), observed_civil_day: null };
  expect(() => checkedTransportBookingView(p)).toThrow();
  p.booking_view.days = [{ id: id(8), revision: 1, civil_day: '2027-01-01', day_index: 1, title: null }] as never;
  expect(() => checkedTransportBookingView(p)).toThrow();
});
it('retains independent civil dates and zones without borrowing a numbered day', () => {
  const p = packet(),
    d = p.documents[0].document;
  d.schedule.legs[0].departure = {
    date: { kind: 'civil', value: '2027-01-02' },
    local_time: '11:00',
    time_zone: 'Asia/Kathmandu',
    utc_offset_seconds: 20700,
  };
  const c = checkedTransportBookingView(p),
    projected = projectBooking(
      c.packet.bookings[0],
      c.packet,
      new FamilyViews(new FamilyIdentityRegistry(scope.user_id)),
      c.documents.get(d.reservation_id)
    );
  expect(projected.family_transport_document?.document).toEqual(d);
  expect(JSON.parse(projected.metadata ?? '').legs[0].dep_day_id).toBeNull();
  expect(projected.reservation_time).toBeNull();
});
