import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { expect, it } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { projectExpenseFxExpenses } from './expenseFxPublication';
import { FamilyIdentityRegistry } from './identity';
import { projectSettlementExpenses } from './settlementProjection';
import { assertSettlementCurrentPublication, prepareFamilyCosts } from './settlementPublication';
import { FamilyViews } from './views';
function fixture() {
  const current = parseSettlementSnapshot(wire.cohorts.after_quick.snapshot),
    views = new FamilyViews(new FamilyIdentityRegistry(current.scope.family_id));
  const members = [{ id: views.ids.register('person', current.scope.person_id), username: 'Current traveler' }];
  const bundle = {
    familyCosts: prepareFamilyCosts(current, views, members),
    familyExpenseSnapshot: current.expenses,
    budgetItems: projectSettlementExpenses(current.expenses, views, []),
    files: [],
    members,
    trip: {
      id: views.ids.register('trip', current.scope.trip_id),
      currency: current.currency!.currency_code,
      family_calendar: { trip_revision: current.trip_revision },
    },
  };
  return { current, views, bundle };
}
it('publishes the complete actual expense/payment graph and includes unnamed historical People', () => {
  const { current, views, bundle } = fixture();
  expect(assertSettlementCurrentPublication(current, bundle, views)).toEqual(current);
  expect(bundle.familyCosts.people.some((p) => !p.listed)).toBe(true);
  expect(bundle.familyCosts.people.map((p) => p.person_id)).toEqual(
    [
      ...new Set([
        ...current.expenses.entries.flatMap((e) => [...e.state.payers, ...e.state.shares].map((p) => p.person_id)),
        ...current.payments.flatMap((p) => [p.from_person_id, p.to_person_id]),
      ]),
    ].sort()
  );
});
it.each([
  'missing',
  'payment-count',
  'payment-value',
  'old-payment-clock',
  'old-Trip',
  'wrong-scope',
  'missing-expenses',
  'changed-expense',
  'wrong-projection',
  'wrong-roster',
  'wrong-header',
] as const)('refuses %s publication without replacing the source', (kind) => {
  const { current, views, bundle } = fixture(),
    before = structuredClone(current),
    b: any = structuredClone(bundle);
  if (kind === 'missing') b.familyCosts = null;
  if (kind === 'payment-count') {
    b.familyCosts.snapshot.payments = [];
    b.familyCosts.snapshot.payment_count = 0;
  }
  if (kind === 'payment-value') b.familyCosts.snapshot.payments[0].note = 'Wrong state at the same revision';
  if (kind === 'old-payment-clock') b.familyCosts.snapshot.payment_collection_revision = '0';
  if (kind === 'old-Trip')
    b.familyCosts.snapshot.trip_revision =
      b.familyCosts.snapshot.expenses.trip_revision =
      b.trip.family_calendar.trip_revision =
        0;
  if (kind === 'wrong-scope') b.familyCosts.snapshot.scope.session_id = crypto.randomUUID();
  if (kind === 'missing-expenses') b.familyExpenseSnapshot = null;
  if (kind === 'changed-expense') b.familyExpenseSnapshot.entries[0].state.note = 'Changed without clock';
  if (kind === 'wrong-projection') b.budgetItems[0].total_price += 1;
  if (kind === 'wrong-roster') b.familyCosts.people[0].name = 'Different traveler';
  if (kind === 'wrong-header') b.trip.family_calendar.trip_revision++;
  expect(() => assertSettlementCurrentPublication(current, b, views)).toThrow();
  expect(current).toEqual(before);
});
it('accepts a later complete cohort after a legitimate payment correction or deletion', () => {
  const { current, views, bundle } = fixture();
  const later: any = structuredClone(current);
  later.payment_collection_revision = String(BigInt(later.payment_collection_revision) + 1n);
  later.trip_revision = later.expenses.trip_revision = current.trip_revision + 1;
  later.payments[0].revision = String(BigInt(later.payments[0].revision) + 1n);
  later.payments[0].note = 'Later correction';
  const b = {
    ...bundle,
    familyExpenseSnapshot: later.expenses,
    familyCosts: prepareFamilyCosts(later, views, bundle.members),
    trip: { ...bundle.trip, family_calendar: { trip_revision: later.trip_revision } },
  };
  expect(assertSettlementCurrentPublication(current, b, views)).toEqual(later);
  later.payments = [];
  later.payment_count = 0;
  b.familyCosts = prepareFamilyCosts(later, views, bundle.members);
  expect(assertSettlementCurrentPublication(current, b, views)).toEqual(later);
});
it('keeps the older numeric projection closed for amounts it cannot display faithfully', () => {
  const { views } = fixture();
  const wide = parseSettlementSnapshot(wire.cohorts.wide_minor.snapshot),
    three = parseSettlementSnapshot(wire.cohorts.three_decimal.snapshot);
  expect(prepareFamilyCosts(wide, views, []).snapshot).toEqual(wide);
  expect(prepareFamilyCosts(three, views, []).snapshot).toEqual(three);
  expect(() => projectExpenseFxExpenses(wide.expenses, views, [])).toThrow();
});

it('carries the complete observed roster, including current travelers with no financial rows', () => {
  const { current, views, bundle } = fixture(),
    person = crypto.randomUUID();
  const member = { id: views.ids.register('person', person), username: 'No expenses yet' };
  const publication = prepareFamilyCosts(current, views, [...bundle.members, member]);
  expect(publication.roster).toContainEqual({ person_id: person, name: 'No expenses yet' });
  expect(publication.people.some((p) => p.person_id === person)).toBe(false);
  expect(() => prepareFamilyCosts(current, views, [{ id: 99, username: 'Unregistered' }])).toThrow();
  expect(() => prepareFamilyCosts(current, views, [member, member])).toThrow();
});
