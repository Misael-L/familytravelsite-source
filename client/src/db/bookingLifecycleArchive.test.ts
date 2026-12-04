import { expect, it } from 'vitest';
import * as frozen from '../../tests/fixtures/originalCommandArchive-a6c0c3';
import {
  originalCommandDomains,
  originalCommandMetadata,
  originalCommandPending,
  type OriginalCommandEntry,
} from './originalCommandArchive';
const e: OriginalCommandEntry = {
  id: 'lifecycle',
  row: { id: 'lifecycle', schemaVersion: 19, body: { retained: undefined, zero: -0 } } as never,
  row_sha256: 'a'.repeat(64),
  state: 'pending',
  proof: null,
};
it('the exact previous v9 reader holds v10 opaque and refuses rewriting it', () => {
  const meta = originalCommandMetadata(undefined, 'booking_lifecycle', [e]);
  expect(frozen.originalCommandDomains(meta)).toBeNull();
  expect(frozen.originalCommandPending(meta)).toBe(true);
  expect(() => frozen.originalCommandMetadata(meta, 'booking_units', [])).toThrow('unsupported');
  expect(originalCommandDomains(meta)?.booking_lifecycle[0]).toEqual(e);
  expect(Object.is((originalCommandDomains(meta)?.booking_lifecycle[0].row.body as { zero: number }).zero, -0)).toBe(
    true
  );
});
it.each([7, 9, 17])(
  'earlier writer format with schema%s stays byte-equivalent before lifecycle use',
  (schemaVersion) => {
    const row = {
      ...e,
      id: 'old',
      row: { ...e.row, id: 'old', schemaVersion },
      state: 'committed' as const,
      proof: { confirmed: true },
    };
    const old = frozen.originalCommandMetadata(undefined, 'booking_units', [row]);
    expect(originalCommandMetadata(old, 'booking_creation', [])).toEqual(
      frozen.originalCommandMetadata(old, 'booking_creation', [])
    );
    expect(originalCommandDomains(old)?.booking_lifecycle).toEqual([]);
  }
);
it('keeps an empty v10 after settlement rather than letting older clients reinterpret it', () => {
  const meta = originalCommandMetadata(
    originalCommandMetadata(undefined, 'booking_lifecycle', [e]),
    'booking_lifecycle',
    []
  );
  expect((meta.familyBookingCreationArchive as { format: string }).format).toBe('family.original-command-archive.v10');
  expect(originalCommandPending(meta)).toBe(false);
  expect(frozen.originalCommandDomains(meta)).toBeNull();
});
