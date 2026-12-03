import { expect, it } from 'vitest';
import vectors from '../../../tests/fixtures/ordinary-booking-timing-v1.json';
import { ordinaryBookingTimingState } from './ordinaryBookingTimingStateContract';

const packet = (name: string) => {
  const v = vectors.cases.find((c) => c.name === name);
  return {
    format: 'family.ordinary-booking-timing-state.v1',
    trip_id: 'a1111111-1111-4111-8111-111111111111',
    reservation_id: 'b2222222-2222-4222-8222-222222222222',
    revision: 3,
    intent: structuredClone(v.timing),
    derived: 'result' in v ? structuredClone(v.result) : null,
  };
};
it.each([
  'explicit empty timing',
  'unknown date retains morning clock',
  'explicit midnight is a real instant',
  'Lord Howe half-hour fold is explicit',
  'upper calendar boundary',
])('preserves complete stored intent and exact derived facts: %s', (name) => {
  const p = packet(name),
    before = structuredClone(p);
  expect(ordinaryBookingTimingState.parse(p)).toEqual(before);
  expect(p).toEqual(before);
});
it('refuses a derived instant that disagrees by one microsecond', () => {
  const p = packet('upper calendar boundary');
  p.derived.start_utc_microseconds = (BigInt(p.derived.start_utc_microseconds) - 1n).toString();
  expect(ordinaryBookingTimingState.safeParse(p).success).toBe(false);
});
it('refuses a timed projection for an unresolved clock', () => {
  const p = packet('unknown date retains morning clock');
  expect(ordinaryBookingTimingState.safeParse({ ...p, derived: { ...p.derived, timing_kind: 'timed' } }).success).toBe(
    false
  );
});
it('refuses an incomplete persisted pair and unknown read companions', () => {
  const p = packet('explicit empty timing');
  expect(ordinaryBookingTimingState.safeParse({ ...p, intent: { ...p.intent, end: null } }).success).toBe(false);
  expect(ordinaryBookingTimingState.safeParse({ ...p, authorized: true }).success).toBe(false);
});
it('refuses unsafe or zero revisions', () => {
  for (const revision of [0, Number.MAX_SAFE_INTEGER + 1])
    expect(ordinaryBookingTimingState.safeParse({ ...packet('explicit empty timing'), revision }).success).toBe(false);
});
it('reports an invalid refined intent without throwing out of safeParse', () => {
  const p = packet('unknown date retains morning clock');
  p.intent.start.local_time = '09:00\n';
  expect(ordinaryBookingTimingState.safeParse(p).success).toBe(false);
});
