import { expect, it } from 'vitest';
import vectors from '../../../tests/fixtures/ordinary-booking-timing-v1.json';
import wire from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import {
  checkedTimedBookingOutcome,
  timedBookingCommand,
  timedBookingContext,
  timedBookingIntent,
} from './timedBookingUnitContract';

const choice = () => ({ intent: structuredClone(vectors.cases[0].timing), legacy_replacement_reason: null });
const command = () => ({
  ...structuredClone(wire.proposal),
  format: 'family.booking-unit.v3',
  observation: { ...wire.proposal.observation, days_sha256: 'b'.repeat(64) },
  booking: { notes: 'Exact original', timing: choice() },
});
it('retains the complete v3 original without modifying it', () => {
  const c = command(),
    before = structuredClone(c);
  expect(timedBookingCommand.parse(c)).toEqual(before);
  expect(c).toEqual(before);
  expect(
    timedBookingIntent.safeParse({
      format: 'family.booking-unit-intent.v3',
      source_url: 'https://fixture.invalid',
      command: c,
    }).success
  ).toBe(true);
});
it('preserves an omitted timing companion for ordinary text edits', () => {
  const c = command();
  expect(timedBookingCommand.safeParse({ ...c, booking: { notes: 'Only text' } }).success).toBe(true);
});
it('requires an explicit timing choice when creating', () => {
  const c = {
    ...command(),
    action: 'create',
    booking: {
      type: 'event',
      title: 'New timing',
      status: 'pending',
      dates: { start_date: null, end_date: null },
      venue: { location_id: null, address_text: null },
      visit_id: null,
    },
  };
  expect(timedBookingCommand.safeParse(c).success).toBe(false);
  expect(timedBookingCommand.safeParse({ ...c, booking: { ...c.booking, timing: choice() } }).success).toBe(true);
});
it('refuses conflicting civil/calendar dates and refuses uncoordinated companions', () => {
  const c = command(),
    intent = structuredClone(vectors.cases.find((c) => c.name === 'explicit midnight is a real instant').timing);
  expect(
    timedBookingCommand.safeParse({
      ...c,
      booking: { timing: { ...choice(), intent }, dates: { start_date: '2028-04-01', end_date: null } },
    }).success
  ).toBe(false);
  expect(timedBookingCommand.safeParse({ ...c, booking: { ...c.booking, files: [] } }).success).toBe(false);
});
it('requires a bounded explicit legacy replacement reason', () => {
  const c = command();
  for (const reason of ['', ' ', 'x'.repeat(2001)])
    expect(
      timedBookingCommand.safeParse({ ...c, booking: { timing: { ...choice(), legacy_replacement_reason: reason } } })
        .success
    ).toBe(false);
});
it('never widens the historical v2 grammar', () => {
  expect(ordinaryBookingCommand.safeParse(command()).success).toBe(false);
  expect(ordinaryBookingCommand.safeParse({ ...command(), format: 'family.booking-unit.v2' }).success).toBe(false);
});
it('requires a supplied calendar fact to agree with a confirmed numbered-day clock', () => {
  const c = command(),
    timing = choice();
  const intent = {
    ...timing.intent,
    time_zone: 'UTC',
    start: {
      date: { kind: 'day', day_id: 'a1111111-1111-4111-8111-111111111111', observed_civil_day: '2027-04-01' },
      local_time: '09:00',
      utc_offset_seconds: 0,
    },
  };
  expect(
    timedBookingCommand.safeParse({
      ...c,
      booking: { timing: { ...timing, intent }, dates: { start_date: null, end_date: null } },
    }).success
  ).toBe(false);
  expect(
    timedBookingCommand.safeParse({
      ...c,
      booking: { timing: { ...timing, intent }, dates: { start_date: '2027-04-01', end_date: null } },
    }).success
  ).toBe(true);
});
it('binds coherent v3 contexts and preserves the boolean server admission declaration', () => {
  const c = {
    ...structuredClone(wire.context),
    format: 'family.booking-unit-context.v3',
    state: { ...structuredClone(wire.context.state), timing: null, legacy_original_retained: false },
    observation: { ...wire.context.observation, days_sha256: 'c'.repeat(64) },
    days: [],
    native_controls: false,
  };
  expect(timedBookingContext.safeParse(c).success).toBe(true);
  expect(timedBookingContext.safeParse({ ...c, native_controls: true }).success).toBe(true);
  for (const native_controls of [null, undefined, 1, 'true'])
    expect(timedBookingContext.safeParse({ ...c, native_controls }).success).toBe(false);
  expect(
    timedBookingContext.safeParse({
      ...c,
      days: [{ id: c.reservation_id, trip_id: 'a1111111-1111-4111-8111-111111111111', day_index: 1, civil_day: null }],
    }).success
  ).toBe(false);
});
it('checks exact original outcome identity and permits a successor session', () => {
  const c = timedBookingCommand.parse(command()),
    p = timedBookingIntent.parse({
      format: 'family.booking-unit-intent.v3',
      source_url: 'https://fixture.invalid',
      command: c,
    });
  const o = {
    format: 'family.booking-unit-outcome.v3',
    current_scope: { ...c.scope, session_id: 'a1111111-1111-4111-8111-111111111111' },
    trip_id: c.scope.trip_id,
    reservation_id: c.reservation_id,
    operation_id: c.operation_id,
    status: 'unknown',
    acknowledgement: null,
  };
  expect(checkedTimedBookingOutcome(p, o)).toEqual(o);
  expect(() => checkedTimedBookingOutcome(p, { ...o, operation_id: 'b2222222-2222-4222-8222-222222222222' })).toThrow();
});
