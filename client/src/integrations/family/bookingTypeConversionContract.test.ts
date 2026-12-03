import { expect, it } from 'vitest';
import vectors from '../../../tests/fixtures/booking-type-conversion-v1.json';
import hotel from '../../../tests/helpers/fixtures/hotelLocationUnits.json';
import ordinary from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { bookingTypeConversionChoice } from './bookingTypeConversionContract';
import { bookingUnitCommand } from './bookingUnitContract';
import { hotelBookingCommand } from './hotelBookingUnitContract';
import { hotelLocationCommand } from './hotelLocationUnitContract';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { timedBookingCommand } from './timedBookingUnitContract';

it.each(vectors.cases)('$name', ({ choice, valid }) => {
  const before = structuredClone(choice);
  expect(bookingTypeConversionChoice.safeParse(choice).success).toBe(valid);
  expect(choice).toEqual(before);
});
it('does not reinterpret a choice as an existing whole-booking command', () => {
  for (const [schema, command] of [
    [bookingUnitCommand, { ...ordinary.proposal, format: 'family.booking-unit.v1' }],
    [ordinaryBookingCommand, ordinary.proposal],
    [timedBookingCommand, { ...ordinary.proposal, format: 'family.booking-unit.v3' }],
    [hotelBookingCommand, { ...hotel.address_command, format: 'family.booking-unit.v4' }],
    [hotelLocationCommand, hotel.address_command],
  ] as const) {
    expect(schema.safeParse({ ...command, conversion: vectors.cases[0].choice }).success).toBe(false);
  }
});
it('retaining clocks cannot materialize dates, midnight, offsets or stay guidance', () => {
  const value = bookingTypeConversionChoice.parse(vectors.cases[0].choice);
  expect(value.timing).toEqual({ kind: 'retain' });
  expect(value).toEqual(vectors.cases[0].choice);
});
it('preserves explicit microseconds on replacement without Date or Number conversion', () => {
  const value = bookingTypeConversionChoice.parse(
    vectors.cases.find((v) => v.name === 'replace with explicit undated timing')?.choice
  );
  if (value.timing.kind !== 'replace') throw Error('Missing replacement fixture');
  value.timing.choice.intent.start.local_time = '08:30:01.123456';
  expect(bookingTypeConversionChoice.parse(value).timing).toEqual(value.timing);
});
it('undefined does not stand in for an explicit retain choice', () => {
  expect(
    bookingTypeConversionChoice.safeParse({ ...(vectors.cases[0].choice as object), venue: undefined }).success
  ).toBe(false);
});
