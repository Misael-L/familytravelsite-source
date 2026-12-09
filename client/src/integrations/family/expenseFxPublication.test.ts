import { parseExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { expect, it } from 'vitest';
import reference from '../../../../family-backend/tests/expenseFxPublicationSqlFixture.json';
import { assertExpenseFxCurrentPublication, expenseFxReceipts, projectExpenseFxExpenses } from './expenseFxPublication';
import { FamilyIdentityRegistry } from './identity';
import { FamilyViews } from './views';
const wire = reference.records.direct_save_snapshot;
function fixture() {
  const current = parseExpenseFxSnapshot(wire),
    views = new FamilyViews(new FamilyIdentityRegistry(current.scope.family_id)),
    trip = views.ids.register('trip', current.scope.trip_id);
  const files = current.receipts.map((r) => {
    const id = views.ids.register('file', r.file_id);
    return {
      id,
      trip_id: trip,
      filename: 'receipt.pdf',
      original_name: 'Receipt',
      url: `/api/family/files/${id}/open`,
      mime_type: 'application/pdf',
      file_size: 12,
    };
  });
  const bundle = {
    trip: {
      id: trip,
      currency: current.trip_currency_code ?? 'USD',
      family_calendar: { trip_revision: current.trip_revision },
    },
    budgetItems: projectExpenseFxExpenses(current, views, files),
    files,
    familyExpenseSnapshot: structuredClone(current),
  };
  return { current, views, bundle };
}
it('projects the actual SQL v3 money, receipt and historical FX graph without changing its direction', () => {
  const { current, views, bundle } = fixture();
  expect(current.receipts.length).toBeGreaterThan(0);
  expect(bundle.budgetItems.map((e) => e.family_fx)).toEqual(current.entries.map((e) => e.fx));
  expect(bundle.budgetItems.flatMap((e) => e.receipts ?? [])).toHaveLength(current.receipts.length);
  expect(assertExpenseFxCurrentPublication(current, bundle, views)).toEqual(current);
  expect(current.format).toBe('family.expense-snapshot.v3');
  expect(expenseFxReceipts(current).format).toBe('family.expense-snapshot.v2');
});
it.each([
  'missing-fact',
  'wrong-fact',
  'old-fx',
  'wrong-money',
  'missing-receipt',
  'missing-file',
  'wrong-file-trip',
  'wrong-file-url',
  'trip-revision',
  'old-collection',
  'wrong-scope',
  'old-format',
] as const)('rejects %s before complete publication', (kind) => {
  const { current, views, bundle } = fixture(),
    b = bundle as any,
    now = b.familyExpenseSnapshot;
  if (kind === 'missing-fact') delete b.budgetItems[0].family_fx;
  if (kind === 'wrong-fact') b.budgetItems[0].family_fx = { ...b.budgetItems[0].family_fx, rate: '2.00000000' };
  if (kind === 'old-fx') {
    now.entries[0].fx.recorded_at = '2020-01-01T00:00:00.000000Z';
    b.budgetItems = projectExpenseFxExpenses(now, views, b.files);
  }
  if (kind === 'wrong-money') b.budgetItems[0].total_price += 1;
  if (kind === 'missing-receipt') b.budgetItems.find((e: any) => e.receipts?.length).receipts = [];
  if (kind === 'missing-file') b.files = [];
  if (kind === 'wrong-file-trip') b.files[0].trip_id = 999;
  if (kind === 'wrong-file-url') b.files[0].url = 'https://other.invalid/private';
  if (kind === 'trip-revision') b.trip.family_calendar.trip_revision++;
  if (kind === 'old-collection') now.collection_revision = '0';
  if (kind === 'wrong-scope') now.scope.session_id = crypto.randomUUID();
  if (kind === 'old-format') now.format = 'family.expense-snapshot.v2';
  expect(() => assertExpenseFxCurrentPublication(current, b, views)).toThrow();
});
it('a current Trip currency does not relabel historical FX targets', () => {
  const { current, views, bundle } = fixture(),
    next = { ...structuredClone(current), trip_currency_code: 'GBP' };
  const b = {
    ...bundle,
    trip: { ...bundle.trip, currency: 'GBP' },
    familyExpenseSnapshot: next,
    budgetItems: projectExpenseFxExpenses(next, views, bundle.files),
  };
  expect(assertExpenseFxCurrentPublication(next, b, views).entries.map((e) => e.fx.target)).toEqual(
    current.entries.map((e) => e.fx.target)
  );
});
