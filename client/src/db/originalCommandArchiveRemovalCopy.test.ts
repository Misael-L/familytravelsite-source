import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-562b18e';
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
it('v23 clients hold v24 intact even when the new domain is empty', () => {
  let m = originalCommandMetadata(undefined, 'removal_copies', [e('new')]);
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(prior.originalCommandPending(m)).toBe(true);
  expect(prior.originalCommandBlocks(m, 'other')).toBe(true);
  expect(() => prior.originalCommandMetadata(m, 'trip_planning_copies', [])).toThrow('unsupported');
  m = originalCommandMetadata(m, 'removal_copies', []);
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(originalCommandDomains(m)?.removal_copies).toEqual([]);
});
for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
  it('keeps exact predecessor ' + d + ' bytes without new copy domain', () => {
    expect(JSON.stringify(originalCommandMetadata(undefined, d, [e(d)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, d, [e(d)]))
    );
  });
it('retains every old domain and lossless row values during v24 transitions', () => {
  let m;
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    m = originalCommandMetadata(m, d, [e(d)]);
  const before = originalCommandDomains(m);
  m = originalCommandMetadata(m, 'removal_copies', [e('new')]);
  m = originalCommandMetadata(m, 'expense_commands', [e('expense_commands')]);
  for (const d of Object.keys(prior.originalCommandDomains(undefined) ?? {}) as prior.OriginalCommandDomain[])
    expect(originalCommandDomains(m)?.[d]).toEqual(before?.[d]);
  const body = originalCommandDomains(m)?.removal_copies[0].row.body as { zero: number };
  expect(Object.is(body.zero, -0)).toBe(true);
});
it.each(['family.trip-planning-copy-attempt.v2', 'family.trip-planning-copy-cancellation-pending.v2'])(
  'accepts exact pending marker %s',
  (format) => {
    const m = originalCommandMetadata(undefined, 'removal_copies', [e('op', { format })]);
    expect(originalCommandPending(m)).toBe(true);
    expect(() => originalCommandMetadata(m, 'trip_planning_copies', [e('op')])).toThrow();
  }
);
it.each([
  {},
  [],
  { format: 'family.trip-planning-copy-attempt.v1' },
  { format: 'family.trip-planning-copy-attempt.v2', extra: true },
  { format: 'other' },
])('refuses foreign or extended marker %#', (proof) =>
  expect(() => originalCommandMetadata(undefined, 'removal_copies', [e('op', proof)])).toThrow()
);
