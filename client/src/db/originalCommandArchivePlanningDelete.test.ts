import { expect, it } from 'vitest';
import * as prior from '../../tests/fixtures/originalCommandArchive-02c51aa';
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
for (const domain of ['expense_planning_deletions', 'expense_planning_delete_reviews'] as const) {
  it(`archive22 refuses ${domain} even after it is emptied`, () => {
    const m = originalCommandMetadata(undefined, domain, [e('new')]);
    expect((m.familyBookingCreationArchive as any).format).toBe('family.original-command-archive.v23');
    expect(prior.originalCommandDomains(m)).toBeNull();
    expect(prior.originalCommandPending(m)).toBe(true);
    expect(() => prior.originalCommandMetadata(m, 'booking_creation', [])).toThrow('unsupported');
    const empty = originalCommandMetadata(m, domain, []);
    expect(prior.originalCommandDomains(empty)).toBeNull();
    expect(originalCommandDomains(empty)![domain]).toEqual([]);
  });
  it.each(['family.expense-planning-delete-attempt.v2', 'family.expense-planning-delete-cancellation-pending.v2'])(
    `${domain} retains pending %s`,
    (format) => {
      const m = originalCommandMetadata(undefined, domain, [e('id', { format })]);
      expect(originalCommandPending(m)).toBe(true);
      expect(() => originalCommandMetadata(m, 'expense_commands', [e('id')])).toThrow();
    }
  );
  it.each([
    { format: 'unknown' },
    { format: 'family.expense-planning-delete-attempt.v2', extra: true },
    { format: 'family.expense-planning-attempt.v1' },
    [],
    {},
  ])(`${domain} refuses unknown marker %#`, (proof) =>
    expect(() => originalCommandMetadata(undefined, domain, [e('id', proof)])).toThrow()
  );
  it.each(['committed', 'cancelled'] as const)(`${domain} preserves terminal %s`, (state) => {
    const m = originalCommandMetadata(undefined, domain, [
      { ...e('id'), state, proof: { format: 'protocol-checked' } },
    ]);
    expect(originalCommandPending(m)).toBe(false);
  });
}
it.each(Object.keys(prior.originalCommandDomains(undefined)!) as prior.OriginalCommandDomain[])(
  'preserves predecessor %s bytes when new domains are absent',
  (domain) => {
    expect(JSON.stringify(originalCommandMetadata(undefined, domain, [e(domain)]))).toBe(
      JSON.stringify(prior.originalCommandMetadata(undefined, domain, [e(domain)]))
    );
  }
);
it('retains every old domain and lossless values in the new format', () => {
  let m: any;
  for (const d of Object.keys(prior.originalCommandDomains(undefined)!) as prior.OriginalCommandDomain[])
    m = originalCommandMetadata(m, d, [e(d)]);
  const before = originalCommandDomains(m)!;
  m = originalCommandMetadata(m, 'expense_planning_deletions', [e('new')]);
  for (const d of Object.keys(prior.originalCommandDomains(undefined)!))
    expect(originalCommandDomains(m)![d]).toEqual(before[d]);
  expect(Object.is((originalCommandDomains(m)!.booking_creation[0].row.body as any).zero, -0)).toBe(true);
});
it('allows proposed removal history and refuses it for reviews', () => {
  expect(
    originalCommandDomains(
      originalCommandMetadata(undefined, 'expense_planning_deletions', [{ ...e('id'), state: 'proposed', proof: {} }])
    )!.expense_planning_deletions[0].state
  ).toBe('proposed');
  expect(() =>
    originalCommandMetadata(undefined, 'expense_planning_delete_reviews', [
      { ...e('id'), state: 'proposed', proof: {} },
    ])
  ).toThrow();
});
