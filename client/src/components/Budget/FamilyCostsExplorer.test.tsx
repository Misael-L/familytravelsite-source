import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { costsReadFixture, type CostsReadSample } from '../../../tests/helpers/exactCostsRead';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { notifyFamilyActorChange } from '../../integrations/family/actorEvents';
import {
  FamilyPlannerControllerContext,
  type FamilyPlannerController,
} from '../../integrations/family/plannerControllerContext';
import { activateFamilyFrontend } from '../../integrations/family/runtime';
import { installFilePreviewPort } from '../../repo/filePreview';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { FamilyCostsView } from './FamilyCostsView';
import { buildExactCostsCsv } from './exactCostsReadModel';
const test = vi.hoisted(() => ({ download: vi.fn(), preview: vi.fn(), native: false }));
vi.mock('../../utils/fileDownload', () => ({ downloadBlob: test.download }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => test.native }));
vi.mock('./useCostsLedger', () => ({
  useCostsLedger: () => {
    throw Error('Legacy numeric Costs read forbidden');
  },
}));
vi.mock('./ReceiptPreviewModal', () => ({
  ReceiptPreviewModal: (props: {
    receipts: { original_name: string }[];
    initialIndex: number;
    onClose: () => void;
  }) => {
    test.preview(props);
    return (
      <div role="dialog" aria-label="Receipt preview">
        <p>{props.receipts[props.initialIndex].original_name}</p>
        <button type="button" onClick={props.onClose}>
          Close receipt
        </button>
      </div>
    );
  },
}));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  active: ReturnType<typeof costsReadFixture>,
  controller: FamilyPlannerController,
  release: (() => void) | undefined;
async function select(sample: CostsReadSample = 'after_quick', receipts = true) {
  active = costsReadFixture(sample, { receipts }, await fixture.repo.views());
  useTripStore.setState({
    familyCosts: active.publication,
    budgetItems: active.model.rows,
    files: active.files as never,
    trip: {
      id: active.id,
      currency: active.snapshot.currency?.currency_code ?? 'USD',
      family_uuid: active.snapshot.scope.trip_id,
      family_calendar: { trip_revision: active.snapshot.trip_revision },
    } as never,
  });
  controller = {
    owner: { repository: fixture.repo },
    publication: {
      trip: active.snapshot.scope.trip_id,
      layer: 'published',
      ids: active.views.ids,
      session: await fixture.repo.session(),
      current: () => true,
    },
  } as unknown as FamilyPlannerController;
}
const mount = () =>
  render(
    <FamilyPlannerControllerContext.Provider value={controller}>
      <FamilyCostsView tripId={active.id} />
    </FamilyPlannerControllerContext.Provider>
  );
beforeEach(async () => {
  resetAllStores();
  for (const k of Object.keys(localStorage)) if (k.startsWith('family:costs-view:v1:')) localStorage.removeItem(k);
  test.native = false;
  vi.clearAllMocks();
  const s = costsReadFixture().snapshot.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: 'http://127.0.0.1:58071',
    user_id: s.user_id,
    family_id: s.family_id,
    person_id: s.person_id,
    native_user: 27510,
  });
  await fixture.repo.session();
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  await select();
});
afterEach(async () => {
  cleanup();
  release?.();
  release = undefined;
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('filters actual Costs rows while all-trip summary and balances remain unchanged', () => {
  mount();
  const before = screen.getByRole('region', { name: 'Balances' }).textContent;
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search expenses' }), { target: { value: '2.01' } });
  expect(within(screen.getByRole('region', { name: 'Expenses' })).getByText('Synthetic batch basis 2.01')).toBeTruthy();
  expect(
    within(screen.getByRole('region', { name: 'Expenses' })).queryByText('Synthetic batch basis 12.34')
  ).toBeNull();
  expect(screen.getByText('1 of 4 expenses · 0 payments')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Balances' }).textContent).toBe(before);
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(screen.getByText('4 of 4 expenses · 1 payment')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add expense' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
});
it('applies ownership, category and undated filters to expenses and payments', () => {
  mount();
  fireEvent.change(screen.getByLabelText('Whose expenses'), { target: { value: 'owed' } });
  expect(screen.getByText('3 of 4 expenses · 0 payments')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Whose expenses'), { target: { value: 'mine' } });
  expect(screen.getByText('3 of 4 expenses · 1 payment')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'food' } });
  expect(screen.getByText(/expenses · 0 payments/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: 'undated' } });
  expect(screen.getByLabelText('Day')).toHaveValue('undated');
});
it.each(['wide_minor', 'three_decimal'] as const)(
  'switches to a category table with exact %s amounts and a usable detail dialog',
  async (sample) => {
    await select(sample, false);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('region', { name: 'Expense table' });
    expect(
      within(table).getByText(active.model.rows[0].total_price + ' ' + active.model.rows[0].currency, {
        selector: 'td > bdi',
      })
    ).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Details for ' + active.model.rows[0].name }));
    const dialog = screen.getByRole('dialog', { name: 'Expense details' });
    expect(
      within(dialog).getByText(active.model.rows[0].total_price + ' ' + active.model.rows[0].currency, {
        selector: 'dd > bdi',
      })
    ).toBeTruthy();
    expect(within(dialog).getByRole('region', { name: 'Expense shares' })).toBeTruthy();
    expect(within(dialog).getByRole('region', { name: 'Expense payers' })).toBeTruthy();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
    expect(screen.queryByRole('dialog', { name: 'Expense details' })).toBeNull();
  }
);
it('exports all exact expenses even while a filter hides them', async () => {
  mount();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no matches' } });
  expect(screen.getByText('No expenses match these filters.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Export all expenses (CSV)' }));
  expect(test.download).toHaveBeenCalledOnce();
  const [blob, name] = test.download.mock.calls[0];
  expect(name).toBe('trip-expenses.csv');
  expect(new Uint8Array(await blob.arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([239, 187, 191]));
  expect(await blob.text()).toBe(buildExactCostsCsv(active.model).slice(1));
});
it('shows checked receipt metadata and passes the original route to the existing preview', () => {
  release = installFilePreviewPort({ acquire: vi.fn(), dispose: vi.fn() });
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Details for ' + active.model.rows[0].name }));
  fireEvent.click(screen.getByRole('button', { name: 'Dinner receipt.pdf' }));
  expect(screen.getByRole('dialog', { name: 'Receipt preview' })).toBeTruthy();
  expect(test.preview.mock.calls[0][0].receipts[0]).toMatchObject({
    url: active.files[0].url,
    original_name: 'Dinner receipt.pdf',
  });
});
it('refuses receipt launch without the current private provider', () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Details for ' + active.model.rows[0].name }));
  fireEvent.click(screen.getByRole('button', { name: 'Dinner receipt.pdf' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Reload Files before opening receipts.');
  expect(test.preview).not.toHaveBeenCalled();
});
it.each(['private', 'actor', 'layer', 'head', 'trip'] as const)(
  'a %s change prevents original-view CSV delivery',
  (kind) => {
    mount();
    const button = screen.getByRole('button', { name: 'Export all expenses (CSV)' });
    if (kind === 'private') notifyPrivateSessionEnd();
    if (kind === 'actor') {
      fixture.repo.clear();
      notifyFamilyActorChange();
    }
    if (kind === 'layer') fixture.repo.setLayer(active.snapshot.scope.trip_id, 'draft' as never);
    if (kind === 'head') useTripStore.setState({ familyCosts: { ...active.publication } });
    if (kind === 'trip') useTripStore.setState({ trip: { ...useTripStore.getState().trip!, id: active.id + 1 } });
    fireEvent.click(button);
    expect(test.download).not.toHaveBeenCalled();
  }
);
it('does not keep removed expense details or receipt metadata after a fresh head', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Details for ' + active.model.rows[0].name }));
  const next = costsReadFixture('after_quick', { receipts: false }, active.views);
  useTripStore.setState({ familyCosts: next.publication, files: [] });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Dinner receipt.pdf' })).toBeNull());
});
it.each(['native', 'flag', 'source'] as const)(
  'keeps the new read controls closed for %s without enabling any writer',
  (mode) => {
    if (mode === 'native') test.native = true;
    if (mode === 'flag') vi.stubEnv('VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION', '');
    if (mode === 'source') vi.stubEnv('VITE_SUPABASE_URL', 'https://other.invalid');
    mount();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  }
);

it('keeps CSV disabled for an empty undated Trip without inventing expenses', async () => {
  await select('no_target_currency', false);
  mount();
  expect(screen.getByRole('button', { name: 'Export all expenses (CSV)' })).toBeDisabled();
  expect(screen.getByText('No expenses saved.')).toBeTruthy();
});

it.each(['publication', 'user', 'person', 'family'] as const)(
  'a mismatched %s publication refuses the original CSV action',
  (kind) => {
    mount();
    const button = screen.getByRole('button', { name: 'Export all expenses (CSV)' }),
      p = controller.publication;
    if (!p) throw Error('Missing synthetic publication');
    if (kind === 'publication') p.current = () => false;
    else
      p.session = {
        ...p.session,
        [kind === 'user' ? 'userId' : kind === 'person' ? 'personId' : 'familyId']:
          'f04e6000-0000-4000-8000-000000000088',
      };
    fireEvent.click(button);
    expect(test.download).not.toHaveBeenCalled();
  }
);

it('remembers Table across remounts without persisting filters or private financial data', () => {
  localStorage.setItem('trek:costs-view', 'table');
  const first = mount();
  expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'private search text' } });
  const set = vi.spyOn(Storage.prototype, 'setItem');
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(set).toHaveBeenCalledExactlyOnceWith('family:costs-view:v1:' + captureReadSession().db.name, 'table');
  first.unmount();
  mount();
  expect(screen.getByRole('region', { name: 'Expense table' })).toBeTruthy();
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.getByText('4 of 4 expenses · 1 payment')).toBeTruthy();
  expect(localStorage.getItem('trek:costs-view')).toBe('table');
});
it('keeps the view usable when persistence fails', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('full');
  });
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(screen.getByRole('region', { name: 'Expense table' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(screen.queryByRole('region', { name: 'Expense table' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('refuses a same-tick preference write after private session end', () => {
  mount();
  const table = screen.getByRole('button', { name: 'Table' });
  const set = vi.spyOn(Storage.prototype, 'setItem');
  act(() => {
    notifyPrivateSessionEnd();
    table.click();
  });
  expect(set).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Expense table' })).toBeNull();
});
it.each([
  ['es', 'Buscar gastos', 'Tabla', 'Tabla de gastos', 'Detalles de ', 'Detalles del gasto', 'Participantes', 'Cerrar'],
  ['ar', 'البحث عن المصروفات', 'جدول', 'جدول المصروفات', 'تفاصيل ', 'تفاصيل المصروف', 'المشاركون', 'إغلاق'],
])(
  'uses the actual %s catalogue for controls and details, with exact money preserved',
  async (language, search, table, region, details, title, people, close) => {
    await select('wide_minor', false);
    useSettingsStore.getState().setLanguageTransient(language);
    mount();
    await screen.findByRole('searchbox', { name: search });
    fireEvent.click(screen.getByRole('button', { name: table }));
    const grid = screen.getByRole('region', { name: region });
    const row = active.model.rows[0];
    fireEvent.click(within(grid).getByRole('button', { name: details + row.name }));
    const dialog = screen.getByRole('dialog', { name: title });
    expect(within(dialog).getByText(people)).toBeTruthy();
    const exact = within(dialog).getByText(row.total_price + ' ' + row.currency, { selector: 'dd > bdi' });
    expect(exact).toHaveAttribute('dir', 'ltr');
    expect(dialog.textContent).not.toMatch(/costs\.exact\.|No shares|Recorded conversion|Expense details/);
    expect(document.documentElement.dir).toBe(language === 'ar' ? 'rtl' : 'ltr');
    fireEvent.click(within(dialog).getAllByRole('button', { name: close })[0]);
    expect(screen.queryByRole('dialog', { name: title })).toBeNull();
  }
);
it('relabels an already mounted filter without changing its canonical day or CSV amounts', async () => {
  const raw = structuredClone(active.snapshot);
  raw.expenses.entries[0].state.expense_date = '2026-01-01';
  active = costsReadFixture('after_quick', { raw, receipts: true }, active.views);
  useTripStore.setState({
    familyCosts: active.publication,
    budgetItems: active.model.rows,
    files: active.files as never,
  });
  mount();
  const day = active.model.rows.find((row) => row.expense_date)?.expense_date;
  expect(day).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: day } });
  const csv = buildExactCostsCsv(active.model);
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  const select = await screen.findByLabelText('Día');
  expect(select).toHaveValue(day);
  expect(within(select).getByRole('option', { selected: true }).textContent).not.toBe(day);
  expect(buildExactCostsCsv(active.model)).toBe(csv);
});

it('collapses a category while preserving its subtotals, filtered footer and full Trip balances', () => {
  mount();
  const balances = screen.getByRole('region', { name: 'Balances' }).textContent;
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const table = screen.getByRole('region', { name: 'Expense table' });
  const footer = table.querySelector('tfoot') as HTMLElement;
  expect(footer).toHaveTextContent('12.64 EUR');
  expect(footer).toHaveTextContent('102.00 USD');
  const toggle = within(table).getByRole('button', { name: 'Show or hide Food & drink' });
  const store = vi.spyOn(Storage.prototype, 'setItem');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(within(table).queryByRole('button', { name: /^Details for / })).toBeNull();
  expect(footer).toHaveTextContent('12.64 EUR');
  expect(footer).toHaveTextContent('102.00 USD');
  expect(screen.getByRole('region', { name: 'Balances' }).textContent).toBe(balances);
  expect(store).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(within(table).getAllByRole('button', { name: /^Details for / })).toHaveLength(4);
});
it('filters a collapsed table without changing the all-expense CSV or all-Trip balances', async () => {
  mount();
  const balances = screen.getByRole('region', { name: 'Balances' }).textContent;
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  fireEvent.click(screen.getByRole('button', { name: 'Show or hide Food & drink' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '2.01' } });
  const footer = screen.getByRole('region', { name: 'Expense table' }).querySelector('tfoot') as HTMLElement;
  expect(footer).toHaveTextContent('2.01 USD');
  expect(footer).not.toHaveTextContent('EUR');
  expect(footer).toHaveTextContent('1 expense');
  expect(screen.getByRole('region', { name: 'Balances' }).textContent).toBe(balances);
  fireEvent.click(screen.getByRole('button', { name: 'Export all expenses (CSV)' }));
  expect(test.download).toHaveBeenCalledOnce();
  expect(await test.download.mock.calls[0][0].text()).toBe(buildExactCostsCsv(active.model).slice(1));
});
it('shows the category ledger in date order and leaves the underlying financial publication unchanged', () => {
  const raw = structuredClone(active.snapshot);
  raw.expenses.entries[0].state.expense_date = '2026-01-03';
  raw.expenses.entries[1].state.expense_date = '2026-01-01';
  raw.expenses.entries[2].state.expense_date = '2026-01-01';
  active = costsReadFixture('after_quick', { raw, receipts: true }, active.views);
  useTripStore.setState({
    familyCosts: active.publication,
    budgetItems: active.model.rows,
    files: active.files as never,
  });
  const before = JSON.stringify(useTripStore.getState().familyCosts);
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const table = screen.getByRole('region', { name: 'Expense table' });
  expect(
    within(table)
      .getAllByRole('button', { name: /^Details for / })
      .map((button) => button.getAttribute('aria-label'))
  ).toEqual([
    'Details for Synthetic batch basis 12.34',
    'Details for Synthetic batch basis 0.30',
    'Details for Synthetic batch basis 2.01',
    'Details for Synthetic batch basis 99.99',
  ]);
  expect(JSON.stringify(useTripStore.getState().familyCosts)).toBe(before);
});

const qualifyPlanning = () => {
  activateFamilyFrontend();
  for (const n of [
    'VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION',
    'VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION',
  ])
    vi.stubEnv(n, 'local-original-v1');
};
it('keeps planning controls absent from the normal unqualified route', () => {
  mount();
  expect(screen.queryByRole('button', { name: /^Planning counts/ })).toBeNull();
});
it.each(['list', 'table'])('attaches one inline planning editor in the qualified %s route', async (mode) => {
  qualifyPlanning();
  mount();
  if (mode === 'table') fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const button = screen.getAllByRole('button', { name: /^Planning counts/ })[0];
  fireEvent.click(button);
  expect(
    await within(screen.getByRole('region', { name: 'Planning counts' })).findByRole('button', {
      name: 'Load current counts',
    })
  ).toBeInTheDocument();
  expect(screen.getAllByRole('region', { name: 'Planning counts' })).toHaveLength(1);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(button);
  expect(screen.queryByRole('region', { name: 'Planning counts' })).toBeNull();
});
it('retiring a Costs cohort removes its inline editor before another interaction', async () => {
  qualifyPlanning();
  mount();
  fireEvent.click(screen.getAllByRole('button', { name: /^Planning counts/ })[0]);
  await within(screen.getByRole('region', { name: 'Planning counts' })).findByRole('button', {
    name: 'Load current counts',
  });
  act(() => useTripStore.setState({ familyCosts: null }));
  expect(screen.queryByRole('region', { name: 'Planning counts' })).toBeNull();
});

it('an open planning editor blocks separate financial mutation entries until closed', async () => {
  qualifyPlanning();
  vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION', 'local-exact-v1');
  Object.assign(controller.owner, { expenseWorkspace: {} });
  mount();
  const add = screen.getByRole('button', { name: 'Add expense' });
  expect(add).toBeEnabled();
  const count = screen.getAllByRole('button', { name: /^Planning counts/ })[0];
  fireEvent.click(count);
  await screen.findByRole('region', { name: 'Planning counts' });
  expect(add).toBeDisabled();
  fireEvent.click(count);
  await waitFor(() => expect(add).toBeEnabled());
});

const qualifyGovernance = () => {
  qualifyPlanning();
  vi.stubEnv('VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION', 'local-original-v1');
};
it('Direct planning qualification alone does not admit proposal/review controls', () => {
  qualifyPlanning();
  mount();
  expect(screen.queryByRole('button', { name: /^Planning proposals/ })).toBeNull();
});
it.each(['list', 'table'])('attaches one current-cohort proposal panel in %s', async (mode) => {
  qualifyGovernance();
  mount();
  if (mode === 'table') fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const button = screen.getAllByRole('button', { name: /^Planning proposals/ })[0];
  fireEvent.click(button);
  await within(screen.getByRole('region', { name: 'Planning proposals' })).findByRole('button', {
    name: 'Load proposal form',
  });
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getAllByRole('region', { name: 'Planning proposals' })).toHaveLength(1);
  fireEvent.click(screen.getAllByRole('button', { name: /^Planning counts/ })[0]);
  expect(screen.queryByRole('region', { name: 'Planning proposals' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Planning counts' })).toBeInTheDocument();
});
it('a proposal panel blocks other financial mutation entries until closed', async () => {
  qualifyGovernance();
  vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION', 'local-exact-v1');
  Object.assign(controller.owner, { expenseWorkspace: {} });
  mount();
  const add = screen.getByRole('button', { name: 'Add expense' }),
    button = screen.getAllByRole('button', { name: /^Planning proposals/ })[0];
  expect(add).toBeEnabled();
  fireEvent.click(button);
  await screen.findByRole('region', { name: 'Planning proposals' });
  expect(add).toBeDisabled();
  fireEvent.click(button);
  await waitFor(() => expect(add).toBeEnabled());
});
it('retiring a Costs cohort removes its proposal panel', async () => {
  qualifyGovernance();
  mount();
  fireEvent.click(screen.getAllByRole('button', { name: /^Planning proposals/ })[0]);
  await screen.findByRole('region', { name: 'Planning proposals' });
  act(() => useTripStore.setState({ familyCosts: null }));
  expect(screen.queryByRole('region', { name: 'Planning proposals' })).toBeNull();
});

const enableExpenseReview = () => {
  qualifyGovernance();
  vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION', 'local-exact-v1');
  const open = vi.fn().mockRejectedValue(Error('Synthetic review read unavailable'));
  Object.assign(controller.owner, { expenseWorkspace: { open } });
  return open;
};
it.each(['Planning counts', 'Planning proposals'])(
  'blocks the expense-proposal entry while %s is open',
  async (name) => {
    const open = enableExpenseReview();
    mount();
    const review = screen.getByRole('button', { name: 'Expense proposals' });
    expect(review).toBeEnabled();
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp('^' + name) })[0]);
    await screen.findByRole('region', { name });
    expect(review).toBeDisabled();
    fireEvent.click(review);
    expect(open).not.toHaveBeenCalled();
  }
);
it('opening expense proposals blocks other financial and inline planning entries until closed', async () => {
  const open = enableExpenseReview();
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Expense proposals' }));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled();
  expect(screen.getAllByRole('button', { name: /^Planning counts/ })[0]).toBeDisabled();
  expect(screen.getAllByRole('button', { name: /^Planning proposals/ })[0]).toBeDisabled();
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Close expense proposals' })).toBeEnabled());
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close expense proposals' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add expense' })).toBeEnabled());
});
it('an open expense form blocks the separate expense-proposal entry', async () => {
  enableExpenseReview();
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));
  expect(screen.getByRole('button', { name: 'Expense proposals' })).toBeDisabled();
});
