import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseExpenseSnapshot, createExpenseSnapshotReader } from '../src/lib/costs/expenseSnapshot';
const path =
  process.env.FAMILY_EXPENSE_SNAPSHOT_FIXTURE ?? resolve(import.meta.dirname, 'expenseSnapshotFixture.json');
const fixture = JSON.parse(readFileSync(path, 'utf8'));
describe('actual closed schema256 financial snapshot', () => {
  it('requires complete synthetic SQL provenance', () => {
    expect(fixture.format).toBe('family.expense-snapshot256-sql.v1');
    expect(fixture.passed).toBe(true);
    expect(fixture.checks).toBeGreaterThanOrEqual(30);
  });
  it('parses exact amounts, complete counts, normalized items and microsecond timestamps from SQL', () => {
    const s = parseExpenseSnapshot(fixture.snapshot);
    expect(s.counts).toEqual({ expenses: 2, shares: 3, payers: 1, items: 1, item_participants: 2 });
    expect(s.entries.map((e) => e.state.total_minor).sort()).toEqual(['-3', '9007199254740993']);
    expect(s.entries.every((e) => e.created_at.endsWith('Z'))).toBe(true);
    expect(s.admission).toEqual({ commands: false, native_controls: false });
  });
  it('passes one SQL cohort through the owner-fenced reader without float conversion or extra calls', async () => {
    const s = parseExpenseSnapshot(fixture.snapshot);
    let calls = 0;
    const read = createExpenseSnapshotReader(
      async () => {
        calls++;
        return fixture.snapshot;
      },
      {
        source: () => 'https://fixture.invalid',
        scope: () => s.scope,
        surface: 'native',
        assertCurrent: () => {},
      }
    );
    const result = await read(s.scope.trip_id);
    expect(calls).toBe(1);
    expect(result).toEqual(s);
    expect(result.entries.some((e) => e.state.total_minor === '9007199254740993')).toBe(true);
  });
});
