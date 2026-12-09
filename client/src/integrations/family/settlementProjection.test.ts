import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { expect, it } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { costsFor } from '../../components/Planner/bookings/bookingsModel';
import { planCosts } from '../../components/Planner/planCosts';
import { legacyBudgetItem } from '../../utils/exactBudget';
import { formatMoneySum } from '../../utils/formatters';
import { expenseFxReceipts } from './expenseFxPublication';
import { FamilyIdentityRegistry } from './identity';
import { receiptFinancials } from './receiptCurrentPublication';
import { projectSettlementExpenses } from './settlementProjection';
import {
  assertExactExpenseCurrentPublication,
  assertSettlementCurrentPublication,
  prepareFamilyCosts,
} from './settlementPublication';
import { FamilyViews } from './views';
it.each(Object.keys(wire.cohorts))(
  'publishes every complete %s expense without a numeric compatibility round trip',
  (key) => {
    const snapshot = parseSettlementSnapshot(wire.cohorts[key as keyof typeof wire.cohorts].snapshot),
      views = new FamilyViews(new FamilyIdentityRegistry(snapshot.scope.family_id));
    const rows = projectSettlementExpenses(snapshot.expenses, views, []);
    expect(rows).toHaveLength(snapshot.expenses.entries.length);
    for (const [index, row] of rows.entries()) {
      const e = snapshot.expenses.entries[index],
        s = e.state;
      expect(row.total_price).toBe(minorToDecimal(s.total_minor, s.currency_minor_unit));
      expect(row.exchange_rate).toBe(s.exchange_rate);
      expect(row.family_exact).toEqual(e);
      expect(row.family_fx).toEqual(e.fx);
      expect(row.payers.map((p) => p.amount)).toEqual(
        s.payers.map((p) => minorToDecimal(p.amount_minor, s.currency_minor_unit))
      );
      expect(row.members.map((p) => p.amount)).toEqual(
        s.shares.map((p) => (p.amount_minor === null ? null : minorToDecimal(p.amount_minor, s.currency_minor_unit)))
      );
      expect(() => legacyBudgetItem(row)).toThrow(/read only/);
    }
    const trip = {
      id: views.ids.register('trip', snapshot.scope.trip_id),
      currency: snapshot.expenses.trip_currency_code ?? 'USD',
      family_calendar: { trip_revision: snapshot.trip_revision },
    };
    expect(
      assertSettlementCurrentPublication(
        snapshot,
        {
          trip,
          budgetItems: rows,
          files: [],
          members: [],
          familyCosts: prepareFamilyCosts(snapshot, views, []),
          familyExpenseSnapshot: snapshot.expenses,
        },
        views
      )
    ).toEqual(snapshot);
  }
);
it.each(['wide_minor', 'three_decimal'] as const)(
  'preserves %s in booking sums, plan totals and PDF formatting',
  (key) => {
    const snapshot = parseSettlementSnapshot(wire.cohorts[key].snapshot),
      views = new FamilyViews(new FamilyIdentityRegistry(snapshot.scope.family_id));
    const rows = projectSettlementExpenses(snapshot.expenses, views, []).map((row) => ({ ...row, reservation_id: 91 }));
    const expected = rows[0].total_price,
      cur = rows[0].currency!;
    expect(costsFor(91, rows, cur)).toEqual([{ currency: cur, amount: expected }]);
    const costs = planCosts({
      days: [],
      assignments: {},
      reservations: [],
      budgetItems: rows,
      costsEnabled: true,
      tripCurrency: cur,
    });
    expect(costs.total).toEqual([{ currency: cur, amount: expected }]);
    const label = formatMoneySum(costs.total, cur, 'en', { [cur]: 0.000001 });
    expect(label?.replace(/[^0-9.]/g, '')).toContain(expected);
  }
);
it('refuses changed exact amounts, allocation facts, FX and missing rows before publication', () => {
  const snapshot = parseSettlementSnapshot(wire.cohorts.after_quick.snapshot),
    views = new FamilyViews(new FamilyIdentityRegistry(snapshot.scope.family_id));
  const original = projectSettlementExpenses(snapshot.expenses, views, []);
  for (const corrupt of ['amount', 'allocation', 'fx', 'missing']) {
    const rows = structuredClone(original);
    if (corrupt === 'amount') rows[0].total_price = '0.00';
    if (corrupt === 'allocation') rows[0].payers = [];
    if (corrupt === 'fx') rows[0].family_exact.state.note = 'Different source';
    if (corrupt === 'missing') rows.pop();
    expect(() =>
      assertSettlementCurrentPublication(
        snapshot,
        {
          trip: {
            id: views.ids.register('trip', snapshot.scope.trip_id),
            currency: snapshot.currency!.currency_code,
            family_calendar: { trip_revision: snapshot.trip_revision },
          },
          budgetItems: rows,
          files: [],
          members: [],
          familyCosts: prepareFamilyCosts(snapshot, views, []),
          familyExpenseSnapshot: snapshot.expenses,
        },
        views
      )
    ).toThrow();
  }
});

it.each(['older-revision', 'changed-same-revision', 'older-fx', 'changed-same-fx'])(
  'rejects %s expense inside a later collection',
  (kind) => {
    const before: any = structuredClone(wire.cohorts.after_quick.snapshot);
    before.expenses.entries[0].state.expense_revision = before.expenses.entries[0].fx.revision = '2';
    const later: any = structuredClone(before);
    later.trip_revision = later.expenses.trip_revision = 2000;
    later.expenses.collection_revision = '2000';
    if (kind === 'older-revision')
      later.expenses.entries[0].state.expense_revision = later.expenses.entries[0].fx.revision = '1';
    else if (kind === 'changed-same-revision') later.expenses.entries[0].state.note = 'Wrong at same revision';
    else if (kind === 'older-fx') later.expenses.entries[0].fx.revision = '1';
    else later.expenses.entries[0].fx.recorded_at = '2026-02-04T00:00:00.000000Z';
    const views = new FamilyViews(new FamilyIdentityRegistry(before.scope.family_id));
    expect(() =>
      assertSettlementCurrentPublication(
        before,
        {
          trip: {
            id: views.ids.register('trip', before.scope.trip_id),
            currency: before.currency.currency_code,
            family_calendar: { trip_revision: later.trip_revision },
          },
          budgetItems: projectSettlementExpenses(later.expenses, views, []),
          files: [],
          members: [],
          familyCosts: prepareFamilyCosts(later, views, []),
          familyExpenseSnapshot: later.expenses,
        },
        views
      )
    ).toThrow();
  }
);

it.each(['older-payment', 'changed-same-payment'])('rejects %s inside a later payment collection', (kind) => {
  const before: any = structuredClone(wire.cohorts.after_quick.snapshot);
  before.payment_collection_revision = '20';
  before.payments[0].revision = '2';
  const later: any = structuredClone(before);
  later.payment_collection_revision = '21';
  if (kind === 'older-payment') later.payments[0].revision = '1';
  else later.payments[0].note = 'Changed at same revision';
  const views = new FamilyViews(new FamilyIdentityRegistry(before.scope.family_id));
  expect(() =>
    assertSettlementCurrentPublication(
      before,
      {
        trip: {
          id: views.ids.register('trip', before.scope.trip_id),
          currency: before.currency.currency_code,
          family_calendar: { trip_revision: later.trip_revision },
        },
        budgetItems: projectSettlementExpenses(later.expenses, views, []),
        files: [],
        members: [],
        familyCosts: prepareFamilyCosts(later, views, []),
        familyExpenseSnapshot: later.expenses,
      },
      views
    )
  ).toThrow();
});

it.each(['v1', 'v2', 'v3'] as const)(
  'expense %s completion validates the exact complete cohort without a numeric projection',
  (version) => {
    const current = parseSettlementSnapshot(wire.cohorts.wide_minor.snapshot),
      views = new FamilyViews(new FamilyIdentityRegistry(current.scope.family_id));
    const bundle = {
      trip: {
        id: views.ids.register('trip', current.scope.trip_id),
        currency: current.currency!.currency_code,
        family_calendar: { trip_revision: current.trip_revision },
      },
      budgetItems: projectSettlementExpenses(current.expenses, views, []),
      files: [],
      members: [],
      familyCosts: prepareFamilyCosts(current, views, []),
      familyExpenseSnapshot: current.expenses,
    };
    const observation =
      version === 'v3'
        ? current.expenses
        : version === 'v2'
          ? expenseFxReceipts(current.expenses)
          : receiptFinancials(expenseFxReceipts(current.expenses));
    expect(assertExactExpenseCurrentPublication(observation, bundle, views)).toEqual(current);
    const bad: any = structuredClone(bundle);
    bad.budgetItems[0].total_price = '0.00';
    expect(() => assertExactExpenseCurrentPublication(observation, bad, views)).toThrow();
  }
);
