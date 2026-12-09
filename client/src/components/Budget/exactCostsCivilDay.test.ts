import { expect, it } from 'vitest';
import { exactCostsCivilDay } from './exactCostsCivilDay';
it.each([
  ['en-US', 'Jan 1, 2026'],
  ['es-ES', '1 ene 2026'],
  ['ar-SA', '١ يناير ٢٠٢٦'],
])('presents January 1 in %s without shifting the saved day', (locale, expected) => {
  expect(exactCostsCivilDay('2026-01-01', locale, 'undated')).toBe(expected);
});
it('keeps the Gregorian year when the locale normally uses a Buddhist calendar', () => {
  expect(exactCostsCivilDay('2026-01-01', 'th-TH', 'undated')).toContain('2026');
  expect(exactCostsCivilDay('2026-01-01', 'th-TH', 'undated')).not.toContain('2569');
});
it.each([null, 'undated'])('keeps undated %s undated', (day) => {
  expect(exactCostsCivilDay(day, 'es-ES', 'Sin fecha')).toBe('Sin fecha');
});
it.each(['2026-02-30', '2026-13-01', 'not a date', '2026-1-01'])(
  'does not normalize invalid day %s into a different saved date',
  (day) => {
    expect(exactCostsCivilDay(day, 'es-ES', 'Sin fecha')).toBe(day);
  }
);
it('falls back to the exact saved ISO day for an unsupported locale', () => {
  expect(exactCostsCivilDay('2026-01-01', '!bad locale!', 'undated')).toBe('2026-01-01');
});
