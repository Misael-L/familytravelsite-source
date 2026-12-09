import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-b275e36';
import type { QueuedMutation } from './offlineDb';
import {
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from './originalCommandArchive';
const domains = [
  'expense_fx_commands',
  'expense_fx_reviews',
  'expense_fx_deletions',
  'expense_fx_delete_reviews',
] as const;
const entry = (id: string, state: OriginalCommandEntry['state'] = 'committed'): OriginalCommandEntry => ({
  id,
  row: { id, body: { literal: undefined, zero: -0 } } as QueuedMutation,
  row_sha256: 'a'.repeat(64),
  state,
  proof: state === 'pending' ? null : { preserved: true },
});
it.each(domains)('preserves %s as opaque to the frozen v16 client', (domain) => {
  const p = entry(domain, 'pending'),
    m = originalCommandMetadata(undefined, domain, [p]);
  expect(originalCommandDomains(m)?.[domain]).toEqual([p]);
  expect(prior.originalCommandDomains(m)).toBeNull();
  expect(prior.originalCommandPending(m)).toBe(true);
  expect(prior.originalCommandBlocks(m, 'anything')).toBe(true);
  expect(() => prior.originalCommandMetadata(m, 'expense_bundles', [])).toThrow('unsupported');
  expect(originalCommandBlocks(m, 'another')).toBe(true);
  const next = originalCommandMetadata(m, domain, []);
  expect(prior.originalCommandDomains(next)).toBeNull();
});
it.each([
  'booking_creation',
  'booking_lifecycle',
  'plan_governance',
  'file_selection',
  'expense_commands',
  'expense_reviews',
  'receipt_commands',
  'receipt_reviews',
  'expense_bundles',
  'expense_bundle_reviews',
] as const)('keeps exact %s legacy metadata bytes when no FX exists', (domain) => {
  const old = prior.originalCommandMetadata(undefined, domain, [entry(domain)]),
    next = originalCommandMetadata(undefined, domain, [entry(domain)]);
  expect(next).toEqual(old);
  expect(JSON.stringify(next)).toBe(JSON.stringify(old));
  expect(prior.originalCommandDomains(next)).not.toBeNull();
});
it('settles another domain without rewriting FX originals or downconverting the new format', () => {
  const e = entry('fx'),
    m = originalCommandMetadata(undefined, 'expense_fx_commands', [e]);
  const n = originalCommandMetadata(m, 'receipt_commands', [entry('receipt')]),
    d = originalCommandDomains(n)!;
  expect(d.expense_fx_commands[0]).toEqual(e);
  expect(Object.prototype.hasOwnProperty.call(d.expense_fx_commands[0].row.body, 'literal')).toBe(true);
  expect(Object.is((d.expense_fx_commands[0].row.body as { zero: number }).zero, -0)).toBe(true);
  expect(originalCommandPending(n)).toBe(false);
  expect(originalCommandBlocks(n, 'fx')).toBe(true);
});
it.each(domains)('enforces dialect-specific pending and terminal proof states for %s', (domain) => {
  const review = domain.includes('reviews'),
    e = entry('fx', 'proposed');
  if (review) expect(() => originalCommandMetadata(undefined, domain, [e])).toThrow();
  else
    expect(originalCommandDomains(originalCommandMetadata(undefined, domain, [e]))?.[domain][0].state).toBe('proposed');
  const p = entry('pending', 'pending');
  p.proof = {
    format:
      domain === 'expense_fx_deletions'
        ? 'family.expense-fx-delete-cancellation.v1'
        : 'family.expense-fx-cancellation.v1',
    previous_outcome: { literal: true },
  };
  if (review) expect(() => originalCommandMetadata(undefined, domain, [p])).toThrow();
  else expect(originalCommandDomains(originalCommandMetadata(undefined, domain, [p]))?.[domain]).toEqual([p]);
});
it('rejects operation reuse across FX and non-FX domains and unsupported newer formats', () => {
  const m = originalCommandMetadata(undefined, 'expense_bundles', [entry('same')]);
  expect(() => originalCommandMetadata(m, 'expense_fx_commands', [entry('same')])).toThrow();
  m.familyBookingCreationArchive = { format: 'family.original-command-archive.v18' };
  expect(originalCommandPending(m)).toBe(true);
  expect(() => originalCommandMetadata(m, 'expense_fx_commands', [])).toThrow('unsupported');
});
