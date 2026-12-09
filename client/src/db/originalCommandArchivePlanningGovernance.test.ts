import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-c728abc';
import type { QueuedMutation } from './offlineDb';
import {
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from './originalCommandArchive';
const entry = (id: string, proof: unknown = null): OriginalCommandEntry => ({
  id,
  row: { id, body: { zero: -0, literal: undefined } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state: 'pending',
  proof,
});
it('an older archive21 writer refuses archive22 even when its new domain is emptied', () => {
  const m = originalCommandMetadata(undefined, 'planning_governance', [entry('copy')]);
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(prior.originalCommandPending(m)).toBe(true);
  expect(() => prior.originalCommandMetadata(m, 'payment_commands', [])).toThrow('unsupported');
  const empty = originalCommandMetadata(m, 'planning_governance', []);
  expect(prior.originalCommandDomains(empty)).toBeNull();
  expect(originalCommandDomains(empty)!.planning_governance).toEqual([]);
});
it.each(Object.keys(prior.originalCommandDomains(undefined)!) as prior.OriginalCommandDomain[])(
  'leaves predecessor %s bytes exact while planning governance are absent',
  (domain) => {
    const old = prior.originalCommandMetadata(undefined, domain, [entry(domain)]),
      next = originalCommandMetadata(undefined, domain, [entry(domain)]);
    expect(JSON.stringify(next)).toBe(JSON.stringify(old));
  }
);
it('preserves every other domain and lossless numeric/undefined originals', () => {
  const original = entry('old'),
    old = originalCommandMetadata(undefined, 'payment_commands', [original]),
    next = originalCommandMetadata(old, 'planning_governance', [entry('new')]);
  expect(originalCommandDomains(next)!.payment_commands).toEqual([original]);
  const back = originalCommandMetadata(next, 'payment_commands', []);
  expect(originalCommandDomains(back)!.planning_governance).toEqual([entry('new')]);
  expect(Object.is((originalCommandDomains(next)!.payment_commands[0].row.body as any).zero, -0)).toBe(true);
});
it.each(['family.planning-governance-attempt.v1', 'family.planning-governance-cancellation-pending.v1'])(
  'recognizes durable %s without admitting replay',
  (format) => {
    const m = originalCommandMetadata(undefined, 'planning_governance', [entry('held', { format })]);
    expect(originalCommandPending(m)).toBe(true);
    expect(() => originalCommandMetadata(m, 'payment_commands', [entry('held')])).toThrow();
  }
);
it.each([
  { format: 'family.trip-fx-copy-attempt.v1' },
  { format: 'family.planning-governance-attempt.v1', extra: true },
  { format: 'unknown' },
  {},
  [],
  { format: 'family.planning-governance-cancellation-pending.v1', outcome: {} },
])('rejects unknown pending proof %j', (proof) => {
  expect(() => originalCommandMetadata(undefined, 'planning_governance', [entry('copy', proof)])).toThrow();
});

it.each(['proposed', 'committed', 'cancelled', 'superseded'] as const)(
  'retains terminal %s without a pending row',
  (state) => {
    const m = originalCommandMetadata(undefined, 'planning_governance', [
      { ...entry('terminal'), state, proof: { format: 'protocol-verified' } },
    ]);
    expect(originalCommandPending(m)).toBe(false);
    expect(originalCommandDomains(m)!.planning_governance[0].state).toBe(state);
  }
);
it('does not admit a rejected state from an unrelated protocol', () => {
  expect(() =>
    originalCommandMetadata(undefined, 'planning_governance', [{ ...entry('bad'), state: 'rejected', proof: {} }])
  ).toThrow();
});
