import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-c683977';
import type { QueuedMutation } from './offlineDb';
import {
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  paymentArchiveDomains,
  type OriginalCommandEntry,
} from './originalCommandArchive';
const entry = (id: string, state: OriginalCommandEntry['state'] = 'pending'): OriginalCommandEntry => ({
  id,
  row: { id, body: { literal: undefined, zero: -0 } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state,
  proof: state === 'pending' ? null : { preserved: true },
});
it.each(paymentArchiveDomains)(
  'older v18 readers preserve an opaque %s journal even after its last entry is removed',
  (d) => {
    const m = originalCommandMetadata(undefined, d, [entry(d)]);
    expect(originalCommandDomains(m)?.[d]).toEqual([entry(d)]);
    expect(prior.originalCommandDomains(m)).toBeNull();
    expect(prior.originalCommandPending(m)).toBe(true);
    expect(prior.originalCommandBlocks(m, 'anything')).toBe(true);
    expect(() => prior.originalCommandMetadata(m, 'trip_fx_copies', [])).toThrow('unsupported');
    const empty = originalCommandMetadata(m, d, []);
    expect(prior.originalCommandDomains(empty)).toBeNull();
    expect(originalCommandDomains(empty)?.[d]).toEqual([]);
  }
);
const older = Object.keys(prior.originalCommandDomains(undefined)!) as prior.OriginalCommandDomain[];
it.each(older)('keeps exact prior %s bytes when payment domains are unused', (d) => {
  expect(JSON.stringify(originalCommandMetadata(undefined, d, [entry(d)]))).toBe(
    JSON.stringify(prior.originalCommandMetadata(undefined, d, [entry(d)]))
  );
});
it('retains other domain bytes through new and unrelated transitions without downconversion', () => {
  const e = entry('copy', 'committed'),
    p = entry('payment'),
    old = prior.originalCommandMetadata(undefined, 'trip_fx_copies', [e]),
    m = originalCommandMetadata(old, 'payment_commands', [p]),
    next = originalCommandMetadata(m, 'payment_commands', []),
    final = originalCommandMetadata(next, 'expense_fx_commands', [entry('fx')]);
  expect(originalCommandDomains(final)?.trip_fx_copies).toEqual([e]);
  expect(Object.is((originalCommandDomains(final)!.trip_fx_copies[0].row.body as { zero: number }).zero, -0)).toBe(
    true
  );
  expect(prior.originalCommandDomains(final)).toBeNull();
  expect(originalCommandPending(m)).toBe(true);
  expect(originalCommandBlocks(m, 'payment')).toBe(true);
  expect(() => originalCommandMetadata(m, 'expense_fx_commands', [p])).toThrow();
});
it.each(paymentArchiveDomains)('rejects foreign pending proofs and invalid %s states', (d) => {
  const pending = entry(d);
  pending.proof = { format: 'family.expense-fx-cancellation.v1', previous_outcome: {} };
  expect(() => originalCommandMetadata(undefined, d, [pending])).toThrow();
  const proposed = entry(d, 'proposed'),
    superseded = entry(d, 'superseded');
  if (d.endsWith('governance')) {
    expect(originalCommandDomains(originalCommandMetadata(undefined, d, [proposed]))?.[d]).toEqual([proposed]);
    expect(originalCommandDomains(originalCommandMetadata(undefined, d, [superseded]))?.[d]).toEqual([superseded]);
  } else {
    expect(() => originalCommandMetadata(undefined, d, [proposed])).toThrow();
    expect(() => originalCommandMetadata(undefined, d, [superseded])).toThrow();
  }
  expect(() => originalCommandMetadata(undefined, d, [entry(d, 'rejected')])).toThrow();
});
