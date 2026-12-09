import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-be331d6';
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
it('an older archive19 writer refuses archive20 even when its new domain is emptied', () => {
  const m = originalCommandMetadata(undefined, 'trip_planning_copies', [entry('copy')]);
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(prior.originalCommandPending(m)).toBe(true);
  expect(() => prior.originalCommandMetadata(m, 'payment_commands', [])).toThrow('unsupported');
  const empty = originalCommandMetadata(m, 'trip_planning_copies', []);
  expect(prior.originalCommandDomains(empty)).toBeNull();
  expect(originalCommandDomains(empty)!.trip_planning_copies).toEqual([]);
});
it.each(Object.keys(prior.originalCommandDomains(undefined)!) as prior.OriginalCommandDomain[])(
  'leaves predecessor %s bytes exact while planning copies are absent',
  (domain) => {
    const old = prior.originalCommandMetadata(undefined, domain, [entry(domain)]),
      next = originalCommandMetadata(undefined, domain, [entry(domain)]);
    expect(JSON.stringify(next)).toBe(JSON.stringify(old));
  }
);
it('preserves every other domain and lossless numeric/undefined originals', () => {
  const original = entry('old'),
    old = originalCommandMetadata(undefined, 'payment_commands', [original]),
    next = originalCommandMetadata(old, 'trip_planning_copies', [entry('new')]);
  expect(originalCommandDomains(next)!.payment_commands).toEqual([original]);
  const back = originalCommandMetadata(next, 'payment_commands', []);
  expect(originalCommandDomains(back)!.trip_planning_copies).toEqual([entry('new')]);
  expect(Object.is((originalCommandDomains(next)!.payment_commands[0].row.body as any).zero, -0)).toBe(true);
});
it.each(['family.trip-planning-copy-attempt.v1', 'family.trip-planning-copy-cancellation-pending.v1'])(
  'recognizes durable %s without admitting replay',
  (format) => {
    const m = originalCommandMetadata(undefined, 'trip_planning_copies', [entry('held', { format })]);
    expect(originalCommandPending(m)).toBe(true);
    expect(() => originalCommandMetadata(m, 'payment_commands', [entry('held')])).toThrow();
  }
);
it.each([
  { format: 'family.trip-fx-copy-attempt.v1' },
  { format: 'family.trip-planning-copy-attempt.v1', extra: true },
  { format: 'unknown' },
  {},
  [],
  { format: 'family.trip-planning-copy-cancellation-pending.v1', outcome: {} },
])('rejects unknown pending proof %j', (proof) => {
  expect(() => originalCommandMetadata(undefined, 'trip_planning_copies', [entry('copy', proof)])).toThrow();
});
