import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-f611652';
import type { QueuedMutation } from './offlineDb';
import {
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from './originalCommandArchive';
const e = (id: string, proof: unknown = null): OriginalCommandEntry => ({
  id,
  row: { id, body: { zero: -0, literal: undefined } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state: 'pending',
  proof,
});
it('makes v24 clients hold v25 even after the new domain empties', () => {
  let meta = originalCommandMetadata(undefined, 'trip_lifecycle', [e('new')]);
  expect(prior.originalCommandDomains(meta)).toBeNull();
  expect(prior.originalCommandPending(meta)).toBe(true);
  expect(() => prior.originalCommandMetadata(meta, 'removal_copies', [])).toThrow('unsupported');
  meta = originalCommandMetadata(meta, 'trip_lifecycle', []);
  expect(prior.originalCommandDomains(meta)).toBeNull();
  expect(originalCommandDomains(meta)?.trip_lifecycle).toEqual([]);
});
for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
  it('preserves exact predecessor format and bytes for ' + d, () => {
    expect(JSON.stringify(originalCommandMetadata(undefined, d, [e(d)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, d, [e(d)]))
    );
  });
it('preserves all older domains and lossless values after lifecycle transitions', () => {
  let meta;
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    meta = originalCommandMetadata(meta, d, [e(d)]);
  const before = originalCommandDomains(meta);
  meta = originalCommandMetadata(meta, 'trip_lifecycle', [e('new')]);
  meta = originalCommandMetadata(meta, 'expense_commands', [e('expense_commands')]);
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    expect(originalCommandDomains(meta)?.[d]).toEqual(before?.[d]);
  expect(Object.is((originalCommandDomains(meta)?.trip_lifecycle[0].row.body as { zero: number }).zero, -0)).toBe(true);
});
it.each(['family.trip-lifecycle-attempt.v1', 'family.trip-lifecycle-cancellation-pending.v1'])(
  'retains exact %s',
  (format) => {
    const meta = originalCommandMetadata(undefined, 'trip_lifecycle', [e('op', { format })]);
    expect(originalCommandPending(meta)).toBe(true);
    expect(() => originalCommandMetadata(meta, 'expense_commands', [e('op')])).toThrow();
  }
);
it.each([{}, [], { format: 'foreign' }, { format: 'family.trip-lifecycle-attempt.v1', extra: true }])(
  'rejects unknown or extended proof %#',
  (proof) => {
    expect(() => originalCommandMetadata(undefined, 'trip_lifecycle', [e('op', proof)])).toThrow();
  }
);
