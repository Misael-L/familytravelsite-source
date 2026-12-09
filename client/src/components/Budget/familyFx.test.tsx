import { parseExpenseFxFact } from '@family/backend/lib/costs/expenseFxFact';
import { expect, it } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxPublicationSqlFixture.json';
import { render, screen } from '../../../tests/helpers/render';
import type { LegacyBudgetItem as BudgetItem } from '../../types';
import { baseTotal, booked, lineOf } from './costsModel';
import { familyFxDescription, familyFxTripAmount } from './familyFx';
import { FamilyFxBasis } from './FamilyFxBasis';
const fact = parseExpenseFxFact(wire.records.direct_save_ack.state_after.fx);
const expense = (): BudgetItem =>
  ({
    id: 3,
    trip_id: 1,
    name: 'Dinner',
    currency: 'EUR',
    total_price: 10.01,
    exchange_rate: 1.25,
    family_fx: structuredClone(fact),
  }) as BudgetItem;
const context = (displayCurrency = 'USD', tripCurrency = 'USD') => ({
  me: 1,
  displayCurrency,
  tripCurrency,
  convert: (amount: number, from: string | null | undefined) =>
    amount * (from === displayCurrency ? 1 : from === 'USD' ? 0.5 : from === 'GBP' ? 2 : 1),
});
it('multiplies target per source and rounds once in the historical target minor unit', () => {
  const e = expense(),
    ctx = context();
  expect(baseTotal(e, ctx)).toBe(12.51);
  expect(booked(-10.01, e, ctx)).toBe(-12.51);
  expect(lineOf(e.total_price, e, ctx, 12.51)?.into).toEqual({ amount: 12.51, currency: 'USD' });
});
it('keeps an equal numeric rate meaningful when the currencies differ', () => {
  const e = expense();
  e.family_fx = { ...fact, rate: '1.00000000' } as never;
  e.exchange_rate = 1;
  expect(baseTotal(e, context())).toBe(10.01);
});
it('shows the entered amount in its own currency without a round trip', () => {
  expect(baseTotal(expense(), context('EUR'))).toBe(10.01);
  expect(lineOf(10.01, expense(), context('EUR'), 10.01)).toBeNull();
});
it('uses the recorded target even after the Trip changes currency', () => {
  const e = expense(),
    ctx = context('GBP', 'EUR');
  expect(baseTotal(e, ctx)).toBe(6.255);
  expect(lineOf(10.01, e, ctx, 6.255)?.into.currency).toBe('USD');
});
it('does not infer a target from an unknown legacy rate', () => {
  const e = expense();
  e.family_fx = {
    ...fact,
    target: null,
    rate: '999',
    direction: null,
    recorded_by_person_id: null,
    provenance: { kind: 'legacy_unknown' },
  };
  expect(baseTotal(e, context())).toBe(10.01);
  expect(familyFxDescription(e)).toMatch('current estimate');
});
it('preserves the historical leg in the CSV Trip amount while display equals source', () => {
  const ctx = context('EUR', 'GBP');
  expect(familyFxTripAmount(10.01, expense(), ctx)).toBe((12.51 * 0.5) / 2);
});
it('leaves the existing TREK conversion behavior intact for untagged rows', () => {
  const e = expense();
  delete e.family_fx;
  expect(baseTotal(e, context())).toBeCloseTo(10.01 / 1.25);
  expect(familyFxDescription(e)).toBeNull();
});
it('explains target currency and provenance in a rendered Costs row', () => {
  render(<FamilyFxBasis expense={expense()} />);
  expect(screen.getByLabelText('Exchange rate basis')).toHaveTextContent('1 EUR = 1.25000000 USD');
  expect(screen.getByLabelText('Exchange rate basis')).toHaveTextContent('Manual rate');
});
it.each(['wrong-source', 'invalid-rate', 'overflow'] as const)('refuses %s instead of mislabeling money', (kind) => {
  const e = expense();
  if (kind === 'wrong-source') e.currency = 'JPY';
  if (kind === 'invalid-rate') e.family_fx = { ...fact, rate: '0' } as never;
  if (kind === 'overflow') e.total_price = Number.MAX_SAFE_INTEGER;
  expect(() => baseTotal(e, context())).toThrow();
});
