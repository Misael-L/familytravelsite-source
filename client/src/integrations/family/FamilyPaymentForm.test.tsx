import { calculateSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { costsReadFixture } from '../../../tests/helpers/exactCostsRead';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { modeledPaymentWorkspace } from '../../../tests/helpers/paymentControlsModel';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { FamilyCostsView } from '../../components/Budget/FamilyCostsView';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import { FamilyPaymentEntry } from './FamilyPaymentEntry';
import { FamilyPaymentForm, type PaymentFormIntent } from './FamilyPaymentForm';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
const data = vi.hoisted(() => ({ catalog: vi.fn() }));
vi.mock('./expenseFormCurrencies', () => ({ listExpenseFormCurrencies: data.catalog }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  active: ReturnType<typeof costsReadFixture>,
  session: ReturnType<typeof modeledPaymentWorkspace>,
  controller: FamilyPlannerController;
const saved = vi.fn(),
  closed = vi.fn(),
  open = vi.fn();
const catalog = [
  { code: 'USD', minorUnit: 2 },
  { code: 'EUR', minorUnit: 2 },
  { code: 'KWD', minorUnit: 3 },
];
const wrap = (ui: React.ReactNode) => (
  <FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>
);
const mount = (intent: PaymentFormIntent = { kind: 'manual' }) =>
  render(
    wrap(
      <FamilyPaymentForm
        tripId={active.id}
        intent={intent}
        session={session}
        publication={active.publication}
        currencies={catalog}
        onClose={closed}
        onSaved={saved}
      />
    )
  );
beforeEach(async () => {
  activateFamilyFrontend();
  resetAllStores();
  vi.clearAllMocks();
  const raw = costsReadFixture(),
    s = raw.snapshot.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: 'http://127.0.0.1:58071',
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27513,
  });
  await fixture.repo.session();
  active = costsReadFixture('after_quick', {}, await fixture.repo.views());
  session = modeledPaymentWorkspace(active.snapshot);
  open.mockImplementation(async () => session);
  data.catalog.mockResolvedValue(catalog);
  controller = {
    owner: { repository: fixture.repo, paymentWorkspace: { open } },
    publication: {
      trip: s.trip_id,
      layer: 'published',
      ids: active.views.ids,
      session: await fixture.repo.session(),
      current: () => true,
    },
  } as unknown as FamilyPlannerController;
  useTripStore.setState({
    familyCosts: active.publication,
    budgetItems: active.model.rows,
    trip: {
      id: active.id,
      currency: 'USD',
      family_uuid: s.trip_id,
      family_calendar: { trip_revision: active.snapshot.trip_revision },
    } as never,
  });
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('requires separate review and confirmation, preserving wide source digits', async () => {
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '90071992547409.93' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  expect(session.model().attempts).toHaveLength(0);
  for (const amount of screen.getAllByText('90071992547409.93 USD')) {
    expect(amount.tagName).toBe('BDI');
    expect(amount.getAttribute('dir')).toBe('ltr');
  }
  const confirm = screen.getByRole('button', { name: 'Record payment' });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(session.model().attempts).toHaveLength(1);
  const p = session.model().attempts[0];
  if (p.format !== 'family.payment-original.v1') throw Error('Fixture');
  expect(p.command.desired?.amount).toBe('90071992547409.93');
});
it('records a deliberate three-decimal foreign conversion without a live rate lookup', async () => {
  mount();
  fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'KWD' } });
  expect(screen.getByLabelText('Exchange rate')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '1.001' } });
  fireEvent.change(screen.getByLabelText('Exchange rate'), { target: { value: '1.25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  expect((await screen.findByText('1.25 USD')).parentElement?.textContent).toBe('Converted total: 1.25 USD');
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
});
it('preserves a saved payment conversion for a note-only replacement', async () => {
  const prior = active.snapshot.payments[0];
  mount({ kind: 'manual', payment: prior.id });
  expect(screen.getByText('Keep the recorded conversion and its original target.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Corrected note' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  const p = session.model().attempts[0];
  if (p.format !== 'family.payment-original.v1') throw Error('Fixture');
  expect(p.command.action).toBe('replace');
  expect(p.command.desired?.fx_selection.mode).toBe('preserve');
  expect(p.command.desired?.amount).toBe(prior.source.amount);
});
it.each(['quick', 'all'] as const)('previews the current %s settlement transfers before recording', async (kind) => {
  const summary = calculateSettlementSnapshot(active.snapshot);
  if (summary.status !== 'known') throw Error('Fixture');
  const pair = summary.money.flows[0];
  mount({
    kind: 'settlement',
    selection: kind === 'all' ? null : { from_person_id: pair.from_person_id, to_person_id: pair.to_person_id },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  expect(session.model().attempts).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(session.model().attempts[0].format).toBe('family.settlement-batch-original.v1');
});
it('undo requires its own observed review and confirmation', async () => {
  mount({ kind: 'undo', payment: active.snapshot.payments[0].id });
  fireEvent.click(screen.getByRole('button', { name: 'Review undo' }));
  await screen.findByRole('region', { name: 'Payment review' });
  expect(session.model().attempts).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  const p = session.model().attempts[0];
  if (p.format !== 'family.payment-original.v1') throw Error('Fixture');
  expect(p.command.action).toBe('delete');
  expect(p.command.desired).toBeNull();
});
it('an unknown result stays held without another modeled dispatch', async () => {
  session = modeledPaymentWorkspace(active.snapshot, { status: 'unknown' });
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await screen.findByText('The original payment request is held. Check it through Trip recovery.');
  expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
  expect(session.model().attempts).toHaveLength(1);
  expect(saved).not.toHaveBeenCalled();
});
it('the actual Costs Add payment action opens the owned form', async () => {
  render(wrap(<FamilyCostsView tripId={active.id} />));
  fireEvent.click(screen.getByRole('button', { name: 'Add payment' }));
  await screen.findByLabelText('Payment amount');
  expect(open).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add payment' })).toBeNull());
  expect(session.model().attempts).toHaveLength(1);
});
it('a private end retires the entry before a payment can be recorded', async () => {
  render(wrap(<FamilyPaymentEntry tripId={active.id} intent={{ kind: 'manual' }} onClose={closed} onSaved={saved} />));
  await screen.findByLabelText('Payment amount');
  notifyPrivateSessionEnd();
  await screen.findByText('This payment form ended. Reopen it in the current Trip.');
  expect(screen.queryByRole('button', { name: 'Review payment' })).toBeNull();
  expect(session.model().attempts).toHaveLength(0);
});
it.each(['zero', 'self', 'precision'] as const)('disables review for %s input', (mode) => {
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), {
    target: { value: mode === 'zero' ? '0' : mode === 'precision' ? '1.001' : '5' },
  });
  if (mode === 'self')
    fireEvent.change(screen.getByLabelText('To'), {
      target: { value: (screen.getByLabelText('From') as HTMLSelectElement).value },
    });
  expect(screen.getByRole('button', { name: 'Review payment' })).toBeDisabled();
  expect(session.model().reviews).toHaveLength(0);
});
it('closed payment qualification leaves all new financial controls absent', () => {
  vi.stubEnv('VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION', '');
  render(wrap(<FamilyCostsView tripId={active.id} />));
  expect(screen.queryByRole('button')).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

it('reports a known cancellation without claiming payment or holding a completed request', async () => {
  session = modeledPaymentWorkspace(active.snapshot, { status: 'cancelled' });
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await screen.findByText('The original request was cancelled. No new payment was recorded.');
  expect(saved).not.toHaveBeenCalled();
  expect(session.model().attempts).toHaveLength(1);
});

it.each(['manual', 'replace', 'undo', 'quick', 'all'] as const)(
  'submits an explicit %s proposal without direct dispatch',
  async (kind) => {
    session = modeledPaymentWorkspace(active.snapshot, { proposals: true });
    const summary = calculateSettlementSnapshot(active.snapshot);
    if (summary.status !== 'known') throw Error('Fixture');
    const flow = summary.money.flows[0];
    mount(
      kind === 'replace'
        ? { kind: 'manual', payment: active.snapshot.payments[0].id }
        : kind === 'undo'
          ? { kind: 'undo', payment: active.snapshot.payments[0].id }
          : kind === 'quick' || kind === 'all'
            ? {
                kind: 'settlement',
                selection:
                  kind === 'all' ? null : { from_person_id: flow.from_person_id, to_person_id: flow.to_person_id },
              }
            : { kind: 'manual' }
    );
    if (kind === 'manual')
      fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '90071992547409.93' } });
    fireEvent.change(screen.getByLabelText('Payment action'), { target: { value: 'propose' } });
    fireEvent.click(screen.getByRole('button', { name: kind === 'undo' ? 'Review undo' : 'Review payment' }));
    await screen.findByRole('region', { name: 'Payment review' });
    expect(session.model().attempts).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    const original = session.model().attempts[0];
    expect(original.format).toBe(
      kind === 'quick' || kind === 'all'
        ? 'family.settlement-governance-original.v1'
        : 'family.payment-governance-original.v1'
    );
    expect('kind' in original.command && original.command.kind).toBe('propose');
  }
);
it('defaults to proposing when direct authoring is closed', async () => {
  session = modeledPaymentWorkspace(active.snapshot, { proposals: true, direct: false });
  mount();
  expect(screen.getByLabelText('Payment action')).toHaveValue('propose');
  expect(screen.queryByRole('option', { name: 'Record directly' })).toBeNull();
  expect(
    screen.getByText('This submits a proposal. Saved payments and balances stay unchanged until approval.')
  ).toBeTruthy();
});

it.each(['quick', 'all'] as const)(
  'lets an oversized UTF-8 %s note be corrected before freezing review',
  async (kind) => {
    const summary = calculateSettlementSnapshot(active.snapshot);
    if (summary.status !== 'known') throw Error('Fixture');
    const flow = summary.money.flows[0];
    mount({
      kind: 'settlement',
      selection: kind === 'all' ? null : { from_person_id: flow.from_person_id, to_person_id: flow.to_person_id },
    });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '€'.repeat(6667) } });
    expect(screen.getByRole('button', { name: 'Review payment' })).toBeDisabled();
    expect(session.model().reviews).toHaveLength(0);
    expect(screen.getByText('Shorten the note; it exceeds the saved text limit.')).toBeTruthy();
    expect(screen.getByLabelText('Note')).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '€'.repeat(6666) + 'aa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
    await screen.findByRole('region', { name: 'Payment review' });
    expect(session.model().reviews).toHaveLength(1);
    expect(session.model().attempts).toHaveLength(0);
  }
);
it('does not call a submitted proposal a saved payment when refresh fails', async () => {
  session = modeledPaymentWorkspace(active.snapshot, { proposals: true, direct: false });
  saved.mockImplementationOnce(() => {
    throw Error('Refresh diagnostic');
  });
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  fireEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));
  await screen.findByText('Proposal saved. Reopen the Trip to refresh its status.');
  expect(screen.queryByText('Payment saved. Reopen the Trip to refresh Costs.')).toBeNull();
  expect(session.model().attempts).toHaveLength(1);
});
it('relabels a held payment without showing transport diagnostics or dispatching again', async () => {
  session = modeledPaymentWorkspace(active.snapshot, { fail: true });
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  await screen.findByText('Payment not confirmed. Check the original request through Trip recovery.');
  expect(screen.queryByText('Modeled reply unavailable.')).toBeNull();
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('Pago sin confirmar. Consulta la solicitud original en la recuperación del viaje.');
  expect(session.model().attempts).toHaveLength(1);
});

it('localizes an entry failure without displaying its diagnostic', async () => {
  open.mockRejectedValueOnce(Error('Private catalog diagnostic'));
  render(wrap(<FamilyPaymentEntry tripId={active.id} intent={{ kind: 'manual' }} onClose={closed} onSaved={saved} />));
  await screen.findByText('Payment form could not load.');
  expect(screen.queryByText('Private catalog diagnostic')).toBeNull();
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('No se pudo cargar el formulario de pago.');
  expect(open).toHaveBeenCalledOnce();
});
it('keeps malformed review failures local and leaves the original model undispatched', async () => {
  session = modeledPaymentWorkspace(active.snapshot, {
    prepare: async () => {
      throw Error('Private preparation diagnostic');
    },
  });
  mount();
  fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '5.00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByText('The payment review could not open.');
  expect(screen.queryByText('Private preparation diagnostic')).toBeNull();
  expect(session.model().attempts).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
});
it('shows localized Arabic payment review with isolated exact decimals and transfer direction', async () => {
  act(() => useSettingsStore.getState().setLanguageTransient('ar'));
  mount();
  const amount = await screen.findByLabelText('مبلغ الدفعة');
  fireEvent.change(amount, { target: { value: '90071992547409.93' } });
  fireEvent.click(screen.getByRole('button', { name: 'مراجعة الدفعة' }));
  const region = await screen.findByRole('region', { name: 'مراجعة الدفع' });
  for (const value of screen.getAllByText('90071992547409.93 USD')) expect(value.getAttribute('dir')).toBe('ltr');
  expect(region.querySelector('bdi[dir="ltr"] bdi')).toBeTruthy();
  expect(session.model().attempts).toHaveLength(0);
});
it('proposed settlement review says approval is needed before balances change', async () => {
  session = modeledPaymentWorkspace(active.snapshot, { proposals: true, direct: false });
  mount({ kind: 'settlement', selection: null });
  fireEvent.click(screen.getByRole('button', { name: 'Review payment' }));
  await screen.findByRole('region', { name: 'Payment review' });
  expect(
    screen.getAllByText('This submits a proposal. Saved payments and balances stay unchanged until approval.')
  ).toHaveLength(2);
  expect(screen.queryByText('Balances will refresh after the saved result is confirmed.')).toBeNull();
});
