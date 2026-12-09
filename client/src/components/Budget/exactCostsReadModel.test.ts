import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { expect, it } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { costsReadFixture, type CostsReadSample } from '../../../tests/helpers/exactCostsRead';
import {
  buildExactCostsCsv,
  emptyCostsReadFilters,
  exactCostsDays,
  exactCostsReadModel,
  exactCostsTableGroups,
  exactSourceTotals,
  filterExactCosts,
  recordedCostsConversion,
} from './exactCostsReadModel';
const f = emptyCostsReadFilters;
it.each(Object.keys(wire.cohorts) as CostsReadSample[])(
  'keeps every %s row and its exact source digits in CSV',
  (sample) => {
    const { model, snapshot } = costsReadFixture(sample),
      csv = buildExactCostsCsv(model);
    expect(model.rows).toHaveLength(snapshot.expenses.entries.length);
    for (const { state: s } of snapshot.expenses.entries)
      expect(csv).toContain('"' + minorToDecimal(s.total_minor, s.currency_minor_unit) + '"');
    expect(csv.startsWith('\uFEFF"Date";')).toBe(true);
    expect(csv).not.toContain(snapshot.scope.user_id);
    expect(csv).not.toContain(snapshot.scope.session_id);
    expect(filterExactCosts(model, f()).payments).toEqual(snapshot.payments);
  }
);
it('matches paid-by-me and net-positive owed with exact integer shares', () => {
  const { model } = costsReadFixture();
  expect(filterExactCosts(model, { ...f(), owner: 'mine' }).rows.map((r) => r.total_price)).toEqual([
    '2.01',
    '12.34',
    '0.30',
  ]);
  expect(filterExactCosts(model, { ...f(), owner: 'owed' }).rows.map((r) => r.total_price)).toEqual([
    '2.01',
    '12.34',
    '0.30',
  ]);
  expect(filterExactCosts(model, { ...f(), owner: 'owed' }).payments).toEqual([]);
});
it('does not round away an owed minor unit at a very large magnitude', () => {
  const fixture = costsReadFixture('wide_minor'),
    raw = structuredClone(fixture.snapshot),
    s = raw.expenses.entries[0].state;
  raw.scope.person_id = s.payers[0].person_id;
  raw.expenses.scope.person_id = raw.scope.person_id;
  s.shares = [
    { person_id: raw.scope.person_id, amount_minor: null, effective_minor: (BigInt(s.total_minor) - 1n).toString() },
    { person_id: 'f04e6000-0000-4000-8000-000000000099', amount_minor: null, effective_minor: '1' },
  ].sort((a, b) => a.person_id.localeCompare(b.person_id));
  // An equal split cannot carry these custom shares; preserve the same canonical balanced custom allocation.
  s.split_mode = 'custom';
  for (const p of s.shares) p.amount_minor = p.effective_minor as never;
  raw.expenses.counts.shares = 2;
  const { model } = costsReadFixture('wide_minor', { raw });
  expect(filterExactCosts(model, { ...f(), owner: 'owed' }).rows).toHaveLength(1);
});
it.each(['name', 'note', 'receipt'] as const)(
  'searches %s while hiding transfers without changing full totals',
  (kind) => {
    const fixture = costsReadFixture('after_quick', { receipts: true }),
      raw = structuredClone(fixture.snapshot);
    if (kind === 'note') raw.expenses.entries[0].state.note = 'Unique note';
    const { model } = kind === 'note' ? costsReadFixture('after_quick', { raw, receipts: true }) : fixture;
    const q = kind === 'name' ? ' 2.01' : kind === 'note' ? 'unique note' : 'dinner receipt';
    const before = JSON.stringify(model.snapshot),
      result = filterExactCosts(model, { ...f(), query: q });
    expect(result.rows).toHaveLength(1);
    expect(result.payments).toHaveLength(0);
    expect(JSON.stringify(model.snapshot)).toBe(before);
  }
);
it('combines category and day filters and includes undated and payment-only days', () => {
  const fixture = costsReadFixture(),
    raw = structuredClone(fixture.snapshot);
  raw.expenses.entries[0].state.expense_date = '2026-01-02';
  raw.expenses.entries[0].state.category = 'food';
  const dated = { ...raw, payments: [{ ...raw.payments[0], settled_on: '2026-02-03' }, ...raw.payments.slice(1)] };
  const { model } = costsReadFixture('after_quick', { raw: dated });
  expect(exactCostsDays(model)).toContain('2026-02-03');
  expect(exactCostsDays(model)).toContain('undated');
  expect(filterExactCosts(model, { ...f(), category: 'food', day: '2026-01-02' }).rows).toHaveLength(1);
  expect(filterExactCosts(model, { ...f(), category: 'food' }).payments).toHaveLength(0);
  expect(filterExactCosts(model, { ...f(), day: '2026-02-03' }).payments).toHaveLength(1);
  expect(filterExactCosts(model, { ...f(), day: 'undated' }).rows).toHaveLength(3);
});
it('nets refunds without mixing currencies or assuming a common historical precision', () => {
  const a = costsReadFixture('wide_minor').model.rows[0],
    b = structuredClone(a);
  b.family_exact.state.total_minor = '-1';
  b.family_exact.state.currency_minor_unit = 3;
  expect(exactSourceTotals([a, b])).toEqual([{ currency: 'USD', amount: '90071992547409.929' }]);
  const c = costsReadFixture('three_decimal').model.rows[0];
  expect(exactSourceTotals([a, c]).map((x) => x.currency)).toEqual(['KWD', 'USD']);
});
it.each(['unknown_legacy_FX'] as const)(
  'exports %s with explicit unavailable conversion, never a made-up zero',
  (sample) => {
    const { model } = costsReadFixture(sample);
    expect(model.rows.some((r) => recordedCostsConversion(r) === null)).toBe(true);
    expect(buildExactCostsCsv(model)).toContain(';"";"";"";"Unavailable";');
  }
);
it('uses the recorded target and integer rounding without live replacement FX', () => {
  const { model } = costsReadFixture('three_decimal');
  expect(recordedCostsConversion(model.rows[0])).toMatchObject({ amount: '1.25', currency: 'USD' });
  expect(buildExactCostsCsv(model)).toContain('"1.001";"KWD";"1.25";"USD"');
});
it.each(['=SUM(1;2)', ' +cmd', '-formula', '@link', '\tformula', '\rformula', '\n=foo', 'a;"quoted"\nnext'])(
  'quotes untrusted CSV text safely: %j',
  (name) => {
    const raw = structuredClone(costsReadFixture().snapshot);
    raw.expenses.entries[0].state.name = name;
    const { model } = costsReadFixture('after_quick', { raw });
    const csv = buildExactCostsCsv(model);
    const expected = /^\s*[=+\-@]|^[\t\r\n]/.test(name) ? "'" + name : name;
    expect(csv).toContain('"' + expected.replace(/"/g, '""') + '"');
  }
);
it.each(['missing', 'wrong-trip', 'deleted', 'wrong-route', 'duplicate'] as const)(
  'refuses %s receipt metadata before showing or exporting it',
  (mode) => {
    const fixture = costsReadFixture('after_quick', { receipts: true }),
      files = structuredClone(fixture.files);
    if (mode === 'missing') files.length = 0;
    if (mode === 'wrong-trip') files[0].trip_id++;
    if (mode === 'deleted') files[0].deleted_at = '2026-01-01';
    if (mode === 'wrong-route') files[0].url = 'https://external.invalid/file';
    if (mode === 'duplicate') files.push({ ...files[0] });
    expect(() => exactCostsReadModel(fixture.publication, fixture.views, files)).toThrow();
  }
);

it('retains an older recorded target when the current Trip currency is not set', () => {
  const raw = { ...structuredClone(costsReadFixture('three_decimal').snapshot), currency: null };
  raw.expenses.trip_currency_code = null;
  const { model } = costsReadFixture('three_decimal', { raw });
  expect(model.snapshot.currency).toBeNull();
  expect(recordedCostsConversion(model.rows[0])).not.toBeNull();
  expect(buildExactCostsCsv(model)).toContain('"Recorded"');
});

it('does not treat an unfunded planned refund as a current receivable', () => {
  const raw = structuredClone(costsReadFixture('signed_refund').snapshot);
  raw.scope.person_id = raw.expenses.entries[0].state.shares[0].person_id;
  raw.expenses.scope.person_id = raw.scope.person_id;
  for (const e of raw.expenses.entries) e.state.payers = [];
  raw.expenses.counts.payers = 0;
  const { model } = costsReadFixture('signed_refund', { raw });
  expect(filterExactCosts(model, { ...f(), owner: 'owed' }).rows).toEqual([]);
});

it('orders table rows by civil date, then durable identity, with undated rows last, without changing source order', () => {
  const raw = structuredClone(costsReadFixture().snapshot);
  [
    raw.expenses.entries[0].state.expense_date,
    raw.expenses.entries[1].state.expense_date,
    raw.expenses.entries[2].state.expense_date,
  ] = ['2026-02-03', '2026-01-01', '2026-01-01'];
  const { model } = costsReadFixture('after_quick', { raw });
  const before = JSON.stringify(model.snapshot);
  expect(exactCostsTableGroups([...model.rows].reverse())[0].rows.map((row) => row.family_exact.state.id)).toEqual([
    raw.expenses.entries[1].state.id,
    raw.expenses.entries[2].state.id,
    raw.expenses.entries[0].state.id,
    raw.expenses.entries[3].state.id,
  ]);
  expect(JSON.stringify(model.snapshot)).toBe(before);
});
it('uses the fixed category order including the explicit Other category', () => {
  const raw = structuredClone(costsReadFixture().snapshot);
  raw.expenses.entries.forEach((e, i) => {
    e.state.category = ['flights', 'accommodation', 'food', 'other'][i];
  });
  const { model } = costsReadFixture('after_quick', { raw });
  expect(exactCostsTableGroups(model.rows).map((group) => group.category)).toEqual([
    'accommodation',
    'food',
    'flights',
    'other',
  ]);
});
it('keeps source-currency subtotals separate and recalculates only the filtered table rows', () => {
  const { model } = costsReadFixture();
  expect(exactCostsTableGroups(model.rows)[0].totals).toEqual([
    { currency: 'EUR', amount: '12.64' },
    { currency: 'USD', amount: '102.00' },
  ]);
  const filtered = filterExactCosts(model, { ...f(), query: '2.01' });
  expect(exactCostsTableGroups(filtered.rows)[0].totals).toEqual([{ currency: 'USD', amount: '2.01' }]);
  expect(model.rows).toHaveLength(4);
});
it('keeps a zero-net refund category visible with both original entries', () => {
  const { model } = costsReadFixture('signed_refund');
  const groups = exactCostsTableGroups(model.rows);
  expect(groups).toHaveLength(1);
  expect(groups[0].rows).toHaveLength(2);
  expect(groups[0].totals).toEqual([{ currency: 'EUR', amount: '0.00' }]);
});
