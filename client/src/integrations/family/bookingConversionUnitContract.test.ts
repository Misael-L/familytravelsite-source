import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/bookingConversionUnits.json';
import {
  bookingConversionCommand,
  bookingConversionIntent,
  bookingConversionOutcome,
  checkedBookingConversionOutcome,
} from './bookingConversionUnitContract';
import { bookingUnitCommand } from './bookingUnitContract';
import { hotelBookingCommand } from './hotelBookingUnitContract';
import { hotelLocationCommand } from './hotelLocationUnitContract';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { timedBookingCommand } from './timedBookingUnitContract';

const intent = (command: unknown) =>
  bookingConversionIntent.parse({
    format: 'family.booking-unit-intent.v6',
    source_url: 'https://fixture.invalid/',
    command,
  });
it.each(['direct', 'manual', 'proposal', 'successor', 'cancelled'] as const)(
  'retains complete actual API %s',
  (key) => {
    const p = structuredClone(wire[key]);
    expect(bookingConversionCommand.parse(p)).toEqual(p);
    expect(intent(p).command).toEqual(p);
  }
);
it.each(['direct_outcome', 'manual_outcome', 'approved_outcome', 'successor_outcome', 'cancelled_outcome'] as const)(
  'validates complete actual API %s',
  (key) => expect(bookingConversionOutcome.parse(wire[key])).toEqual(wire[key])
);
it('binds the retained original to its committed result or approved proposal', () => {
  for (const [p, outcome] of [
    [wire.direct, wire.direct_outcome],
    [wire.manual, wire.manual_outcome],
    [wire.proposal, wire.approved_outcome],
    [wire.successor, wire.successor_outcome],
    [wire.cancelled, wire.cancelled_outcome],
  ] as const)
    expect(checkedBookingConversionOutcome(intent(p), outcome)).toEqual(outcome);
});
it('never accepts a conversion as any historical command grammar', () => {
  for (const schema of [
    bookingUnitCommand,
    ordinaryBookingCommand,
    timedBookingCommand,
    hotelBookingCommand,
    hotelLocationCommand,
  ])
    expect(schema.safeParse(wire.manual).success).toBe(false);
});
it.each([
  { dates: { start_date: null, end_date: null } },
  { type: 'event' },
  { files: [] },
  { cost: {} },
  { metadata: {} },
  { timing: {} },
  { hotel: {} },
  { venue: { location_id: null, address_text: null } },
])('refuses partial or hidden booking effects %j', (extra) => {
  expect(bookingConversionCommand.safeParse({ ...wire.direct, booking: extra }).success).toBe(false);
});
it('requires complete current observations and exact field names', () => {
  for (const key of Object.keys(wire.direct.observation)) {
    const observation: Record<string, unknown> = { ...wire.direct.observation };
    delete observation[key];
    expect(bookingConversionCommand.safeParse({ ...wire.direct, observation }).success).toBe(false);
  }
  expect(bookingConversionCommand.safeParse({ ...wire.direct, effects: {} }).success).toBe(false);
  expect(bookingConversionCommand.safeParse({ ...wire.direct, action: 'create' }).success).toBe(false);
});
it('rejects aliasing among the operation, booking, new location, stay and arrival', () => {
  const p = structuredClone(wire.manual);
  for (const operation_id of [
    p.reservation_id,
    p.conversion.location.location_id,
    p.conversion.hotel.target.id,
    p.conversion.hotel.arrival.visit_id,
  ])
    expect(bookingConversionCommand.safeParse({ ...p, operation_id }).success).toBe(false);
});
it('requires explicit independent conversion choices', () => {
  for (const key of ['timing', 'venue', 'visit', 'hotel', 'location', 'reason']) {
    const conversion: Record<string, unknown> = { ...wire.direct.conversion };
    delete conversion[key];
    expect(bookingConversionCommand.safeParse({ ...wire.direct, conversion }).success).toBe(false);
  }
  expect(
    bookingConversionCommand.safeParse({ ...wire.direct, conversion: { ...wire.direct.conversion, to_type: 'hotel' } })
      .success
  ).toBe(false);
});
it('refuses lossy text and overlarge originals', () => {
  for (const notes of ['\0', '\uD800', 'x'.repeat(240000)])
    expect(bookingConversionCommand.safeParse({ ...wire.direct, booking: { notes } }).success).toBe(false);
});
it('refuses an ordinary visit on a hotel while retaining explicit clear', () => {
  const p = wire.manual;
  expect(
    bookingConversionCommand.safeParse({
      ...p,
      conversion: { ...p.conversion, visit: { kind: 'set', visit_id: p.operation_id } },
    }).success
  ).toBe(false);
  expect(
    bookingConversionCommand.safeParse({
      ...p,
      conversion: { ...p.conversion, visit: { kind: 'set', visit_id: null } },
    }).success
  ).toBe(true);
});
it('rejects outcomes from another operation, booking, trip or person', () => {
  const p = intent(wire.direct);
  for (const key of ['operation_id', 'reservation_id', 'trip_id'])
    expect(() =>
      checkedBookingConversionOutcome(p, { ...wire.direct_outcome, [key]: wire.manual.operation_id })
    ).toThrow();
  expect(() =>
    checkedBookingConversionOutcome(p, {
      ...wire.direct_outcome,
      current_scope: { ...wire.direct_outcome.current_scope, person_id: wire.manual.operation_id },
    })
  ).toThrow();
  expect(() => checkedBookingConversionOutcome(p, { ...wire.direct_outcome, status: 'proposed' })).toThrow();
});

it('recovers the exact original after sign-in without replacing its session', () => {
  expect(wire.successor.scope.session_id).not.toBe(wire.successor_outcome.current_scope.session_id);
  expect(wire.cancelled.scope.session_id).not.toBe(wire.cancelled_outcome.current_scope.session_id);
});
