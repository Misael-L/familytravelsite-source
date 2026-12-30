import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-e238183';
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
it('older clients hold v27 even after the people domain empties', () => {
  let meta = originalCommandMetadata(undefined, 'guest_copies', [e('new')]);
  expect(prior.originalCommandDomains(meta)).toBeNull();
  expect(prior.originalCommandPending(meta)).toBe(true);
  meta = originalCommandMetadata(meta, 'guest_copies', []);
  expect(prior.originalCommandDomains(meta)).toBeNull();
  expect(originalCommandDomains(meta)?.guest_copies).toEqual([]);
});
for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
  it('preserves predecessor bytes for ' + d, () =>
    expect(JSON.stringify(originalCommandMetadata(undefined, d, [e(d)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, d, [e(d)]))
    )
  );
it('preserves every old domain through guest Copy journal transitions', () => {
  let meta;
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    meta = originalCommandMetadata(meta, d, [e(d)]);
  const before = originalCommandDomains(meta);
  meta = originalCommandMetadata(meta, 'guest_copies', [e('new')]);
  meta = originalCommandMetadata(meta, 'expense_commands', [e('expense_commands')]);
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    expect(originalCommandDomains(meta)?.[d]).toEqual(before?.[d]);
  expect(Object.is((originalCommandDomains(meta)?.guest_copies[0].row.body as { zero: number }).zero, -0)).toBe(true);
  expect(() => originalCommandMetadata(meta, 'trip_lifecycle', [e('new')])).toThrow();
});
it.each(['family.trip-planning-copy-attempt.v3', 'family.trip-planning-copy-cancellation-pending.v3'])(
  'retains exact %s',
  (format) =>
    expect(originalCommandPending(originalCommandMetadata(undefined, 'guest_copies', [e('op', { format })]))).toBe(true)
);
it.each([{}, [], { format: 'foreign' }, { format: 'family.trip-planning-copy-attempt.v3', extra: true }])(
  'rejects unknown proof %#',
  (proof) => expect(() => originalCommandMetadata(undefined, 'guest_copies', [e('op', proof)])).toThrow()
);
