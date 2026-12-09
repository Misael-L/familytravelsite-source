import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import payments from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { costsReadFixture } from '../../../tests/helpers/exactCostsRead';
import { expenseDeleteModel } from '../../../tests/helpers/expenseDeleteModel';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { FamilyCostsView } from '../../components/Budget/FamilyCostsView';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import { FamilyDeleteExpenseEntry } from './FamilyDeleteExpenseEntry';
import { FamilyDeleteExpenseForm } from './FamilyDeleteExpenseForm';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  m: ReturnType<typeof expenseDeleteModel>,
  active: ReturnType<typeof costsReadFixture>,
  controller: FamilyPlannerController;
const saved = vi.fn(),
  closed = vi.fn(),
  open = vi.fn();
const wrap = (ui: React.ReactNode) => (
  <FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>
);
const mount = () =>
  render(
    wrap(
      <FamilyDeleteExpenseEntry tripId={active.id} expenseId={m.baseline.expense_id} onClose={closed} onSaved={saved} />
    )
  );
async function configure(options: Parameters<typeof expenseDeleteModel>[0] = {}) {
  m = expenseDeleteModel(options);
  const base = payments.cohorts.after_quick.snapshot;
  const snapshot = parseSettlementSnapshot({
    ...base,
    scope: m.baseline.snapshot.scope,
    trip_revision: m.baseline.snapshot.trip_revision,
    currency: { currency_code: 'USD', minor_unit: 2 },
    expenses: m.baseline.snapshot,
    payments: [],
    payment_count: 0,
  });
  active = costsReadFixture('after_quick', { raw: snapshot }, await fixture.repo.views());
  open.mockImplementation(async () => ({
    fx: { deletion: m.workspace.deletion, deleteForm: () => m.draft() },
    close: m.close,
    current: m.current,
  }));
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: {
      trip: snapshot.scope.trip_id,
      layer: 'published',
      ids: active.views.ids,
      session: await fixture.repo.session(),
      current: () => true,
    },
  } as unknown as FamilyPlannerController;
  useTripStore.setState({
    familyCosts: active.publication,
    budgetItems: active.model.rows,
    files: [],
    trip: {
      id: active.id,
      family_uuid: snapshot.scope.trip_id,
      currency: 'USD',
      family_calendar: { trip_revision: snapshot.trip_revision },
    } as never,
  });
}
beforeEach(async () => {
  activateFamilyFrontend();
  saved.mockReset();
  resetAllStores();
  vi.clearAllMocks();
  m = expenseDeleteModel();
  const s = m.baseline.snapshot.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: 'http://127.0.0.1:58071',
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27515,
  });
  await fixture.repo.session();
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  await configure();
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('opens without a write, shows recorded facts and requires separate review and confirmation', async () => {
  mount();
  await screen.findByRole('button', { name: 'Review removal' });
  expect(m.model().attempts).toHaveLength(0);
  expect(screen.getByText('10.01 EUR')).toBeTruthy();
  expect(screen.getByText('1 EUR = 1.25000000 USD').parentElement).toHaveTextContent(
    'Recorded conversion: 1 EUR = 1.25000000 USD'
  );
  expect(screen.getByText(/Original receipt files stay available/)).toBeTruthy();
  expect(screen.getByText(/Recorded payments stay saved/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Review removal' }));
  const confirm = await screen.findByRole('button', { name: 'Remove expense' });
  expect(m.model().attempts).toHaveLength(0);
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('committed'));
  expect(m.model().attempts).toHaveLength(1);
});
it('exposes only a proposal when direct authority is absent', async () => {
  await configure({ proposeOnly: true });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Review removal' }));
  expect(screen.queryByRole('button', { name: 'Remove expense' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Submit removal proposal' }));
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('proposed'));
});
it('lets an authorized caller choose a proposal and locks the choice after review', async () => {
  mount();
  const mode = await screen.findByLabelText('Removal mode');
  fireEvent.change(mode, { target: { value: 'propose' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review removal' }));
  await screen.findByRole('button', { name: 'Submit removal proposal' });
  expect(mode).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Submit removal proposal' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('proposed'));
});
it.each([{ status: 'unknown' as const }, { fail: true }])(
  'holds an uncertain request without another confirmation',
  async (options) => {
    await configure(options);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Review removal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove expense' }));
    await screen.findByText('Removal not confirmed. Check the original request through Trip recovery.');
    expect(screen.queryByRole('button', { name: 'Remove expense' })).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    expect(m.model().attempts).toHaveLength(1);
  }
);
it.each(['cancelled', 'rejected'] as const)('shows %s without claiming the expense was removed', async (status) => {
  await configure({ status });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Review removal' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove expense' }));
  await screen.findByText(
    status === 'cancelled' ? 'The original removal request was cancelled.' : 'The removal proposal was rejected.'
  );
  expect(saved).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Remove expense' })).toBeNull();
});
it('can close before review without any attempt', async () => {
  mount();
  await screen.findByRole('button', { name: 'Review removal' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[1]);
  expect(closed).toHaveBeenCalledOnce();
  expect(m.model().attempts).toHaveLength(0);
});
it('retires immediately on private end and cannot review afterwards', async () => {
  mount();
  const review = await screen.findByRole('button', { name: 'Review removal' });
  notifyPrivateSessionEnd();
  fireEvent.click(review);
  await screen.findByText('This expense form ended. Reopen it in the current Trip.');
  expect(m.model().attempts).toHaveLength(0);
});
it('refuses missing opening authority', async () => {
  const raw = structuredClone(m.access);
  raw.payload.money.authority.direct = false;
  raw.payload.money.authority.propose = false;
  vi.spyOn(m.workspace.deletion, 'observe').mockResolvedValue(raw);
  mount();
  await screen.findByText('You do not have permission to remove or propose removal of this expense.');
  expect(screen.queryByRole('button', { name: 'Review removal' })).toBeNull();
});
it('the actual Costs entry opens deletion independently of expense editing', async () => {
  render(wrap(<FamilyCostsView tripId={active.id} />));
  fireEvent.click(screen.getByRole('button', { name: 'Remove Exact original' }));
  await screen.findByRole('button', { name: 'Review removal' });
  expect(m.model().attempts).toHaveLength(0);
  expect(open).toHaveBeenCalledOnce();
});
it('the read explorer provides removal from both table and details', async () => {
  vi.stubEnv('VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION', 'local-exact-v1');
  render(wrap(<FamilyCostsView tripId={active.id} />));
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(screen.getByRole('button', { name: 'Remove Exact original' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Details for Exact original' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove expense' }));
  await screen.findByRole('button', { name: 'Review removal' });
});
it('keeps deletion absent under its closed flag', async () => {
  vi.stubEnv('VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION', '');
  render(wrap(<FamilyCostsView tripId={active.id} />));
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

it('describes proposal consequences only after approval', async () => {
  await configure({ proposeOnly: true });
  mount();
  await screen.findByRole('button', { name: 'Review removal' });
  expect(
    screen.getByText(
      'Approval removes the expense, its allocations and its receipt links. Original receipt files stay available in Files.'
    )
  ).toBeTruthy();
  expect(screen.getByText('Recorded payments stay saved. Balances change only after approval.')).toBeTruthy();
  expect(
    screen.queryByText('Recorded payments stay saved. Balances refresh after the removal is confirmed.')
  ).toBeNull();
  expect(m.model().attempts).toHaveLength(0);
});
it('reports a saved removal proposal separately from confirmed removal when refresh fails', async () => {
  await configure({ proposeOnly: true });
  saved.mockImplementationOnce(() => {
    throw Error('Opaque refresh diagnostic');
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Review removal' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Submit removal proposal' }));
  await screen.findByText('Removal proposal saved. Reopen the Trip to refresh its status.');
  expect(screen.queryByText('Expense removal confirmed. Reopen the Trip to refresh Costs.')).toBeNull();
  expect(m.model().attempts).toHaveLength(1);
});
it('keeps a failed review local without exposing a diagnostic or offering confirmation', async () => {
  mount();
  const review = await screen.findByRole('button', { name: 'Review removal' });
  vi.spyOn(m.workspace.deletion, 'observe').mockRejectedValueOnce(Error('Opaque review diagnostic'));
  fireEvent.click(review);
  await screen.findByText('The removal review could not open.');
  expect(screen.queryByText('Opaque review diagnostic')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remove expense' })).toBeNull();
  expect(m.model().attempts).toHaveLength(0);
});

it('relabels a held result in Spanish without reopening or resending', async () => {
  await configure({ status: 'unknown' });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Review removal' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove expense' }));
  await screen.findByText('Removal not confirmed. Check the original request through Trip recovery.');
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('Eliminación sin confirmar. Consulta la solicitud original en la recuperación del viaje.');
  expect(m.model().attempts).toHaveLength(1);
  expect(open).toHaveBeenCalledOnce();
  expect(saved).not.toHaveBeenCalled();
});
it('isolates exact wide money and recorded FX in Arabic without changing the original', async () => {
  await configure({ amount: 'wide' });
  act(() => useSettingsStore.getState().setLanguageTransient('ar'));
  mount();
  await screen.findByRole('button', { name: 'مراجعة الحذف' });
  expect(screen.getByText('90071992547409.93 EUR').closest('bdi')).toHaveAttribute('dir', 'ltr');
  expect(screen.getByText('1 EUR = 1.25000000 USD').closest('bdi')).toHaveAttribute('dir', 'ltr');
  expect(m.model().attempts).toHaveLength(0);
});
it('uses singular receipt wording for the single saved receipt', async () => {
  m = expenseDeleteModel({ receipts: 1 });
  render(
    <FamilyDeleteExpenseForm
      baseline={m.baseline}
      draft={m.draft()}
      allowed={['direct', 'propose']}
      onSaved={saved}
      onClose={closed}
    />
  );
  await screen.findByRole('button', { name: 'Review removal' });
  expect(m.baseline.snapshot.receipts).toHaveLength(1);
  expect(screen.getByText('1 receipt link will be removed.')).toBeTruthy();
});
it('shows local opening guidance without exposing transport diagnostics', async () => {
  open.mockRejectedValueOnce(Error('Opaque transport diagnostic'));
  mount();
  await screen.findByText('Expense removal could not open.');
  expect(screen.queryByText('Opaque transport diagnostic')).toBeNull();
  expect(m.model().attempts).toHaveLength(0);
});
it('distinguishes a changed expense from a failed transport before any review', async () => {
  const raw = structuredClone(m.access);
  raw.payload.money.state!.name = 'Changed remotely';
  vi.spyOn(m.workspace.deletion, 'observe').mockResolvedValueOnce(raw);
  mount();
  await screen.findByText('This expense changed. Close this form and reload Costs before removing it.');
  expect(m.model().attempts).toHaveLength(0);
});
