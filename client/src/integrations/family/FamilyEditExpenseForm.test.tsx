import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { buildTrip } from '../../../tests/helpers/factories';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { FamilyCostsView } from '../../components/Budget/FamilyCostsView';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { checkedExpenseEditBaseline, expenseEditDesired } from './existingExpenseForm';
import { FamilyEditExpenseEntry } from './FamilyEditExpenseEntry';
import { FamilyEditExpenseForm } from './FamilyEditExpenseForm';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
import { prepareFamilyCosts } from './settlementPublication';
const config = vi.hoisted(() => ({ catalog: vi.fn(), native: false }));
vi.mock('./expenseFormCurrencies', () => ({ listExpenseFormCurrencies: config.catalog }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
vi.mock('../../native/platform', () => ({ isNativeApp: () => config.native }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  controller: FamilyPlannerController,
  live: boolean,
  active: ReturnType<typeof seed>;
const submit = vi.fn(),
  open = vi.fn(),
  close = vi.fn(),
  saved = vi.fn(),
  closed = vi.fn(),
  observe = vi.fn(),
  list = vi.fn();
const catalog = [
  { code: 'USD', minorUnit: 2 },
  { code: 'EUR', minorUnit: 2 },
  { code: 'KWD', minorUnit: 3 },
  { code: 'JPY', minorUnit: 0 },
];
function seed(key: 'after_quick' | 'wide_minor' | 'three_decimal' = 'after_quick') {
  const snapshot = parseSettlementSnapshot(wire.cohorts[key].snapshot),
    views = fixture.repo.knownViews()!,
    id = views.ids.register('trip', snapshot.scope.trip_id),
    expense = key === 'after_quick' ? snapshot.expenses.entries[1] : snapshot.expenses.entries[0];
  const people = [
      ...new Set(
        snapshot.expenses.entries.flatMap((e) => [...e.state.shares, ...e.state.payers].map((p) => p.person_id))
      ),
    ].map((id, i) => ({ id, name: 'Traveler ' + (i + 1) })),
    members = people.map((p) => ({ id: views.ids.register('person', p.id), username: p.name }));
  const baseline = checkedExpenseEditBaseline({ snapshot: snapshot.expenses, expense_id: expense.state.id });
  useTripStore.setState({
    trip: buildTrip({ id, currency: snapshot.currency!.currency_code }),
    familyCosts: prepareFamilyCosts(snapshot, views, members),
    files: [],
  });
  useTripStore.setState({
    trip: {
      ...useTripStore.getState().trip!,
      family_uuid: snapshot.scope.trip_id,
      family_calendar: { trip_revision: snapshot.trip_revision },
    } as never,
  });
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: { trip: snapshot.scope.trip_id, layer: 'published', ids: views.ids },
  } as unknown as FamilyPlannerController;
  return { snapshot, id, baseline, people };
}
function props(extra: Record<string, unknown> = {}) {
  return {
    tripId: active.id,
    baseline: active.baseline,
    people: active.people,
    currencies: catalog,
    target: { code: 'USD', minorUnit: 2 },
    receipts: [],
    allowed: ['direct', 'propose'] as ('direct' | 'propose')[],
    onClose: closed,
    onSaved: saved,
    ...extra,
  };
}
const wrap = (ui: React.ReactNode) => (
  <FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>
);
beforeEach(async () => {
  activateFamilyFrontend();
  saved.mockReset();
  resetAllStores();
  const s = wire.cohorts.after_quick.snapshot.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: 'http://127.0.0.1:58071',
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27509,
  });
  await fixture.repo.session();
  await fixture.repo.views();
  vi.clearAllMocks();
  live = true;
  config.native = false;
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  active = seed();
  submit.mockResolvedValue({ status: 'committed' });
  config.catalog.mockResolvedValue(catalog);
  list.mockResolvedValue({ payload: { proposals: [] } });
  observe.mockImplementation(async () => ({
    payload: {
      money: {
        scope: active.snapshot.scope,
        expense_id: active.baseline.expense_id,
        state: active.baseline.entry.state,
        authority: { direct: true, propose: true },
      },
      fx_state: active.baseline.entry.fx,
      receipts: active.baseline.receipts,
      fx_targets: { trip_target: { currency_code: 'USD', minor_unit: 2 } },
    },
    admission: { commands: true },
  }));
  open.mockImplementation(async () => ({
    close,
    current: () => live,
    fx: { editForm: () => ({ submit }), observe, reviews: { list }, deletionReviews: { list } },
  }));
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('preserves the recorded rate and target by default even when the present target differs', async () => {
  render(wrap(<FamilyEditExpenseForm {...props({ target: { code: 'JPY', minorUnit: 0 } })} />));
  expect(screen.getByText('Keep the recorded conversion and its original target.')).toBeTruthy();
  expect(screen.getByLabelText('Conversion preview')).toHaveTextContent('15.43 USD');
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Only a note changed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('committed'));
  expect(submit.mock.calls[0][0].selection).toEqual({ format: 'family.expense-fx-selection.v1', mode: 'preserve' });
  expect(submit.mock.calls[0][0].desired).toEqual({
    ...expenseEditDesired(active.baseline),
    note: 'Only a note changed',
  });
});
it.each(['wide_minor', 'three_decimal'] as const)('keeps %s input digits intact through save', async (key) => {
  active = seed(key);
  render(wrap(<FamilyEditExpenseForm {...props()} />));
  const amount = expenseEditDesired(active.baseline).total;
  expect(screen.getByLabelText('Total amount')).toHaveValue(amount);
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].desired.total).toBe(amount);
});
it('requires an explicit replacement choice and rate before repricing', async () => {
  render(wrap(<FamilyEditExpenseForm {...props()} />));
  fireEvent.click(screen.getByLabelText('Record a new conversion'));
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Exchange rate'), { target: { value: '2' } });
  expect(screen.getByLabelText('Conversion preview')).toHaveTextContent('24.68 USD');
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].selection).toMatchObject({
    mode: 'replace',
    rate: '2',
    target: { currency_code: 'USD' },
  });
});
it('shows only the observed proposal permission', async () => {
  submit.mockResolvedValue({ status: 'proposed' });
  render(wrap(<FamilyEditExpenseForm {...props({ allowed: ['propose'] })} />));
  expect(screen.queryByRole('option', { name: 'Save directly' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Propose changes' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('proposed'));
  expect(submit.mock.calls[0][0].publication).toBe('propose');
});
it('keeps an unknown save held without another dispatch', async () => {
  submit.mockResolvedValue({ status: 'unknown' });
  render(wrap(<FamilyEditExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('The save is held. Check its original result through Trip recovery.');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(submit).toHaveBeenCalledOnce();
  expect(saved).not.toHaveBeenCalled();
});
it('retains checked receipt links without offering an unsupported upload button', async () => {
  const receipt = crypto.randomUUID();
  render(wrap(<FamilyEditExpenseForm {...props({ receipts: [{ id: receipt, name: 'Train receipt.pdf' }] })} />));
  expect(screen.queryByLabelText('Add receipt files')).toBeNull();
  fireEvent.click(screen.getByLabelText('Train receipt.pdf'));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].file_ids).toEqual([receipt]);
});
it('retires the form on private session end', async () => {
  render(wrap(<FamilyEditExpenseForm {...props()} />));
  notifyPrivateSessionEnd();
  await screen.findByText('This expense form ended. Reopen it in the current Trip.');
  expect(screen.queryByLabelText('Total amount')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});
it('opens from the actual Costs edit action and submits through its owned exact workspace', async () => {
  render(wrap(<FamilyCostsView tripId={active.id} />));
  fireEvent.click(screen.getByRole('button', { name: 'Edit ' + active.baseline.entry.state.name }));
  await screen.findByRole('dialog', { name: 'Edit expense' });
  await screen.findByLabelText('Total amount');
  expect(observe).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit expense' })).toBeNull());
});
it('rejects a stale opening observation before exposing editable fields', async () => {
  observe.mockImplementation(async () => ({
    payload: {
      money: {
        scope: active.snapshot.scope,
        expense_id: active.baseline.expense_id,
        state: { ...active.baseline.entry.state, note: 'Other edit' },
      },
      fx_state: active.baseline.entry.fx,
      receipts: [],
    },
    admission: { commands: true },
  }));
  render(
    wrap(
      <FamilyEditExpenseEntry
        tripId={active.id}
        expenseId={active.baseline.expense_id}
        onClose={closed}
        onSaved={saved}
      />
    )
  );
  await screen.findByText(/This expense changed/);
  expect(screen.queryByLabelText('Total amount')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});
it.each([
  ['42501', 'You do not have permission to change or propose changes to this expense.'],
  ['PGRST000', 'This expense form could not open.'],
])('maps an opening refusal %s without exposing diagnostics or editable fields', async (code, message) => {
  observe.mockRejectedValue({ code, message: 'Opaque backend diagnostic' });
  render(
    wrap(
      <FamilyEditExpenseEntry
        tripId={active.id}
        expenseId={active.baseline.expense_id}
        onClose={closed}
        onSaved={saved}
      />
    )
  );
  await screen.findByText(message);
  expect(screen.queryByLabelText('Total amount')).toBeNull();
  expect(screen.queryByText('Opaque backend diagnostic')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});
it('hides all editing controls when qualification closes', () => {
  vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION', '');
  render(wrap(<FamilyCostsView tripId={active.id} />));
  expect(screen.getByText('Read only')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add expense' })).toBeNull();
  expect(open).not.toHaveBeenCalled();
});
it('opens the existing proposal review from Costs without a numeric ledger call', async () => {
  render(wrap(<FamilyCostsView tripId={active.id} />));
  fireEvent.click(screen.getByRole('button', { name: 'Expense proposals' }));
  const dialog = await screen.findByRole('dialog', { name: 'Expense proposals' });
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(within(dialog).getByRole('heading', { name: 'Expense proposals' })).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
});

it('keeps a saved proposal distinct from a recorded expense when refreshing fails', async () => {
  submit.mockResolvedValue({ status: 'proposed' });
  saved.mockImplementationOnce(() => {
    throw Error('Opaque refresh failure');
  });
  render(wrap(<FamilyEditExpenseForm {...props({ allowed: ['direct', 'propose'] })} />));
  fireEvent.change(screen.getByLabelText('Save as'), { target: { value: 'propose' } });
  fireEvent.click(screen.getByRole('button', { name: 'Propose changes' }));
  await screen.findByText('The expense proposal was saved. Reopen the Trip to refresh its status.');
  expect(screen.queryByText('The expense was saved. Reopen the Trip to refresh this view.')).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
});
