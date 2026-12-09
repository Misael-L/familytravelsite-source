import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { afterEach, expect, it, vi } from 'vitest';
import wire from '../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { buildTrip } from '../../tests/helpers/factories';
import { cleanup, fireEvent, render, screen } from '../../tests/helpers/render';
import { resetAllStores } from '../../tests/helpers/store';
import { ExpenseModal } from '../components/Budget/CostsPanel';
import { BookingCostsSection } from '../components/Planner/BookingCostsSection';
import { FamilyIdentityRegistry } from '../integrations/family/identity';
import { projectSettlementExpenses } from '../integrations/family/settlementProjection';
import { prepareFamilyCosts } from '../integrations/family/settlementPublication';
import { FamilyViews } from '../integrations/family/views';
import MCostSheet from '../mobile/screens/trip/sheets/MCostSheet';
import MLinkedCosts from '../mobile/screens/trip/sheets/MLinkedCosts';
import { handleRemoteEvent } from '../store/slices/remoteEventHandler';
import { useTripStore } from '../store/tripStore';
import { legacyBudgetItems, sumDecimalAmounts } from './exactBudget';
import { formatMoney, formatMoneySum } from './formatters';
afterEach(() => {
  cleanup();
  resetAllStores();
  vi.restoreAllMocks();
});
it.each([
  [['90071992547409.93', '0.01'], '90071992547409.94'],
  [['-90071992547409.93', '90071992547409.93'], '0.00'],
  [['1.001', '-0.002'], '0.999'],
  [['0.000', '1'], '1.000'],
  [['999999999999999999999999.99', '0.01'], '1000000000000000000000000.00'],
] as const)('adds exact decimal strings %s', (input, expected) => expect(sumDecimalAmounts(input)).toBe(expected));
it.each(['NaN', '1e10', 'Infinity', '1.2.3', '0x10'])('refuses malformed decimal %s', (v) =>
  expect(() => sumDecimalAmounts([v])).toThrow()
);
it('formats fractional, large and negative amounts without decimal loss', () => {
  expect(formatMoney('90071992547409.93', 'USD', 'en')).toBe('$90,071,992,547,409.93');
  expect(formatMoney('-0.001', 'BHD', 'en')).toContain('0.001');
  expect(formatMoney('-0.001', 'BHD', 'en')).toMatch(/-/);
  expect(formatMoney('1.001', 'BHD', 'en', { decimals: 0 })).toContain('1.001');
  expect(
    formatMoneySum(
      [
        { amount: '1.001', currency: 'BHD' },
        { amount: '-0.002', currency: 'BHD' },
      ],
      'BHD',
      'en'
    )
  ).toContain('0.999');
});
it('never substitutes live FX for unknown exact historical currency and includes refunds', () => {
  const entries = [
    { amount: '10.001', currency: 'BHD' },
    { amount: '-2.001', currency: 'BHD' },
    { amount: '1.00', currency: 'USD' },
  ];
  expect(formatMoneySum(entries, 'USD', 'en', { BHD: 100 })).toBe(formatMoneySum(entries, 'USD', 'en', { BHD: 1 }));
  expect(formatMoneySum([{ amount: '-1.001', currency: 'BHD' }], 'USD', 'en')).toContain('1.001');
  expect(() =>
    formatMoneySum(
      [
        { amount: 1, currency: 'USD' },
        { amount: '1.00', currency: 'USD' },
      ],
      'USD',
      'en'
    )
  ).toThrow(/Mixed/);
});
function fixture() {
  const s = parseSettlementSnapshot(wire.cohorts.wide_minor.snapshot),
    views = new FamilyViews(new FamilyIdentityRegistry(s.scope.family_id)),
    trip = views.ids.register('trip', s.scope.trip_id);
  const rows = projectSettlementExpenses(s.expenses, views, []).map((row) => ({ ...row, reservation_id: 91 }));
  useTripStore.setState({
    trip: buildTrip({ id: trip, currency: rows[0].currency! }),
    budgetItems: rows,
    familyCosts: prepareFamilyCosts(s, views, []),
  });
  return rows;
}
it.each(['desktop', 'phone'])('shows precise linked costs and no legacy actions on %s', (surface) => {
  const rows = fixture(),
    onEdit = vi.fn();
  render(
    surface === 'desktop' ? (
      <BookingCostsSection reservationId={91} onCreate={vi.fn()} onEdit={onEdit} onRemove={vi.fn()} />
    ) : (
      <MLinkedCosts
        reservationId={91}
        hintKey="reservations.createExpenseHint"
        createDisabled={false}
        onCreate={vi.fn()}
        onEdit={onEdit}
      />
    )
  );
  expect(screen.getByText(formatMoney(rows[0].total_price, rows[0].currency!, 'en'))).toBeTruthy();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(onEdit).not.toHaveBeenCalled();
});
it.each(['create', 'update', 'delete', 'members', 'paid', 'order', 'categories', 'rates'])(
  'refuses legacy %s before network, optimism or queueing',
  async (op) => {
    const rows = fixture(),
      state = useTripStore.getState();
    const action = () =>
      ({
        create: () => state.addBudgetItem(rows[0].trip_id, { name: 'wrong' }),
        update: () => state.updateBudgetItem(rows[0].trip_id, rows[0].id, { total_price: 0 }),
        delete: () => state.deleteBudgetItem(rows[0].trip_id, rows[0].id),
        members: () => state.setBudgetItemMembers(rows[0].trip_id, rows[0].id, []),
        paid: () => state.toggleBudgetMemberPaid(rows[0].trip_id, rows[0].id, 1, true),
        order: () => state.reorderBudgetItems(rows[0].trip_id, []),
        categories: () => state.reorderBudgetCategories(rows[0].trip_id, []),
        rates: () => state.freezeMissingRates(rows[0].trip_id),
      })[op as 'create']();
    await expect(action()).rejects.toThrow(/read only/);
    expect(useTripStore.getState().budgetItems).toBe(rows);
  }
);
it('routes a legacy numeric event to complete refresh without overwriting exact rows', () => {
  const rows = fixture(),
    load = vi.fn().mockResolvedValue(undefined);
  useTripStore.setState({ loadBudgetItems: load });
  handleRemoteEvent(useTripStore.setState, useTripStore.getState, {
    type: 'budget:deleted',
    itemId: rows[0].id,
  } as never);
  expect(useTripStore.getState().budgetItems).toBe(rows);
  expect(load).toHaveBeenCalledOnce();
});

it('keeps numeric array identity stable so legacy hooks do not repeatedly refetch', () => {
  const rows = [{ id: 1, trip_id: 1, name: 'Numeric', category: 'other', total_price: 1 }];
  expect(legacyBudgetItems(rows)).toBe(rows);
});

it.each(['desktop', 'phone'])(
  'exact editor intent stays read only and closes through the standard %s dialog',
  (surface) => {
    const rows = fixture(),
      close = vi.fn(),
      saved = vi.fn(),
      props = {
        tripId: rows[0].trip_id,
        base: 'USD',
        people: [],
        me: 1,
        editing: rows[0],
        onClose: close,
        onSaved: saved,
      };
    render(surface === 'desktop' ? <ExpenseModal {...props} /> : <MCostSheet {...props} />);
    expect(screen.getByRole('dialog', { name: 'Expense' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByText('Close', { selector: 'button' }));
    expect(close).toHaveBeenCalledOnce();
    expect(saved).not.toHaveBeenCalled();
  }
);
