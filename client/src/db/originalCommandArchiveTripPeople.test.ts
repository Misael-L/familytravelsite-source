import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-34daf585';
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
it('older clients hold v26 even after the people domain empties', () => {
  let meta = originalCommandMetadata(undefined, 'trip_people', [e('new')]);
  expect(prior.originalCommandDomains(meta)).toBeNull();
  expect(prior.originalCommandPending(meta)).toBe(true);
  meta = originalCommandMetadata(meta, 'trip_people', []);
  expect(prior.originalCommandDomains(meta)).toBeNull();
  expect(originalCommandDomains(meta)?.trip_people).toEqual([]);
});
for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
  it('preserves predecessor bytes for ' + d, () =>
    expect(JSON.stringify(originalCommandMetadata(undefined, d, [e(d)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, d, [e(d)]))
    )
  );
it('preserves every old domain through people journal transitions', () => {
  let meta;
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    meta = originalCommandMetadata(meta, d, [e(d)]);
  const before = originalCommandDomains(meta);
  meta = originalCommandMetadata(meta, 'trip_people', [e('new')]);
  meta = originalCommandMetadata(meta, 'expense_commands', [e('expense_commands')]);
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    expect(originalCommandDomains(meta)?.[d]).toEqual(before?.[d]);
  expect(Object.is((originalCommandDomains(meta)?.trip_people[0].row.body as { zero: number }).zero, -0)).toBe(true);
  expect(() => originalCommandMetadata(meta, 'trip_lifecycle', [e('new')])).toThrow();
});
it.each(['family.trip-people-attempt.v1', 'family.trip-people-cancellation-pending.v1'])('retains exact %s', (format) =>
  expect(originalCommandPending(originalCommandMetadata(undefined, 'trip_people', [e('op', { format })]))).toBe(true)
);
it.each([{}, [], { format: 'foreign' }, { format: 'family.trip-people-attempt.v1', extra: true }])(
  'rejects unknown proof %#',
  (proof) => expect(() => originalCommandMetadata(undefined, 'trip_people', [e('op', proof)])).toThrow()
);
