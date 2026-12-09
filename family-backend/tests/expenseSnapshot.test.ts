import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createExpenseSnapshotReader,
  parseExpenseSnapshot,
  type ExpenseSnapshot,
} from '../src/lib/costs/expenseSnapshot';

const id = (n: number) => 'fc257000-0000-4000-8000-' + n.toString(16).padStart(12, '0');
const reference = JSON.parse(readFileSync(resolve(import.meta.dirname, 'expenseSqlFixture.json'), 'utf8'));
function sample(): ExpenseSnapshot {
  const context = structuredClone(reference.records.ticket_context);
  return {
    format: 'family.expense-snapshot.v1',
    scope: context.scope,
    trip_revision: context.observation.trip_revision,
    collection_revision: '9007199254740993',
    trip_currency_code: 'USD',
    counts: { expenses: 1, shares: 2, payers: 0, items: 1, item_participants: 2 },
    entries: [{ created_at: '2026-12-05T12:00:00.123456Z', state: context.state }],
    complete: true,
    admission: { commands: false, native_controls: false },
  };
}
function setup() {
  const data = sample(),
    state = {
      scope: structuredClone(data.scope),
      source: 'https://fixture.invalid',
      active: true,
      surface: 'native' as 'web' | 'native',
    };
  const port = vi.fn(async () => structuredClone(data));
  const read = createExpenseSnapshotReader(port, {
    source: () => state.source,
    scope: () => state.scope,
    assertCurrent: () => {
      if (!state.active) throw Error('Disposed');
    },
    get surface() {
      return state.surface;
    },
  });
  return { data, state, port, read };
}
describe('complete exact expense snapshot', () => {
  it('retains exact revision, normalized signed items and effective allocations', () => {
    const result = parseExpenseSnapshot(sample());
    expect(result.collection_revision).toBe('9007199254740993');
    expect(result.entries[0].state.total_minor).toBe('-3');
    expect(result.entries[0].state.items[0].amount_minor).toBe('-3');
    expect(result.entries[0].created_at).toBe('2026-12-05T12:00:00.123456Z');
    expect(Object.isFrozen(result.entries[0].state.shares)).toBe(true);
  });
  it('distinguishes a complete empty snapshot from unavailable data', () => {
    const r = sample();
    r.entries = [];
    r.counts = { expenses: 0, shares: 0, payers: 0, items: 0, item_participants: 0 };
    r.collection_revision = '0';
    r.trip_currency_code = null;
    expect(parseExpenseSnapshot(r).entries).toEqual([]);
    expect(() => parseExpenseSnapshot(null)).toThrow();
    expect(() => parseExpenseSnapshot({})).toThrow();
  });
  it.each(['expenses', 'shares', 'payers', 'items', 'item_participants'] as const)(
    'refuses a truncated %s count',
    (name) => {
      const r = sample();
      r.counts[name]++;
      expect(() => parseExpenseSnapshot(r)).toThrow();
    }
  );
  it.each([
    'incomplete',
    'extra',
    'missing',
    'duplicate',
    'wrongTrip',
    'floatMoney',
    'numericVersion',
    'overflowVersion',
    'grant',
    'badDate',
    'badRevision',
    'rowCap',
    'totalCap',
  ])('refuses %s (%#)', (kind) => {
    const r = sample() as unknown as Record<string, any>;
    if (kind === 'incomplete') r.complete = false;
    if (kind === 'extra') r.partial = false;
    if (kind === 'missing') delete r.counts;
    if (kind === 'duplicate') {
      r.entries.push(structuredClone(r.entries[0]));
      r.counts.expenses++;
    }
    if (kind === 'wrongTrip') r.entries[0].state.trip_id = id(99);
    if (kind === 'floatMoney') r.entries[0].state.total_minor = -3;
    if (kind === 'numericVersion') r.collection_revision = 1;
    if (kind === 'overflowVersion') r.collection_revision = '9223372036854775808';
    if (kind === 'grant') r.admission.commands = true;
    if (kind === 'badDate') r.entries[0].created_at = '2026-02-31T12:00:00.123456Z';
    if (kind === 'badRevision') r.trip_revision = 9007199254740992;
    if (kind === 'rowCap') r.counts.expenses = 10001;
    if (kind === 'totalCap') r.counts.shares = 20000;
    expect(() => parseExpenseSnapshot(r)).toThrow();
  });
  it('requires a stable canonical ordering and finite exact bounds', () => {
    const r = sample(),
      extra = structuredClone(r.entries[0]);
    extra.state.id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    r.entries.push(extra);
    r.counts = { expenses: 2, shares: 4, payers: 0, items: 2, item_participants: 4 };
    expect(parseExpenseSnapshot(r).entries).toHaveLength(2);
    r.entries.reverse();
    expect(() => parseExpenseSnapshot(r)).toThrow();
    const big = sample();
    big.entries[0].state.note = 'x'.repeat(8388609);
    expect(() => parseExpenseSnapshot(big)).toThrow();
  });
});
describe('expense snapshot reader ownership', () => {
  it('returns one complete readonly response without acquiring write admission', async () => {
    const { data, read, port } = setup();
    await expect(read(data.scope.trip_id)).resolves.toEqual(data);
    expect(port).toHaveBeenCalledExactlyOnceWith(data.scope.trip_id);
  });
  it.each(['source', 'user_id', 'family_id', 'person_id', 'session_id', 'trip_id', 'surface', 'disposed'])(
    'rejects %s changes on successful and failed transport results',
    async (key) => {
      for (const failure of [false, true]) {
        const { data, read, port, state } = setup();
        port.mockImplementation(async () => {
          if (key === 'source') state.source = 'https://other.invalid';
          else if (key === 'surface') state.surface = 'web';
          else if (key === 'disposed') state.active = false;
          else state.scope[key as keyof typeof state.scope] = id(99) as never;
          if (failure) throw Error('Old Family detail');
          return data;
        });
        await expect(read(data.scope.trip_id)).rejects.toThrow();
        expect(port).toHaveBeenCalledTimes(1);
      }
    }
  );
  it('refuses another server-side scope and malformed or empty fallback results', async () => {
    const { data, read, port } = setup();
    const wrong = sample();
    wrong.scope.session_id = id(99);
    port.mockResolvedValue(wrong);
    await expect(read(data.scope.trip_id)).rejects.toThrow('another owner');
    port.mockRejectedValue(Error('Unavailable'));
    await expect(read(data.scope.trip_id)).rejects.toThrow('Unavailable');
    port.mockResolvedValue(null);
    await expect(read(data.scope.trip_id)).rejects.toThrow();
  });
});
