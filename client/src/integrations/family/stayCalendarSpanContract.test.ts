import { describe, expect, it } from 'vitest';
import { stayCalendarSpan, stayCalendarSpanState } from './stayCalendarSpanContract';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const arrival = { id: id(1), day_index: 1, civil_day: null };
const departure = { id: id(2), day_index: 3, civil_day: null };
const dates = { kind: 'trip_days', arrival, departure };
const state = {
  format: 'family.stay-calendar.v1',
  trip_id: id(3),
  stay_id: id(4),
  trip_revision: 9,
  stay_revision: 2,
  active: true,
  dates,
  valid_order: true,
};
describe('explicit stay calendars', () => {
  it('retains undated identities without generating dates', () =>
    expect(stayCalendarSpanState.parse(state)).toEqual(state));
  it('retains actual observed civil dates alongside stable day IDs', () => {
    const s = { ...state, dates: { ...dates, arrival: { ...arrival, civil_day: '2028-02-29' } } };
    expect(stayCalendarSpanState.parse(s)).toEqual(s);
  });
  it('supports same-day spans and explicit midnight-independent civil dates', () => {
    expect(stayCalendarSpan.parse({ ...dates, departure: arrival })).toEqual({ ...dates, departure: arrival });
    const civil = { kind: 'civil', arrival_date: '0001-01-01', departure_date: '9999-12-31' };
    expect(stayCalendarSpan.parse(civil)).toEqual(civil);
  });
  it.each(['2027-02-29', '2028-02-30', '0000-01-01', '2027-13-01', '2027-01-01T00:00Z', 'infinity'])(
    'rejects invalid civil date %s',
    (date) => {
      expect(
        stayCalendarSpan.safeParse({ kind: 'civil', arrival_date: date, departure_date: '9999-12-31' }).success
      ).toBe(false);
      expect(stayCalendarSpan.safeParse({ ...dates, arrival: { ...arrival, civil_day: date } }).success).toBe(false);
    }
  );
  it.each([0, -1, 1.5, 2147483648, '1', null])('rejects invalid day order %s', (day_index) => {
    expect(stayCalendarSpan.safeParse({ ...dates, arrival: { ...arrival, day_index } }).success).toBe(false);
  });
  it('requires one observation for one identity regardless of UUID casing', () => {
    expect(stayCalendarSpan.safeParse({ ...dates, departure: { ...departure, id: arrival.id } }).success).toBe(false);
  });
  it('keeps invalid retained Trash visible but disallows an active reversed span', () => {
    const reversed = { ...state, dates: { ...dates, arrival: departure, departure: arrival }, valid_order: false };
    expect(stayCalendarSpanState.safeParse(reversed).success).toBe(false);
    expect(stayCalendarSpanState.parse({ ...reversed, active: false })).toEqual({ ...reversed, active: false });
  });
  it('does not trust a claimed order flag', () =>
    expect(stayCalendarSpanState.safeParse({ ...state, valid_order: false }).success).toBe(false));
  it.each([
    {},
    { kind: 'unspecified' },
    { ...dates, unexpected: true },
    { ...dates, arrival: { ...arrival, extra: 1 } },
    { ...dates, arrival: { id: arrival.id, day_index: 1 } },
    { kind: 'civil', arrival_date: '2028-01-02', departure_date: '2028-01-01' },
  ])('rejects incomplete or ambiguous intent %#', (value) => {
    expect(stayCalendarSpan.safeParse(value).success).toBe(false);
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects unsafe revision %s', (stay_revision) => {
    expect(stayCalendarSpanState.safeParse({ ...state, stay_revision }).success).toBe(false);
  });
  it('refuses unknown or omitted state fields', () => {
    expect(stayCalendarSpanState.safeParse({ ...state, extra: true }).success).toBe(false);
    expect(stayCalendarSpanState.safeParse({ ...state, active: undefined }).success).toBe(false);
  });
});
