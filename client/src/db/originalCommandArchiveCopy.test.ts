import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-2c55acd';
import type { QueuedMutation } from './offlineDb';
import {
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from './originalCommandArchive';
const entry = (id: string, proof: unknown = null): OriginalCommandEntry => ({
  id,
  row: { id, body: { literal: undefined, zero: -0 } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state: 'pending',
  proof,
});
it('older v17 clients hold the new journal intact, including after its last copy is removed', () => {
  const m = originalCommandMetadata(undefined, 'trip_fx_copies', [entry('copy')]);
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(prior.originalCommandPending(m)).toBe(true);
  expect(prior.originalCommandBlocks(m, 'other')).toBe(true);
  expect(() => prior.originalCommandMetadata(m, 'expense_fx_commands', [])).toThrow('unsupported');
  const empty = originalCommandMetadata(m, 'trip_fx_copies', []);
  expect(prior.originalCommandDomains(empty)).toBeNull();
  expect(originalCommandDomains(empty)?.trip_fx_copies).toEqual([]);
});
const olderDomains = Object.keys(prior.originalCommandDomains(undefined)!) as prior.OriginalCommandDomain[];
it.each(olderDomains)('keeps the exact older %s format bytes when copies are absent', (d) => {
  const old = prior.originalCommandMetadata(undefined, d, [entry(d)]),
    next = originalCommandMetadata(undefined, d, [entry(d)]);
  expect(JSON.stringify(next)).toBe(JSON.stringify(old));
  expect(prior.originalCommandDomains(next)).not.toBeNull();
});
it('keeps other domains and copy originals exact across unrelated transitions', () => {
  const c = entry('copy'),
    m = originalCommandMetadata(undefined, 'trip_fx_copies', [c]);
  const next = originalCommandMetadata(m, 'expense_fx_commands', [entry('fx')]);
  expect(originalCommandDomains(next)?.trip_fx_copies).toEqual([c]);
  expect(Object.is((originalCommandDomains(next)!.trip_fx_copies[0].row.body as { zero: number }).zero, -0)).toBe(true);
  expect(originalCommandBlocks(next, 'new')).toBe(true);
});
it.each([
  { format: 'family.trip-fx-copy-attempt.v1', extra: true },
  { format: 'family.expense-fx-cancellation.v1', previous_outcome: {} },
  { format: 'other' },
  {},
])('refuses malformed or foreign pending copy proof %j', (proof) => {
  expect(() => originalCommandMetadata(undefined, 'trip_fx_copies', [entry('copy', proof)])).toThrow();
});
it('holds an attempted copy and rejects cross-domain operation reuse', () => {
  const m = originalCommandMetadata(undefined, 'trip_fx_copies', [
    entry('copy', { format: 'family.trip-fx-copy-attempt.v1' }),
  ]);
  expect(originalCommandPending(m)).toBe(true);
  expect(() => originalCommandMetadata(m, 'expense_fx_commands', [entry('copy')])).toThrow();
});
