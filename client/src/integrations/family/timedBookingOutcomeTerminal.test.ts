import { expect, it } from 'vitest';
import packets from '../../../tests/helpers/fixtures/timedBookingOutcomes.json';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingUnitOriginal, checkedBookingUnitOriginalOutcome } from './bookingUnitVersions';
const source_url = 'https://timing.fixture.invalid';
it.each([
  'approved_outcome_case',
  'rejected_outcome_case',
  'withdrawn_outcome_case',
  'cancelled_outcome_case',
] as const)('accepts actual SQL/Auth/API %s without rewriting its original', (name) => {
  const p = packets[name];
  const original = bookingUnitOriginal.parse({
    format: 'family.booking-unit-intent.v3',
    source_url,
    command: p.command,
  });
  const before = JSON.stringify(original);
  expect(checkedBookingUnitOriginalOutcome(original, p.outcome)).toEqual(p.outcome);
  expect(JSON.stringify(original)).toBe(before);
});
it('accepts the actual complete timed proposal view without dropping its current state', () => {
  expect(bookingReviewWorkspaceView.parse(packets.review_view)).toEqual(packets.review_view);
});
it.each(['operation_id', 'reservation_id', 'trip_id', 'action', 'status'] as const)(
  'refuses a reviewed outcome whose receipt changes %s',
  (key) => {
    const p = structuredClone(packets.approved_outcome_case),
      original = bookingUnitOriginal.parse({ format: 'family.booking-unit-intent.v3', source_url, command: p.command });
    const ack = p.outcome.acknowledgement;
    Object.assign(ack, { [key]: key === 'action' ? 'create' : key === 'status' ? 'proposed' : crypto.randomUUID() });
    expect(() => checkedBookingUnitOriginalOutcome(original, p.outcome)).toThrow();
  }
);
