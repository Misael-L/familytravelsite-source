import 'fake-indexeddb/auto';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import packets from '../../../tests/helpers/fixtures/hotelBookingForms.json';
import locations from '../../../tests/helpers/fixtures/hotelLocationUnits.json';
import { cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import type { PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { BookingReviewProposalDetails } from './BookingReviewProposalDetails';
import { HotelBookingFields } from './HotelBookingFields';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import {
  currentHotelStay,
  hotelBookingHeaderData,
  hotelPublicationAllowed,
  openingHotelBooking,
  prepareHotelBooking,
  type HotelBookingDraft,
} from './hotelBookingDraft';
import { hotelLocationContext, hotelLocationIntent } from './hotelLocationUnitContract';
const context = () => hotelLocationContext.parse(structuredClone(packets.saved_context));
const request = (c = context()): PlannerBookingRequest => ({
  tripId: 1,
  original: c.state
    ? ({
        id: 1,
        type: 'hotel',
        title: c.state.booking.record.title,
        status: c.state.booking.record.status,
        confirmation_number: c.state.booking.record.confirmation_code ?? '',
        notes: c.state.booking.record.notes ?? '',
        url: c.state.booking.record.url ?? '',
      } as PlannerBookingRequest['original'])
    : null,
  places: [],
  accommodations: [],
  withCheckInEnd: true,
  kind: 'hotel',
});
const fields = (c = context()) =>
  hotelBookingHeaderData(request(c).original ?? { type: 'hotel', title: 'New undated hotel', status: 'pending' });
const prepare = (d: HotelBookingDraft, c = context(), extra = {}) =>
  prepareHotelBooking(c, request(c), { ...fields(c), family_hotel: d, ...extra }, []);
afterEach(cleanup);
it.each([
  'author_view',
  'reviewer_view',
  'after_review_view',
  'patch_review_view',
  'v4_review_view',
  'mixed_review_view',
] as const)('accepts the complete actual local API %s without changing its bytes', (key) => {
  expect(bookingReviewWorkspaceView.parse(packets[key])).toEqual(packets[key]);
});
it('new hotels remain fully undated and do not invent a stay, location, arrival or pin', () => {
  const c = hotelLocationContext.parse(packets.new_context),
    d = openingHotelBooking(c),
    p = prepare(d, c);
  expect(p.booking).toMatchObject({
    type: 'hotel',
    dates: { start_date: null, end_date: null },
    venue: { location_id: null, address_text: null },
  });
  expect(p.hotel.kind).toBe('retain');
  expect(p.location.kind).toBe('retain');
});
it('keeps existing dates, addresses, legacy metadata and all stay guidance untouched by omission', () => {
  const c = context(),
    d = openingHotelBooking(c),
    p = prepare(d, c, { notes: 'Only reservation notes' });
  expect(p.booking).toEqual({ notes: 'Only reservation notes' });
  expect(p.hotel.kind).toBe('retain');
  expect(p.location.kind).toBe('retain');
  expect(d.stay_notes).toBe(currentHotelStay(c).fields.notes);
  expect(d.dates.start_date).toBeNull();
});
it('independent reservation dates and address do not change the stay', () => {
  const d = openingHotelBooking(context());
  Object.assign(d, {
    dates: { start_date: null, end_date: '2027-06-20' },
    venue_action: 'set',
    venue_address: 'Own address',
  });
  expect(prepare(d)).toMatchObject({
    booking: { dates: { start_date: null, end_date: '2027-06-20' }, venue: { address_text: 'Own address' } },
    hotel: { kind: 'retain' },
  });
});
it('explicit venue clear is classified while retain omits venue', () => {
  const d = openingHotelBooking(context());
  Object.assign(d, { venue_action: 'set', venue_location_id: '', venue_address: '' });
  expect(prepare(d).booking).toEqual({ venue: { location_id: null, address_text: null } });
});
it('editing stay notes keeps the original window, seconds, overnight offset and zone', () => {
  const c = context(),
    d = openingHotelBooking(c);
  Object.assign(d, { stay_action: 'update', stay_notes: 'Stay note only' });
  const p = prepare(d, c);
  expect(p.booking).toEqual({});
  expect(p.hotel).toMatchObject({
    kind: 'update',
    changes: { notes: 'Stay note only' },
    arrival: { policy: 'preserve' },
  });
  expect(p.hotel.kind === 'update' && Object.keys(p.hotel.changes)).toEqual(['notes']);
});
it('complete phone guidance includes check-in window end and the next-day choice', () => {
  const d = openingHotelBooking(context());
  Object.assign(d, {
    stay_action: 'update',
    check_in_time: '16:00',
    check_in_window_end: '02:00',
    check_out_time: '12:15',
    window_next_day: true,
    time_zone: 'UTC',
  });
  expect(prepare(d).hotel).toMatchObject({
    changes: {
      check_in_time: '16:00:00',
      check_in_window_end: '02:00:00',
      check_out_time: '12:15:00',
      time_zone: 'UTC',
    },
  });
});
it('an off-calendar stay has explicit dates and cannot manufacture Trip days', () => {
  const d = openingHotelBooking(context());
  Object.assign(d, {
    stay_action: 'update',
    date_kind: 'civil',
    arrival_date: '2050-01-01',
    departure_date: '2050-01-03',
    arrival_policy: 'release',
  });
  expect(prepare(d).hotel).toMatchObject({
    changes: { dates: { kind: 'civil', arrival_date: '2050-01-01', departure_date: '2050-01-03' } },
    arrival: { policy: 'release' },
  });
});
it('a new manual lodging preserves exact decimal coordinate text and stable child identities', () => {
  const c = hotelLocationContext.parse(packets.new_context),
    d = openingHotelBooking(c);
  Object.assign(d, {
    location_action: 'create_manual',
    venue_location_id: d.new_location_id,
    location_label: 'New lodging',
    latitude: '40.12345678',
    longitude: '-73.12345678',
    stay_action: 'create',
    stay_location_id: d.new_location_id,
    arrival_day_id: c.days[0].id,
    departure_day_id: c.days[2].id,
    arrival_policy: 'ensure',
  });
  const p = prepare(d, c),
    q = prepare(d, c);
  expect(p).toEqual(q);
  expect(p.location).toMatchObject({ coordinates: { latitude: '40.12345678', longitude: '-73.12345678' } });
  expect(p.hotel).toMatchObject({
    target: { id: d.new_stay_id, location_id: d.new_location_id },
    arrival: { visit_id: d.new_arrival_id },
  });
  expect(
    hotelLocationIntent.safeParse({
      format: 'family.booking-unit-intent.v5',
      source_url: 'https://hotel.fixture.invalid',
      command: {
        format: 'family.booking-unit.v5',
        operation_id: crypto.randomUUID(),
        scope: c.scope,
        observation: c.observation,
        reservation_id: c.reservation_id,
        action: 'create',
        travelers: [],
        ...p,
      },
    }).success
  ).toBe(true);
});
it('unknown coordinates stay null and a partial pair is refused', () => {
  const c = hotelLocationContext.parse(packets.new_context),
    d = openingHotelBooking(c);
  Object.assign(d, {
    location_action: 'create_manual',
    venue_location_id: d.new_location_id,
    location_label: 'Unknown pin',
  });
  expect(prepare(d, c).location).toMatchObject({ coordinates: null });
  d.latitude = '0';
  expect(() => prepare(d, c)).toThrow('both');
});
it('requires acknowledgement of the exact observed shared-place impact', () => {
  const c = context(),
    d = openingHotelBooking(c);
  Object.assign(d, {
    location_action: 'update',
    venue_action: 'set',
    location_changes: { address: 'Shared override' },
  });
  expect(() => prepare(d, c)).toThrow('Acknowledge');
  d.affected_ack = true;
  expect(prepare(d, c).location).toMatchObject({
    affected: c.location_impacts.find((i) => i.location_id === d.venue_location_id).affected,
    changes: { address: 'Shared override' },
  });
});
it('place overrides can reset to inheritance without clearing reservation text', () => {
  const c = context(),
    d = openingHotelBooking(c);
  Object.assign(d, {
    location_action: 'update',
    venue_action: 'set',
    location_changes: { address: null, coordinates: null },
    affected_ack: true,
  });
  const p = prepare(d, c);
  expect(p.location).toMatchObject({ changes: { address: null, coordinates: null } });
  expect(p.booking).toMatchObject({ venue: { address_text: c.hotel_venue.address_text } });
});
it('all selected domains must allow Direct, and no implicit fallback changes publication', () => {
  const c = context(),
    d = openingHotelBooking(c);
  c.stay_admission.direct = false;
  d.stay_action = 'update';
  expect(hotelPublicationAllowed(c, d, 'direct')).toBe(false);
  expect(() => prepare(d, c)).toThrow('Direct or Propose');
  d.publication = 'propose';
  expect(prepare(d, c).publication).toBe('propose');
  c.location_admission.propose = false;
  d.location_action = 'update';
  expect(hotelPublicationAllowed(c, d, 'propose')).toBe(false);
});
it.each(['files', 'cost', 'importing'])(
  'the complete hotel save refuses unqualified %s effects without partial children',
  (effect) => {
    const c = context();
    expect(() =>
      prepareHotelBooking(c, request(c), { ...fields(c), family_hotel: openingHotelBooking(c) }, [effect])
    ).toThrow('No partial');
  }
);
it('raw metadata and legacy create_accommodation fields cannot be accepted silently', () => {
  const d = openingHotelBooking(context());
  expect(() => prepare(d, context(), { metadata: { x: 1 } })).toThrow('Raw metadata');
  expect(() => prepare(d, context(), { create_accommodation: true })).toThrow();
});
it('a retained stay allows booking-only changes and refuses relation or venue changes', () => {
  const c = context();
  c.linked_stay.active = false;
  c.stays = [];
  const d = openingHotelBooking(c);
  expect(prepare(d, c, { notes: 'Keep retained stay' }).hotel.kind).toBe('retain');
  d.stay_action = 'unlink';
  expect(() => prepare(d, c)).toThrow('Restore');
});
it('a foreign venue and a mismatched active stay cannot be silently linked', () => {
  const c = context(),
    d = openingHotelBooking(c);
  Object.assign(d, { venue_action: 'set', venue_location_id: crypto.randomUUID() });
  expect(() => prepare(d, c)).toThrow('available lodging');
});
it('review describes the entire submitted lodging, independent address, guidance and arrival', () => {
  const v = bookingReviewWorkspaceView.parse(packets.reviewer_view);
  render(<BookingReviewProposalDetails view={v} proposal={v.proposals[0]} />);
  expect(screen.getByLabelText('Hotel companions for review')).toHaveTextContent('Independent booking address');
  expect(screen.getByLabelText('Proposed linked stay')).toHaveTextContent('Independent stay guidance');
  expect(screen.getByText(/reusing an existing matching stop/)).toBeInTheDocument();
  expect(screen.getByLabelText('Shared lodging change')).toHaveTextContent('Unknown; no pin');
});
it('shared-place review shows acknowledged references and preserves separate reservation text', () => {
  const v = bookingReviewWorkspaceView.parse(packets.patch_review_view);
  render(<BookingReviewProposalDetails view={v} proposal={v.proposals[0]} />);
  expect(screen.getByLabelText('Shared lodging change')).toHaveTextContent('Acknowledged affected references');
  expect(screen.getByLabelText('Proposed hotel venue')).toHaveTextContent('Independent address');
});
function Fields() {
  const c = context(),
    [d, set] = useState(() => openingHotelBooking(c));
  return <HotelBookingFields context={c} value={d} change={set} />;
}
it('the common UI exposes window end and zone in both native form consumers', () => {
  render(<Fields />);
  fireEvent.change(screen.getByLabelText('Stay choice'), { target: { value: 'update' } });
  expect(screen.getByLabelText('Stay check-in window end')).toHaveValue('01:30:09');
  expect(screen.getByLabelText('Check-in window ends the next day')).toBeChecked();
  expect(screen.getByLabelText('Stay time zone')).toHaveValue('America/New_York');
});
it('shared override clearing is visible instead of refilled from the old override', () => {
  render(<Fields />);
  fireEvent.change(screen.getByLabelText('Saved place choice'), { target: { value: 'update' } });
  fireEvent.click(screen.getByText('Reset the address override'));
  expect(screen.getByLabelText('Shared lodging address override')).toHaveValue('');
  expect(screen.getByText('The override will be cleared.')).toBeInTheDocument();
});
it('hotel and location contexts stay independent of a caller-mutated opening draft', () => {
  const c = context(),
    d = openingHotelBooking(c);
  d.stay_notes = 'Changed';
  d.dates.end_date = '2050-01-01';
  expect(c.state.booking.dates.end_date).toBeNull();
  expect(currentHotelStay(c).fields.notes).toBe('Independent stay guidance');
  expect(locations.context.format).toBe('family.booking-unit-context.v5');
});
it.each(['stay revision', 'foreign stay', 'missing impact', 'venue disagreement'] as const)(
  'rejects a corrupt hotel review %s',
  (kind) => {
    const v = structuredClone(packets.patch_review_view);
    if (kind === 'stay revision') v.stays[0].calendar.trip_revision++;
    if (kind === 'foreign stay') v.stays[0].location.trip_id = crypto.randomUUID();
    if (kind === 'missing impact') v.location_impacts = [];
    if (kind === 'venue disagreement') v.hotel_venues[0].address_text = 'Unobserved review address';
    expect(bookingReviewWorkspaceView.safeParse(v).success).toBe(false);
  }
);
it('an unclassified hotel with a retained stay can classify an address without choosing a different lodging', () => {
  const c = context();
  c.linked_stay.active = false;
  c.stays = [];
  c.hotel_venue = null;
  const d = openingHotelBooking(c);
  Object.assign(d, { venue_action: 'set', venue_address: 'Independent retained booking address' });
  expect(prepare(d, c).booking).toMatchObject({
    venue: { location_id: null, address_text: 'Independent retained booking address' },
  });
});
it('hotel dropdown accessible names exclude all embedded option text and remain stable after a choice', () => {
  render(<Fields />);
  const venue = screen.getByRole('combobox', { name: 'Booking venue choice' });
  expect(venue).toBeInTheDocument();
  fireEvent.change(venue, { target: { value: 'set' } });
  expect(screen.getByRole('combobox', { name: 'Booking venue choice' })).toBe(venue);
  expect(screen.getByRole('combobox', { name: 'Booking saved lodging' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Stay choice' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Hotel publication' })).toBeInTheDocument();
});
