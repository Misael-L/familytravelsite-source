import { expect, it } from 'vitest';
import { fxExpenseFormDesired as fxDesired } from '../../../tests/helpers/familyExpenseFx';
import { fxExpenseFormInput, fxExpenseFormPreview } from './fxExpenseFormInput';
const currencies = [
  { code: 'EUR', minorUnit: 2 },
  { code: 'USD', minorUnit: 2 },
  { code: 'JPY', minorUnit: 0 },
  { code: 'BHD', minorUnit: 3 },
  { code: 'CLF', minorUnit: 4 },
];
const args = () => ({
  expense_id: crypto.randomUUID(),
  desired: structuredClone(fxDesired),
  currencies: structuredClone(currencies),
  target: { code: 'USD', minorUnit: 2 },
  effectiveTime: '',
  publication: 'direct' as const,
  file_ids: [] as string[],
  files: [] as File[],
});
it('captures explicit manual direction, precision and an unknown effective time', () => {
  const input = fxExpenseFormInput(args());
  expect(input.selection).toEqual({
    format: 'family.expense-fx-selection.v1',
    mode: 'replace',
    source: { currency_code: 'EUR', minor_unit: 2 },
    target: { currency_code: 'USD', minor_unit: 2 },
    rate: '1.25',
    provenance: { kind: 'manual', effective_at: null },
  });
  expect(fxExpenseFormPreview(input)).toBe('12.51 USD');
});
it.each([
  ['0.01', '0.5', '0.01 USD'],
  ['-0.01', '0.5', '-0.01 USD'],
  ['99999999999999.99', '1', '99999999999999.99 USD'],
] as const)('previews exact %s at %s', (total, rate, expected) => {
  const a = args();
  a.desired.total = total;
  a.desired.exchange_rate = rate;
  expect(fxExpenseFormPreview(fxExpenseFormInput(a))).toBe(expected);
});
it.each([
  ['JPY', 0, '1', '1.2345', '1.23 USD'],
  ['BHD', 3, '0.001', '5', '0.01 USD'],
  ['CLF', 4, '0.0001', '100', '0.01 USD'],
] as const)('uses catalog precision for %s', (code, _unit, total, rate, expected) => {
  const a = args();
  Object.assign(a.desired, { currency_code: code, total, exchange_rate: rate });
  expect(fxExpenseFormPreview(fxExpenseFormInput(a))).toBe(expected);
});
it('records identity only for the same explicit currency and rate one', () => {
  const a = args();
  a.desired.currency_code = 'USD';
  a.desired.exchange_rate = '1';
  expect(fxExpenseFormInput(a).selection).toMatchObject({ provenance: { kind: 'identity' }, rate: '1' });
  a.desired.exchange_rate = '2';
  expect(() => fxExpenseFormInput(a)).toThrow();
});
it('records the manually supplied UTC time without assigning a provider', () => {
  const a = args();
  a.effectiveTime = '2026-12-05T10:11:12.123';
  expect(fxExpenseFormInput(a).selection).toMatchObject({
    provenance: { kind: 'manual', effective_at: '2026-12-05T10:11:12.123000Z' },
  });
});
it.each(['2026-02-30T10:00', '2026-12-05', 'now', '2026-12-05T10:00Z'])(
  'refuses ambiguous or invalid effective time %s',
  (effectiveTime) => {
    expect(() => fxExpenseFormInput({ ...args(), effectiveTime })).toThrow();
  }
);
it.each(['0', '-1', '1e3', 'NaN', 'Infinity', '1.000000001'])('refuses invalid recorded rate %s', (rate) => {
  const a = args();
  a.desired.exchange_rate = rate;
  expect(() => fxExpenseFormInput(a)).toThrow();
});
it.each(['missing-source', 'missing-target', 'duplicate', 'wrong-target-unit', 'unqualified-unit'] as const)(
  'refuses %s catalog data',
  (mode) => {
    const a = args();
    if (mode === 'missing-source') a.currencies = a.currencies.filter((c) => c.code !== 'EUR');
    if (mode === 'missing-target') a.currencies = a.currencies.filter((c) => c.code !== 'USD');
    if (mode === 'duplicate') a.currencies.push(a.currencies[0]);
    if (mode === 'wrong-target-unit') a.target.minorUnit = 3;
    if (mode === 'unqualified-unit') a.currencies[0].minorUnit = null as never;
    expect(() => fxExpenseFormInput(a)).toThrow();
  }
);
it('preserves registered receipt IDs and refuses new bytes before any handoff', () => {
  const a = args();
  a.file_ids = [crypto.randomUUID(), crypto.randomUUID()];
  expect(fxExpenseFormInput(a).file_ids).toEqual([...a.file_ids].sort());
  a.files = [new File(['x'], 'unsent.pdf')];
  expect(() => fxExpenseFormInput(a)).toThrow();
  expect(a.files[0].name).toBe('unsent.pdf');
});
