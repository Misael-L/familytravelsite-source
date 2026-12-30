import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-11d7307a';
import type { QueuedMutation } from './offlineDb';
import { originalCommandDomains, originalCommandMetadata, type OriginalCommandEntry } from './originalCommandArchive';
const entry = (id: string): OriginalCommandEntry => ({
  id,
  row: { id, body: { format: 'family.trip-sharing-original.v1', zero: -0, literal: undefined } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state: 'pending',
  proof: null,
});
it('archive30 preserves exact prior domains and remains30 after emptying or other-domain updates', () => {
  let m = originalCommandMetadata(undefined, 'trip_sharing', [entry('new')]);
  expect(m.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v30');
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(prior.originalCommandPending(m)).toBe(true);
  expect(() => prior.originalCommandMetadata(m, 'trip_metadata', [])).toThrow();
  m = originalCommandMetadata(m, 'trip_sharing', []);
  m = originalCommandMetadata(m, 'expense_commands', []);
  expect(m.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v30');
  expect(prior.originalCommandDomains(m)).toBeNull();
});
for (const domain of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
  it('retains exact archive29 predecessor output for ' + domain, () => {
    expect(JSON.stringify(originalCommandMetadata(undefined, domain, [entry(domain)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, domain, [entry(domain)]))
    );
  });
it('merges sharing without rewriting signed zeros, undefined fields or other retained domains', () => {
  let m;
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    m = originalCommandMetadata(m, d, [entry(d)]);
  const before = originalCommandDomains(m);
  m = originalCommandMetadata(m, 'trip_sharing', [entry('sharing')]);
  const after = originalCommandDomains(m);
  for (const d of Object.keys(before ?? {}) as (keyof NonNullable<typeof before>)[])
    if (d !== 'trip_sharing') expect(after?.[d]).toEqual(before?.[d]);
  const body = after?.trip_sharing[0].row.body as { zero: number; literal?: unknown };
  expect(Object.is(body.zero, -0)).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(body, 'literal')).toBe(true);
  const bad = structuredClone(m);
  (bad.familyBookingCreationArchive as { format: string }).format = 'family.original-command-archive.v29';
  expect(originalCommandDomains(bad)).toBeNull();
});
