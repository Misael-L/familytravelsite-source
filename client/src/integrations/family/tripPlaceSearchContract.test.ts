import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseTripPlaceSearch, tripPlaceSearchQuery } from './tripPlaceSearchContract';
const id = (n: number) => `ac328000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = { version: 1 as const, family_id: id(1), user_id: id(2), person_id: id(3), session_id: id(4) };
function fixture() {
  return {
    format: 'family.trip-place-search.v1' as const,
    scope: { ...scope },
    query: '%_\\',
    complete: true as const,
    count: 2,
    matches: [
      { trip_id: id(5), places: ['Café %_\\', 'Other café'] },
      { trip_id: id(6), places: ['Retained city'] },
    ],
  };
}
it('preserves exact literal query and complete UUID labels without presentation IDs', () => {
  const p = fixture();
  expect(parseTripPlaceSearch(p, { scope, query: '  %_\\  ' })).toEqual(p);
  expect(tripPlaceSearchQuery('  Café 👋 ')).toBe('Café 👋');
});
it('accepts an explicitly complete empty result', () => {
  const p = { ...fixture(), matches: [], count: 0 };
  expect(parseTripPlaceSearch(p, { scope, query: p.query }).matches).toEqual([]);
});
it.each(['family_id', 'user_id', 'person_id', 'session_id'] as const)('refuses a foreign %s', (field) => {
  const p = fixture();
  p.scope[field] = id(99);
  expect(() => parseTripPlaceSearch(p, { scope, query: p.query })).toThrow();
});
it.each([
  'count',
  'complete',
  'query',
  'format',
  'duplicate-trip',
  'order',
  'duplicate-label',
  'empty-label',
  'too-many-labels',
  'oversized-label',
  'unknown-root',
  'unknown-row',
  'unknown-scope',
])('refuses %s instead of partial results', (kind) => {
  const p = fixture();
  if (kind === 'count') p.count = 1;
  if (kind === 'complete') Object.assign(p, { complete: false });
  if (kind === 'query') p.query = 'Other';
  if (kind === 'format') Object.assign(p, { format: 'old' });
  if (kind === 'duplicate-trip') p.matches[1].trip_id = p.matches[0].trip_id;
  if (kind === 'order') p.matches.reverse();
  if (kind === 'duplicate-label') p.matches[0].places = ['Same', 'Same'];
  if (kind === 'empty-label') p.matches[0].places = [' '];
  if (kind === 'too-many-labels') p.matches[0].places = ['One', 'Two', 'Three', 'Four'];
  if (kind === 'oversized-label') p.matches[0].places = ['a'.repeat(2001)];
  if (kind === 'unknown-root') Object.assign(p, { next_cursor: 'partial' });
  if (kind === 'unknown-row') Object.assign(p.matches[0], { note: 'private' });
  if (kind === 'unknown-scope') Object.assign(p.scope, { trip_id: id(7) });
  expect(() => parseTripPlaceSearch(p, { scope, query: '%_\\' })).toThrow();
});
it.each(['', 'a', 'x'.repeat(201), null])('refuses invalid query %s', (query) => {
  expect(() => tripPlaceSearchQuery(query)).toThrow();
});
it('admits a complete packet larger than a table row cap', () => {
  const p = {
    ...fixture(),
    count: 501,
    matches: Array.from({ length: 501 }, (_, i) => ({ trip_id: id(i + 10), places: ['match'] })),
  };
  expect(parseTripPlaceSearch(p, { scope, query: p.query }).matches).toHaveLength(501);
});

const liveFile = process.env.FAMILY_TRIP_PLACE_SEARCH328_FIXTURES;
it.skipIf(!liveFile)(
  'parses genuine complete REST results with independently bound Family/session expectations',
  () => {
    const input = JSON.parse(readFileSync(liveFile!, 'utf8'));
    expect(liveFile!.startsWith('/private/tmp/family-trip-search328-')).toBe(true);
    for (const row of input.cases) {
      const parsed = parseTripPlaceSearch(row.packet, { scope: row.scope, query: row.query });
      expect(parsed.count).toBe(row.expected_count);
      expect(parsed.matches.map((m) => m.trip_id)).toEqual(row.expected_trips);
    }
    writeFileSync(
      input.proof,
      JSON.stringify({
        complete: true,
        genuine_cases: input.cases.length,
        max_matches: Math.max(...input.cases.map((c: { expected_count: number }) => c.expected_count)),
      }) + '\n'
    );
  }
);
