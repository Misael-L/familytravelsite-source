import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-0167ba90';
import type { QueuedMutation } from './offlineDb';
import { originalCommandDomains, originalCommandMetadata, type OriginalCommandEntry } from './originalCommandArchive';
const entry = (id: string, v2 = false): OriginalCommandEntry => ({
  id,
  row: {
    id,
    body: {
      format: v2 ? 'family.trip-metadata-original.v2' : 'family.trip-metadata-original.v1',
      zero: -0,
      literal: undefined,
    },
  } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state: 'pending',
  proof: null,
});
it('promotes only v2 metadata to29 and keeps29 after emptying or writing another domain', () => {
  const v1 = originalCommandMetadata(undefined, 'trip_metadata', [entry('old')]);
  expect(v1.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v28');
  expect(prior.originalCommandDomains(v1)).not.toBeNull();
  let mixed = originalCommandMetadata(v1, 'trip_metadata', [entry('old'), entry('new', true)]);
  expect(mixed.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v29');
  expect(prior.originalCommandDomains(mixed)).toBeNull();
  expect(prior.originalCommandPending(mixed)).toBe(true);
  expect(() => prior.originalCommandMetadata(mixed, 'trip_metadata', [])).toThrow();
  mixed = originalCommandMetadata(mixed, 'trip_metadata', []);
  mixed = originalCommandMetadata(mixed, 'expense_commands', []);
  expect(prior.originalCommandDomains(mixed)).toBeNull();
  expect(originalCommandDomains(mixed)?.trip_metadata).toEqual([]);
  expect(prior.originalCommandPending(mixed)).toBe(true);
});
for (const domain of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
  it('retains exact28 predecessor output for ' + domain, () => {
    expect(JSON.stringify(originalCommandMetadata(undefined, domain, [entry(domain)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, domain, [entry(domain)]))
    );
  });
it('preserves all domains and lossless body metadata while adding v2', () => {
  let meta;
  for (const domain of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    meta = originalCommandMetadata(meta, domain, [entry(domain)]);
  const before = originalCommandDomains(meta);
  meta = originalCommandMetadata(meta, 'trip_metadata', [entry('trip_metadata'), entry('v2', true)]);
  for (const domain of Object.keys(before ?? {}) as prior.OriginalCommandDomain[])
    if (domain !== 'trip_metadata') expect(originalCommandDomains(meta)?.[domain]).toEqual(before?.[domain]);
  const body = originalCommandDomains(meta)?.trip_metadata[1].row.body as { zero: number; literal?: unknown };
  expect(Object.is(body.zero, -0)).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(body, 'literal')).toBe(true);
  const malformed = structuredClone(meta);
  (malformed.familyBookingCreationArchive as { format: string }).format = 'family.original-command-archive.v28';
  expect(originalCommandDomains(malformed)).toBeNull();
});
