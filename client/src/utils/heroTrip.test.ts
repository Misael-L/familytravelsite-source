import { describe, expect, it } from 'vitest';
import { heroTrip, pickActiveTrip, sortTripsByRelevance } from './heroTrip';

const trip = (id: number, start_date: string | null, end_date: string | null) => ({ id, start_date, end_date });

describe('heroTrip', () => {
  const today = '2026-11-06';
  const trips = [
    trip(1, '2026-01-01', '2026-01-05'),
    trip(2, '2026-12-01', '2026-12-05'),
    trip(3, '2026-11-04', '2026-11-12'),
    trip(4, '2026-10-20', '2026-11-18'),
    trip(5, null, null),
  ];

  it('orders running trips first, then the ones coming up, then the rest, latest first', () => {
    expect(sortTripsByRelevance(trips, today).map((t) => t.id)).toEqual([4, 3, 2, 1, 5]);
  });

  it('features the running trip that started first, else the next to come', () => {
    expect(heroTrip(sortTripsByRelevance(trips, today), today)?.id).toBe(4);
    expect(heroTrip(sortTripsByRelevance([trips[0], trips[1]], today), today)?.id).toBe(2);
    expect(heroTrip(sortTripsByRelevance([trips[0], trips[4]], today), today)).toBeNull();
  });
});

describe('shared startup selection', () => {
  const today = '2026-11-06';
  it('ignores archived candidates and preserves the past/undated startup fallback', () => {
    const old = trip(1, '2026-01-01', '2026-01-05');
    const recent = trip(2, '2026-10-01', '2026-10-05');
    const undated = trip(3, null, null);
    const archived = { ...trip(4, today, today), is_archived: 1 };
    expect(pickActiveTrip([recent, archived, old, undated], today)).toBe(recent);
    expect(pickActiveTrip([undated], today)).toBe(undated);
    expect(pickActiveTrip([archived], today)).toBeNull();
    // Past trips remain a startup fallback, not a currently running/upcoming hero.
    expect(heroTrip(sortTripsByRelevance([recent, old, undated], today), today)).toBeNull();
  });
  it.each([today, '2026-11-07'])('includes both range boundaries on %s', (date) => {
    expect(pickActiveTrip([trip(1, today, '2026-11-07'), trip(2, '2026-11-08', '2026-11-09')], date)?.id).toBe(1);
  });
  it('does not invent a start date for an end-only or undated proposal', () => {
    const rows = [trip(1, null, today), trip(2, null, null)];
    const original = structuredClone(rows);
    expect(pickActiveTrip(rows, today)?.id).toBe(1);
    expect(rows).toEqual(original);
    expect(heroTrip(sortTripsByRelevance(rows, today), today)).toBeNull();
  });
  it.each([
    [trip(12, today, today), trip(2, today, today)],
    [trip(12, null, null), trip(2, null, null)],
    [trip(12, '2026-01-01', '2026-01-02'), trip(2, '2026-01-01', '2026-01-02')],
  ])('equal dates use stable numeric identity independent of read order', (...rows) => {
    const original = [...rows];
    expect(sortTripsByRelevance(rows, today).map((t) => t.id)).toEqual([2, 12]);
    expect(pickActiveTrip([...rows].reverse(), today)?.id).toBe(2);
    expect(rows).toEqual(original);
  });
  it('Family UUIDs take precedence over presentation numbers on equal dates', () => {
    const a = { ...trip(999, today, today), family_uuid: '10000000-0000-4000-8000-000000000001' };
    const b = { ...trip(1, today, today), family_uuid: '10000000-0000-4000-8000-000000000002' };
    expect(pickActiveTrip([b, a], today)).toBe(a);
    expect(pickActiveTrip([a, b], today)).toBe(a);
  });
});
