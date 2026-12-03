import { expect, it } from 'vitest';
import vectors from '../../../tests/fixtures/hotel-booking-companion-v1.json';
import wire from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { bookingUnitCommand } from './bookingUnitContract';
import { hotelBookingCompanion, hotelStayChanges, resolveHotelStayChanges } from './hotelBookingCompanionContract';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { timedBookingCommand } from './timedBookingUnitContract';

it.each(vectors.merges)('$name', (v) => {
  const before = structuredClone(v.original),
    patch = structuredClone(v.changes);
  if (v.client) expect(resolveHotelStayChanges(v.original, v.changes)).toEqual('result' in v ? v.result : undefined);
  else expect(() => resolveHotelStayChanges(v.original, v.changes)).toThrow();
  expect(v.original).toEqual(before);
  expect(v.changes).toEqual(patch);
});
it.each(vectors.companions)('$name', (v) => {
  const before = structuredClone(v.intent);
  expect(hotelBookingCompanion.safeParse(v.intent).success).toBe(v.client);
  if (v.client) expect(hotelBookingCompanion.parse(v.intent)).toEqual(before);
  expect(v.intent).toEqual(before);
});
it('does not confuse missing fields with explicit undefined or null', () => {
  expect(hotelStayChanges.parse({})).toEqual({});
  expect(hotelStayChanges.safeParse({ notes: undefined }).success).toBe(false);
  expect(hotelStayChanges.parse({ notes: null })).toEqual({ notes: null });
  expect(() => resolveHotelStayChanges(vectors.original, null)).toThrow();
  expect(() => resolveHotelStayChanges(vectors.original, [])).toThrow();
});
it('rejects non-JSON and non-PostgreSQL text rather than silently rewriting it', () => {
  for (const notes of [NaN, Infinity, 1n, () => 'text', Symbol('text'), '\ud800'])
    expect(hotelStayChanges.safeParse({ notes }).success).toBe(false);
});
it('returns independent objects while preserving unexposed normalized guidance exactly', () => {
  const before = structuredClone(vectors.original);
  const after = resolveHotelStayChanges(before, { check_out_time: '12:00' });
  expect(after.check_in_window_end).toBe('01:30:09');
  expect(after.check_in_window_end_day_offset).toBe(1);
  expect(after.time_zone).toBe('America/New_York');
  expect(after.notes).toBe('Independent stay notes');
  expect(after.dates).toEqual(before.dates);
  after.notes = 'Local draft only';
  expect(before).toEqual(vectors.original);
});
it('does not widen any historical booking writer to accept partial hotel companions', () => {
  const example = vectors.companions.find((v) => v.intent.kind === 'create');
  if (!example) throw new Error('Missing complete hotel companion fixture.');
  const companion = example.intent;
  const base = structuredClone(wire.proposal);
  const v1 = {
    ...base,
    format: 'family.booking-unit.v1',
    booking: { notes: 'Complete original' },
    observation: {
      trip_revision: base.observation.trip_revision,
      state_sha256: base.observation.state_sha256,
      roster_sha256: base.observation.roster_sha256,
    },
  };
  const v3 = {
    ...base,
    format: 'family.booking-unit.v3',
    observation: { ...base.observation, days_sha256: 'c'.repeat(64) },
  };
  for (const [schema, original] of [
    [bookingUnitCommand, v1],
    [ordinaryBookingCommand, base],
    [timedBookingCommand, v3],
  ] as const) {
    expect(schema.safeParse(original).success).toBe(true);
    expect(schema.safeParse({ ...original, booking: { ...original.booking, hotel: companion } }).success).toBe(false);
  }
});
it('checks only syntax in the client; the server owns the named-zone catalog', () => {
  const example = vectors.merges.find((v) => v.name === 'unknown regional zone needs server catalog');
  if (!example) throw new Error('Missing server catalog fixture.');
  expect(example.client).toBe(true);
  expect(example.server).toBe(false);
  expect(resolveHotelStayChanges(example.original, example.changes).time_zone).toBe('Unknown/Travel_Zone');
});
