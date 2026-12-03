import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/hotelBookingUnits.json';
import { bookingUnitCommand } from './bookingUnitContract';
import {
  checkedHotelBookingOutcome,
  hotelBookingCommand,
  hotelBookingContext,
  hotelBookingIntent,
  hotelBookingOutcome,
} from './hotelBookingUnitContract';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { timedBookingCommand } from './timedBookingUnitContract';

const retained = (command: unknown) =>
  hotelBookingIntent.parse({
    format: 'family.booking-unit-intent.v4',
    source_url: 'https://fixture.invalid/',
    command,
  });
it.each(['context', 'create_context', 'update_context'] as const)(
  'accepts actual API %s and a strictly boolean native admission declaration',
  (key) => {
    const original = structuredClone(wire[key]);
    expect(hotelBookingContext.parse(original)).toEqual(original);
    expect(original.native_controls).toBe(false);
    expect(hotelBookingContext.parse({ ...original, native_controls: true }).native_controls).toBe(true);
    expect(hotelBookingContext.safeParse({ ...original, native_controls: 'true' }).success).toBe(false);
  }
);
it.each(['create_command', 'update_command', 'proposal', 'cancelled_command'] as const)(
  'retains the exact actual API %s',
  (key) => {
    const original = structuredClone(wire[key]);
    expect(hotelBookingCommand.parse(original)).toEqual(original);
    expect(retained(original).command).toEqual(original);
    expect(wire[key]).toEqual(original);
  }
);
it.each(['create_outcome', 'approved_outcome', 'cancelled_outcome', 'rejected_outcome', 'withdrawn_outcome'] as const)(
  'accepts exact actual %s',
  (key) => {
    expect(hotelBookingOutcome.parse(wire[key])).toEqual(wire[key]);
  }
);
it('binds committed creation, approved proposal and successor-session cancellation to their originals', () => {
  for (const [command, outcome] of [
    [wire.create_command, wire.create_outcome],
    [wire.proposal, wire.approved_outcome],
    [wire.cancelled_command, wire.cancelled_outcome],
  ] as const)
    expect(checkedHotelBookingOutcome(retained(command), outcome)).toEqual(outcome);
  expect(wire.cancelled_command.scope.session_id).not.toBe(wire.cancelled_outcome.current_scope.session_id);
});
it('requires an explicit companion and hotel-only creation, without accepting raw venue/file/cost writes', () => {
  const { hotel: _hotel, ...missing } = wire.create_command;
  expect(hotelBookingCommand.safeParse(missing).success).toBe(false);
  expect(
    hotelBookingCommand.safeParse({
      ...wire.create_command,
      booking: { ...wire.create_command.booking, type: 'event' },
    }).success
  ).toBe(false);
  for (const extra of [{ files: [] }, { cost: {} }, { metadata: {} }, { create_accommodation: {} }, { timing: {} }])
    expect(
      hotelBookingCommand.safeParse({ ...wire.create_command, booking: { ...wire.create_command.booking, ...extra } })
        .success
    ).toBe(false);
});
it('prevents duplicate operation and allocated child identities', () => {
  const p = wire.create_command;
  expect(hotelBookingCommand.safeParse({ ...p, operation_id: p.reservation_id }).success).toBe(false);
  expect(
    hotelBookingCommand.safeParse({ ...p, hotel: { ...p.hotel, target: { ...p.hotel.target, id: p.reservation_id } } })
      .success
  ).toBe(false);
  expect(
    hotelBookingCommand.safeParse({
      ...p,
      hotel: { ...p.hotel, arrival: { policy: 'ensure', visit_id: p.operation_id } },
    }).success
  ).toBe(false);
});
it('does not reinterpret a hotel request through any historical booking writer', () => {
  for (const schema of [bookingUnitCommand, ordinaryBookingCommand, timedBookingCommand])
    expect(schema.safeParse(wire.create_command).success).toBe(false);
});
it('rejects foreign, stale, duplicate and incomplete active stay choices', () => {
  const c = structuredClone(wire.create_context);
  const s = c.stays[0];
  expect(hotelBookingContext.safeParse({ ...c, stays: [s, s] }).success).toBe(false);
  expect(
    hotelBookingContext.safeParse({ ...c, stays: [{ ...s, calendar: { ...s.calendar, trip_id: c.scope.family_id } }] })
      .success
  ).toBe(false);
  expect(
    hotelBookingContext.safeParse({
      ...c,
      stays: [{ ...s, calendar: { ...s.calendar, trip_revision: s.calendar.trip_revision + 1 } }],
    }).success
  ).toBe(false);
  expect(hotelBookingContext.safeParse({ ...c, stays: [] }).success).toBe(false);
});
it('represents a retained Trash relationship without exposing Trash contents as active choices', () => {
  const c = structuredClone(wire.create_context),
    linked = c.linked_stay;
  if (!linked) throw new Error('Missing saved hotel link fixture.');
  const retainedContext = {
    ...c,
    linked_stay: { ...linked, active: false },
    stays: c.stays.filter((s) => s.calendar.stay_id !== linked.stay_id),
  };
  expect(hotelBookingContext.safeParse(retainedContext).success).toBe(true);
  expect(hotelBookingContext.safeParse({ ...c, linked_stay: { ...linked, active: false } }).success).toBe(false);
});
it('does not confuse booking-only and combined reservation/schedule admission', () => {
  const c = {
    ...wire.context,
    admission: { direct: true, propose: true },
    stay_admission: { direct: false, propose: true },
  };
  expect(hotelBookingContext.parse(c).stay_admission.direct).toBe(false);
  expect(hotelBookingContext.parse(c).admission.direct).toBe(true);
});
it('refuses forged outcome actor, operation and status facts', () => {
  const p = retained(wire.create_command),
    o = wire.create_outcome;
  for (const other of [
    { ...o, operation_id: p.command.reservation_id },
    { ...o, current_scope: { ...o.current_scope, user_id: o.current_scope.person_id } },
    { ...o, status: 'unknown' },
    { ...o, acknowledgement: null },
    { ...o, acknowledgement: { ...o.acknowledgement, reservation_id: p.command.operation_id } },
  ])
    expect(() => checkedHotelBookingOutcome(p, other)).toThrow();
});
