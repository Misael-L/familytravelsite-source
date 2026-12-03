import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/hotelLocationUnits.json';
import { bookingUnitCommand } from './bookingUnitContract';
import { hotelBookingCommand } from './hotelBookingUnitContract';
import {
  checkedHotelLocationOutcome,
  hotelLocationAffected,
  hotelLocationCommand,
  hotelLocationCompanion,
  hotelLocationContext,
  hotelLocationIntent,
  hotelLocationOutcome,
} from './hotelLocationUnitContract';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { timedBookingCommand } from './timedBookingUnitContract';

const intent = (command: unknown) =>
  hotelLocationIntent.parse({
    format: 'family.booking-unit-intent.v5',
    source_url: 'https://fixture.invalid/',
    command,
  });
it.each(['context', 'empty_context', 'create_context', 'stay_context', 'update_context'] as const)(
  'validates complete actual API %s without admission',
  (key) => {
    expect(hotelLocationContext.parse(wire[key])).toEqual(wire[key]);
    expect(wire[key].native_controls).toBe(false);
  }
);
it.each([
  'address_command',
  'create_command',
  'stay_command',
  'update_command',
  'proposal',
  'cancelled_command',
] as const)('retains actual %s exactly', (key) => {
  const original = structuredClone(wire[key]);
  expect(hotelLocationCommand.parse(original)).toEqual(original);
  expect(intent(original).command).toEqual(original);
  expect(wire[key]).toEqual(original);
});
it.each([
  'address_outcome',
  'create_outcome',
  'stay_outcome',
  'update_outcome',
  'approved_outcome',
  'rejected_outcome',
  'withdrawn_outcome',
  'cancelled_outcome',
] as const)('validates final actual API %s', (key) => {
  expect(hotelLocationOutcome.parse(wire[key])).toEqual(wire[key]);
});
it('binds final outcomes, approved proposals and successor sessions to exact originals', () => {
  for (const [command, outcome] of [
    [wire.address_command, wire.address_outcome],
    [wire.create_command, wire.create_outcome],
    [wire.stay_command, wire.stay_outcome],
    [wire.update_command, wire.update_outcome],
    [wire.proposal, wire.approved_outcome],
    [wire.cancelled_command, wire.cancelled_outcome],
  ] as const)
    expect(checkedHotelLocationOutcome(intent(command), outcome)).toEqual(outcome);
  expect(wire.cancelled_command.scope.session_id).not.toBe(wire.cancelled_outcome.current_scope.session_id);
});
it('distinguishes unclassified legacy venue from an explicit empty clear', () => {
  expect(wire.context.hotel_venue).toBeNull();
  expect(wire.empty_context.hotel_venue).toEqual({ location_id: null, address_text: null });
});
it('requires full venue on creation and preserves omission on update', () => {
  const { venue: _venue, ...booking } = wire.create_command.booking;
  expect(hotelLocationCommand.safeParse({ ...wire.create_command, booking }).success).toBe(false);
  expect(hotelLocationCommand.safeParse({ ...wire.address_command, booking: {} }).success).toBe(true);
  for (const venue of [{}, { location_id: null }, { address_text: null }, { location_id: null, address_text: '' }])
    expect(hotelLocationCommand.safeParse({ ...wire.address_command, booking: { venue } }).success).toBe(false);
});
it('requires explicit selected venue for every new or shared place edit', () => {
  for (const command of [wire.create_command, wire.update_command]) {
    expect(hotelLocationCommand.safeParse({ ...command, booking: {} }).success).toBe(false);
    expect(
      hotelLocationCommand.safeParse({
        ...command,
        booking: { ...command.booking, venue: { location_id: command.operation_id, address_text: null } },
      }).success
    ).toBe(false);
  }
});
it('rejects hidden location edits, unsupported effects and duplicate allocated identities', () => {
  expect(
    hotelLocationCompanion.safeParse({
      format: 'family.hotel-location-companion.v1',
      kind: 'retain',
      address: 'hidden',
    }).success
  ).toBe(false);
  for (const extra of [{ files: [] }, { cost: {} }, { metadata: {} }, { timing: {} }, { create_accommodation: {} }])
    expect(
      hotelLocationCommand.safeParse({ ...wire.create_command, booking: { ...wire.create_command.booking, ...extra } })
        .success
    ).toBe(false);
  for (const location_id of [wire.create_command.operation_id, wire.create_command.reservation_id])
    expect(
      hotelLocationCommand.safeParse({
        ...wire.create_command,
        location: { ...wire.create_command.location, location_id },
        booking: { ...wire.create_command.booking, venue: { location_id, address_text: null } },
      }).success
    ).toBe(false);
  expect(
    hotelLocationCommand.safeParse({
      ...wire.stay_command,
      location: { ...wire.stay_command.location, location_id: wire.stay_command.hotel.target.id },
      booking: {
        ...wire.stay_command.booking,
        venue: { location_id: wire.stay_command.hotel.target.id, address_text: null },
      },
    }).success
  ).toBe(false);
});
it('retains independent venue address and accepts null coordinates without invented zeros', () => {
  expect(wire.create_command.location.address).not.toBe(wire.create_command.booking.venue.address_text);
  expect(wire.create_command.location.coordinates).toBeNull();
  expect(wire.stay_command.location.coordinates).toEqual({ latitude: '0.00000000', longitude: '-73.12345678' });
});
it('accepts exact decimal boundaries and refuses numbers, partial pins, exponents or excess precision', () => {
  const base = wire.create_command.location;
  expect(
    hotelLocationCompanion.parse({ ...base, coordinates: { latitude: '-90.00000000', longitude: '180.00000000' } })
  ).toMatchObject({ coordinates: { latitude: '-90.00000000', longitude: '180.00000000' } });
  for (const coordinates of [
    { latitude: 0, longitude: 0 },
    { latitude: '0' },
    { latitude: '91', longitude: '0' },
    { latitude: '0', longitude: '180.000000001' },
    { latitude: '0e0', longitude: '0' },
    { latitude: ' 0', longitude: '0' },
  ])
    expect(hotelLocationCompanion.safeParse({ ...base, coordinates }).success).toBe(false);
});
it('enforces canonical character limits and distinguishes resets from omissions', () => {
  const base = wire.create_command.location;
  expect(
    hotelLocationCompanion.safeParse({ ...base, label: '😀'.repeat(500), address: '😀'.repeat(2000) }).success
  ).toBe(true);
  for (const change of [
    { label: null },
    { label: '' },
    { label: ' padded' },
    { label: 'x'.repeat(501) },
    { address: 'x'.repeat(2001) },
    { label: '\0' },
    { label: '\ud800' },
  ])
    expect(hotelLocationCompanion.safeParse({ ...base, ...change }).success).toBe(false);
  const patch = wire.update_command.location;
  expect(
    hotelLocationCompanion.safeParse({ ...patch, changes: { label: null, address: null, coordinates: null } }).success
  ).toBe(true);
  expect(hotelLocationCompanion.safeParse({ ...patch, changes: {} }).success).toBe(true);
  expect(hotelLocationCompanion.safeParse({ ...patch, changes: { address: undefined } }).success).toBe(false);
});
it('requires complete sorted distinct affected references and bounded retained counts', () => {
  const affected = wire.update_command.location.affected;
  expect(hotelLocationAffected.parse(affected)).toEqual(affected);
  for (const patch of [
    { stays: [...affected.stays, ...affected.stays] },
    { visits: undefined },
    { retained_stays: -1 },
    { retained_visits: 0.5 },
    { retained_stays: 10001 },
    { unknown: [] },
  ])
    expect(hotelLocationAffected.safeParse({ ...affected, ...patch }).success).toBe(false);
});
it('refuses missing, duplicate, foreign and incomplete context impact sets', () => {
  const c = wire.update_context;
  expect(hotelLocationContext.safeParse({ ...c, location_impacts: [] }).success).toBe(false);
  expect(
    hotelLocationContext.safeParse({ ...c, location_impacts: [...c.location_impacts, ...c.location_impacts] }).success
  ).toBe(false);
  expect(
    hotelLocationContext.safeParse({
      ...c,
      location_impacts: c.location_impacts.map((row) => ({ ...row, location_id: c.scope.family_id })),
    }).success
  ).toBe(false);
  const { hotel_venue: _venue, ...missing } = c;
  expect(hotelLocationContext.safeParse(missing).success).toBe(false);
  expect(
    hotelLocationContext.safeParse({
      ...wire.create_context,
      hotel_venue: { location_id: null, address_text: null },
      action: 'create',
      state: null,
      linked_stay: null,
    }).success
  ).toBe(false);
});
it('cannot pass v5 through any historical writer grammar', () => {
  for (const parser of [bookingUnitCommand, ordinaryBookingCommand, timedBookingCommand, hotelBookingCommand])
    expect(parser.safeParse(wire.create_command).success).toBe(false);
});
it('refuses foreign outcomes and mismatched acknowledgements without discarding the original', () => {
  const original = intent(wire.create_command);
  for (const patch of [
    { operation_id: wire.create_command.reservation_id },
    { reservation_id: wire.create_command.operation_id },
    { current_scope: { ...wire.create_outcome.current_scope, person_id: wire.create_command.scope.family_id } },
    { acknowledgement: { ...wire.create_ack, action: 'update' } },
    { status: 'committed', acknowledgement: null },
  ])
    expect(() => checkedHotelLocationOutcome(original, { ...wire.create_outcome, ...patch })).toThrow();
  expect(original.command).toEqual(wire.create_command);
});
it('admits bounded large exact originals and rejects oversized complete requests', () => {
  const command = {
    ...wire.stay_command,
    booking: { ...wire.stay_command.booking, notes: '\n'.repeat(55000) },
    hotel: { ...wire.stay_command.hotel, target: { ...wire.stay_command.hotel.target, notes: '\n'.repeat(20000) } },
  };
  expect(new TextEncoder().encode(JSON.stringify(command)).length).toBeGreaterThan(131072);
  expect(hotelLocationCommand.parse(command)).toEqual(command);
  expect(
    hotelLocationCommand.safeParse({ ...command, booking: { ...command.booking, notes: 'x'.repeat(229376) } }).success
  ).toBe(false);
});
