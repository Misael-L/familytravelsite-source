import { describe, expect, it } from 'vitest';
import vectors from '../../../tests/fixtures/transport-clock-v1.json';
import {
  transportClock,
  transportClockUtcMicros,
  transportSchedule,
  transportScheduleState,
  type TransportClock,
} from './transportScheduleContract';

const unknownClock: TransportClock = {
  date: { kind: 'unspecified' },
  local_time: null,
  time_zone: null,
  utc_offset_seconds: null,
};
const at = (date: string, time: string, offset = 0, zone = 'UTC'): TransportClock => ({
  date: { kind: 'civil', value: date },
  local_time: time,
  time_zone: zone,
  utc_offset_seconds: offset,
});
const pair = (departure: TransportClock, arrival: TransportClock) => ({
  leg_id: crypto.randomUUID(),
  departure,
  arrival,
});
const schedule = (legs: ReturnType<typeof pair>[]) => ({ format: 'family.transport-schedule.v1', legs });

describe('transport clock structural grammar and explicit UTC arithmetic', () => {
  it.each(vectors.cases)('$name', (v) => {
    expect(transportClock.safeParse(v.clock).success).toBe(v.client);
    if (!v.client) return;
    if (v.expected_utc !== null) {
      const [whole, fraction] = v.expected_utc.split('.');
      const expected = BigInt(new Date(whole + 'Z').getTime()) * BigInt(1000) + BigInt(fraction.slice(0, 6));
      expect(transportClockUtcMicros(v.clock)).toBe(expected);
    } else if (v.server) expect(transportClockUtcMicros(v.clock)).toBeNull();
  });
  it('preserves unknown date/time/zone and does not assign today or UTC', () => {
    expect(transportClock.parse(unknownClock)).toEqual(unknownClock);
    expect(transportClockUtcMicros({ ...unknownClock, local_time: '12:00' })).toBeNull();
  });
  it('preserves numbered-day identity and its explicit unknown date', () => {
    const clock = {
      ...unknownClock,
      date: { kind: 'day', day_id: crypto.randomUUID(), observed_civil_day: null },
      local_time: '12:00',
    };
    expect(transportClock.parse(clock)).toEqual(clock);
    expect(transportClockUtcMicros(clock)).toBeNull();
  });
  it('keeps region/offset validation authoritative in PostgreSQL', () => {
    // Structural success is not evidence that a nonexistent or ambiguous wall clock was resolved.
    expect(transportClock.safeParse(at('2027-03-14', '02:30', -18000, 'America/New_York')).success).toBe(true);
    expect(transportClock.safeParse(at('2027-04-01', '12:00', 0, 'Nowhere/Invented')).success).toBe(true);
  });
  it('UTC arithmetic is independent of the machine timezone and retains microseconds', () => {
    const before = process.env.TZ;
    try {
      const c = at('2027-04-01', '12:00:00.000001');
      process.env.TZ = 'Pacific/Honolulu';
      const first = transportClockUtcMicros(c);
      process.env.TZ = 'Asia/Tokyo';
      expect(transportClockUtcMicros(c)).toBe(first);
      const second = transportClockUtcMicros(at('2027-04-01', '12:00'));
      if (first === null || second === null) throw new Error('Complete explicit clock required');
      expect(first - second).toBe(BigInt(1));
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

describe('ordered per-leg temporal intent', () => {
  it('retains separate arrival and departure at a stopover', () => {
    const s = schedule([
      pair(at('2027-04-01', '10:00'), at('2027-04-01', '12:00')),
      pair(at('2027-04-01', '14:00'), at('2027-04-01', '16:00')),
    ]);
    expect(transportSchedule.parse(s)).toEqual(s);
  });
  it('accepts explicit overnight dates without inventing a same-day arrival', () => {
    expect(
      transportSchedule.safeParse(schedule([pair(at('2027-04-01', '23:00'), at('2027-04-02', '01:00'))])).success
    ).toBe(true);
    expect(
      transportSchedule.safeParse(schedule([pair(at('2027-04-01', '23:00'), at('2027-04-01', '01:00'))])).success
    ).toBe(false);
  });
  it('compares real instants when the arrival wall clock is earlier across the date line', () => {
    expect(
      transportSchedule.safeParse(
        schedule([
          pair(at('2027-04-02', '18:00', 32400, 'Asia/Tokyo'), at('2027-04-02', '07:00', -36000, 'Pacific/Honolulu')),
        ])
      ).success
    ).toBe(true);
  });
  it('compares the chosen fold instant rather than the repeated local clock', () => {
    expect(
      transportSchedule.safeParse(
        schedule([
          pair(
            at('2027-11-07', '01:45', -14400, 'America/New_York'),
            at('2027-11-07', '01:15', -18000, 'America/New_York')
          ),
        ])
      ).success
    ).toBe(true);
  });
  it('retains incomplete leg clocks without creating a duration', () => {
    const s = schedule([pair({ ...unknownClock, local_time: '23:00' }, { ...unknownClock, local_time: '01:00' })]);
    expect(transportSchedule.parse(s)).toEqual(s);
  });
  it('refuses backwards known instants even across an unresolved event', () => {
    const s = schedule([pair(at('2027-04-01', '12:00'), unknownClock), pair(unknownClock, at('2027-04-01', '11:00'))]);
    expect(transportSchedule.safeParse(s).success).toBe(false);
  });
  it('does not collapse microsecond chronology', () => {
    expect(
      transportSchedule.safeParse(
        schedule([pair(at('2027-04-01', '12:00:00.000002'), at('2027-04-01', '12:00:00.000001'))])
      ).success
    ).toBe(false);
  });
  it('requires unique logical leg identities', () => {
    const leg = pair(unknownClock, unknownClock);
    expect(transportSchedule.safeParse(schedule([leg, leg])).success).toBe(false);
  });
  it.each([0, 64])('refuses %i leg pairs', (n) => {
    expect(
      transportSchedule.safeParse(schedule(Array.from({ length: n }, () => pair(unknownClock, unknownClock)))).success
    ).toBe(false);
  });
  it('accepts the bounded maximum and refuses unknown companion fields', () => {
    const s = schedule(Array.from({ length: 63 }, () => pair(unknownClock, unknownClock)));
    expect(transportSchedule.safeParse(s).success).toBe(true);
    expect(transportSchedule.safeParse({ ...s, costs: [] }).success).toBe(false);
    expect(transportSchedule.safeParse({ ...s, legs: [{ ...s.legs[0], carrier: 'Unrepresented' }] }).success).toBe(
      false
    );
  });
});

describe('normalized schedule state', () => {
  const state = () => ({
    format: 'family.transport-schedule-state.v1',
    trip_id: crypto.randomUUID(),
    reservation_id: crypto.randomUUID(),
    revision: 1,
    schedule: schedule([pair(unknownClock, unknownClock)]),
  });
  it('keeps explicit event/date intent and stable logical leg identities', () => {
    const s = state();
    expect(transportScheduleState.parse(s)).toEqual(s);
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('refuses invalid revision %s', (revision) => {
    expect(transportScheduleState.safeParse({ ...state(), revision }).success).toBe(false);
  });
  it('refuses unrepresented storage facts rather than dropping them', () => {
    expect(transportScheduleState.safeParse({ ...state(), inferred_date: '2027-04-01' }).success).toBe(false);
  });
});
