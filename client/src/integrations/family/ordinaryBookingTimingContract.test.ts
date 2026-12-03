import { expect, it } from 'vitest';
import vectors from '../../../tests/fixtures/ordinary-booking-timing-v1.json';
import wire from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { bookingUnitCommand } from './bookingUnitContract';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { ordinaryBookingTiming, ordinaryBookingTimingArithmetic } from './ordinaryBookingTimingContract';
it.each(vectors.cases)('$name', (v) => {
  expect(ordinaryBookingTiming.safeParse(v.timing).success).toBe(v.client);
  if ('result' in v) expect(ordinaryBookingTimingArithmetic(v.timing)).toEqual(v.result);
});
it('does not mutate caller intent or add a date, zone or offset', () => {
  const t = structuredClone(vectors.cases.find((c) => c.name === 'unknown date retains morning clock').timing),
    before = structuredClone(t);
  expect(ordinaryBookingTiming.parse(t)).toEqual(before);
  expect(ordinaryBookingTimingArithmetic(t).start_utc_microseconds).toBeNull();
  expect(t).toEqual(before);
});
it('v1 and v2 save protocols still refuse timing companions rather than saving part of them', () => {
  expect(
    ordinaryBookingCommand.safeParse({
      ...wire.proposal,
      booking: { ...wire.proposal.booking, timing: vectors.cases[0].timing },
    }).success
  ).toBe(false);
  expect(
    bookingUnitCommand.safeParse({
      ...wire.proposal,
      format: 'family.booking-unit.v1',
      booking: { timing: vectors.cases[0].timing },
    }).success
  ).toBe(false);
});
it('the SQL/client distinction does not certify a nonexistent regional clock', () => {
  const v = vectors.cases.find((c) => c.name === 'New York gap cannot be confirmed');
  expect(v.client).toBe(true);
  expect(v.server).toBe(false);
  expect(ordinaryBookingTiming.safeParse(v.timing).success).toBe(true);
});
