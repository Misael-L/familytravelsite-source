import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { fxExpenseFormDesired } from '../../../tests/helpers/familyExpenseFx';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import { FamilyFxExpenseForm, type FamilyFxExpenseFormProps } from './FamilyFxExpenseForm';
import { FamilyNewExpenseEntry } from './FamilyNewExpenseEntry';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
const { catalog, tripCurrency } = vi.hoisted(() => ({ catalog: vi.fn(), tripCurrency: vi.fn() }));
vi.mock('./expenseFormCurrencies', () => ({
  listExpenseFormCurrencies: catalog,
  readExpenseFormTripCurrency: tripCurrency,
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
vi.mock('./expenseBundleRecovery', async (imported) => ({
  ...(await imported<object>()),
  expenseBundleRecoveryQualificationEnabled: () => true,
}));
const currencies = [
  { code: 'USD', minorUnit: 2 },
  { code: 'EUR', minorUnit: 2 },
  { code: 'JPY', minorUnit: 0 },
];
const id = crypto.randomUUID(),
  person = crypto.randomUUID();
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, controller: FamilyPlannerController, live: boolean;
const submit = vi.fn(),
  open = vi.fn(),
  close = vi.fn(),
  saved = vi.fn(),
  closed = vi.fn(),
  legacy = vi.fn();
const wrap = (ui: React.ReactNode) => (
  <FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>
);
const props = (extra: Partial<FamilyFxExpenseFormProps> = {}): FamilyFxExpenseFormProps => ({
  tripId: 7,
  expenseId: id,
  initial: structuredClone(fxExpenseFormDesired),
  people: [{ id: person, name: 'Alex' }],
  currencies,
  targetCurrency: { code: 'USD', minorUnit: 2 },
  onSaved: saved,
  onClose: closed,
  ...extra,
});
beforeEach(async () => {
  activateFamilyFrontend();
  saved.mockReset();
  resetAllStores();
  fixture = await familyImportFixture({ ...importOwner, source: 'http://127.0.0.1:58071' });
  await fixture.repo.session();
  await fixture.repo.views();
  vi.clearAllMocks();
  live = true;
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', 'local-original-v1');
  catalog.mockResolvedValue(currencies);
  vi.spyOn(fixture.repo, 'tripHeader').mockResolvedValue({ id, family_id: importOwner.family_id } as never);
  tripCurrency.mockResolvedValue('USD');
  submit.mockResolvedValue({ status: 'committed' });
  open.mockImplementation(async () => ({
    close,
    current: () => live,
    fx: { newForm: () => ({ submit }) },
    bundles: { newForm: () => ({ submit: legacy }) },
  }));
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: { trip: id, layer: 'published', ids: { register: () => 7 } },
  } as unknown as FamilyPlannerController;
  useTripStore.setState({ trip: buildTrip({ id: 7, currency: 'USD' }), files: [] });
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('shows an exact manual-rate preview and sends the FX selection rather than a legacy save', async () => {
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  expect(screen.getByLabelText('Target currency')).toHaveValue('USD');
  expect(screen.getByLabelText('Conversion preview')).toHaveTextContent('12.51 USD');
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('committed'));
  expect(submit.mock.calls[0][0].selection).toMatchObject({
    source: { currency_code: 'EUR', minor_unit: 2 },
    target: { currency_code: 'USD', minor_unit: 2 },
    rate: '1.25',
    provenance: { kind: 'manual', effective_at: null },
  });
  expect(legacy).not.toHaveBeenCalled();
});
it('retains exact allocation and manual UTC provenance for a proposal', async () => {
  submit.mockResolvedValue({ status: 'proposed' });
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  fireEvent.click(screen.getAllByLabelText('Alex')[0]);
  fireEvent.change(screen.getByLabelText('Paid by Alex'), { target: { value: '10.01' } });
  fireEvent.change(screen.getByLabelText('Rate effective time (UTC, optional)'), {
    target: { value: '2026-12-05T10:11:12' },
  });
  fireEvent.change(screen.getByLabelText('Save as'), { target: { value: 'propose' } });
  fireEvent.click(screen.getByRole('button', { name: 'Propose expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('proposed'));
  expect(submit.mock.calls[0][0].desired.payers).toEqual([{ person_id: person, amount: '10.01' }]);
  expect(submit.mock.calls[0][0].selection.provenance).toEqual({
    kind: 'manual',
    effective_at: '2026-12-05T10:11:12.000000Z',
  });
});
it('requires a new rate when source currency changes and never rounds the original amount', () => {
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'JPY' } });
  expect(screen.getByLabelText('Exchange rate')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Exchange rate'), { target: { value: '1' } });
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(screen.getByLabelText('Total amount')).toHaveValue('10.01');
  fireEvent.change(screen.getByLabelText('Total amount'), { target: { value: '10' } });
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'USD' } });
  expect(screen.getByLabelText('Exchange rate')).toHaveValue('1');
  expect(screen.getByLabelText('Exchange rate')).toHaveAttribute('readonly');
  expect(screen.queryByLabelText('Rate effective time (UTC, optional)')).not.toBeInTheDocument();
});
it.each(['0', '-1', '1e3', '1.000000001'])('refuses invalid rate %s before opening a workspace', (rate) => {
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  fireEvent.change(screen.getByLabelText('Exchange rate'), { target: { value: rate } });
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(open).not.toHaveBeenCalled();
});
it('keeps the frozen input visible and does not re-open or resend after a lost result', async () => {
  submit.mockRejectedValue(Error('Lost FX result'));
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  const button = screen.getByRole('button', { name: 'Save expense' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('Expense save not confirmed. Check the original request through Trip recovery.');
  expect(screen.queryByText('Lost FX result')).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('Exchange rate')).toBeDisabled();
  expect(screen.getByLabelText('Total amount')).toHaveValue('10.01');
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(saved).not.toHaveBeenCalled();
});
it('selects an existing receipt and preserves new unsent bytes until explicitly removed', async () => {
  const receipt = crypto.randomUUID(),
    file = new File(['%PDF'], 'unsent.pdf');
  render(
    wrap(
      <FamilyFxExpenseForm
        {...props({
          receipts: [{ id: receipt, name: 'Saved receipt' }],
          initialFileIds: [receipt],
          initialFiles: [file],
        })}
      />
    )
  );
  expect(screen.getByText('unsent.pdf')).toBeInTheDocument();
  expect(screen.getByLabelText('Add receipt files')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove receipt 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].file_ids).toEqual([receipt]);
  expect(submit.mock.calls[0][0].files).toEqual([]);
});
it('holds the entered target when Trip currency changes rather than silently reinterpreting the rate', () => {
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  act(() => useTripStore.setState({ trip: buildTrip({ id: 7, currency: 'EUR' }) }));
  expect(screen.getByLabelText('Target currency')).toHaveValue('USD');
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(screen.getByText(/Trip currency changed/)).toBeInTheDocument();
  expect(screen.getByLabelText('Total amount')).toHaveValue('10.01');
});
it.each(['unmount', 'private-end', 'owner'] as const)('suppresses a late FX completion after %s', async (kind) => {
  let finish: (v: { status: string }) => void = () => {};
  submit.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(wrap(<FamilyFxExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  if (kind === 'unmount') view.unmount();
  else if (kind === 'private-end') act(() => notifyPrivateSessionEnd());
  else {
    controller = { ...controller, owner: { ...controller.owner } as never };
    view.rerender(wrap(<FamilyFxExpenseForm {...props()} />));
  }
  await act(async () => finish({ status: 'committed' }));
  expect(saved).not.toHaveBeenCalled();
});
it.each(['desktop', 'phone'] as const)(
  'opens the actual %s entry with qualified source/target currencies',
  async (kind) => {
    const Entry =
      kind === 'desktop'
        ? (await import('../../components/Budget/CostsPanel')).ExpenseModal
        : (await import('../../mobile/screens/trip/sheets/MCostSheet')).default;
    render(
      wrap(
        <Entry
          editing={null}
          tripId={7}
          base="EUR"
          people={[]}
          me={1}
          onClose={closed}
          onSaved={saved}
          prefill={{ name: 'Lunch', amount: 10.01 }}
        />
      )
    );
    await screen.findByLabelText('Target currency');
    expect(tripCurrency).toHaveBeenCalledWith({ trip_id: id, family_id: importOwner.family_id });
    expect(screen.getByLabelText('Currency')).toHaveValue('EUR');
    expect(screen.getByLabelText('Exchange rate')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Exchange rate'), { target: { value: '1.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(legacy).not.toHaveBeenCalled();
    expect(submit.mock.calls[0][0].selection.target.currency_code).toBe('USD');
  }
);
it('refuses an unqualified target catalog without choosing a default precision', async () => {
  catalog.mockResolvedValue([{ code: 'EUR', minorUnit: 2 }]);
  render(
    wrap(
      <FamilyNewExpenseEntry editing={null} tripId={7} base="EUR" people={[]} me={1} onClose={closed} onSaved={saved} />
    )
  );
  await waitFor(() => expect(screen.getByRole('status')).not.toHaveTextContent('Opening expense form'));
  expect(screen.queryByLabelText('Total amount')).not.toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
});

it('bootstraps only current-Trip active receipt identities into the FX form', async () => {
  const views = await fixture.repo.views(),
    active = crypto.randomUUID(),
    foreign = crypto.randomUUID(),
    trashed = crypto.randomUUID();
  useTripStore.setState({
    files: [
      { id: views.ids.register('file', active), trip_id: 7, original_name: 'Active receipt', deleted_at: null },
      { id: views.ids.register('file', foreign), trip_id: 8, original_name: 'Other Trip receipt', deleted_at: null },
      {
        id: views.ids.register('file', trashed),
        trip_id: 7,
        original_name: 'Deleted receipt',
        deleted_at: '2026-12-05',
      },
    ] as never,
  });
  render(
    wrap(
      <FamilyNewExpenseEntry
        editing={null}
        tripId={7}
        base="EUR"
        people={[]}
        me={1}
        prefill={{ name: 'Lunch', amount: 10.01 }}
        onClose={closed}
        onSaved={saved}
      />
    )
  );
  await screen.findByLabelText('Target currency');
  expect(screen.queryByLabelText('Other Trip receipt')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Deleted receipt')).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Active receipt'));
  fireEvent.change(screen.getByLabelText('Exchange rate'), { target: { value: '1.25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].file_ids).toEqual([active]);
});
it('does not install a late catalog result after the private session ends', async () => {
  let finish: (v: typeof currencies) => void = () => {};
  catalog.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  render(
    wrap(
      <FamilyNewExpenseEntry editing={null} tripId={7} base="EUR" people={[]} me={1} onClose={closed} onSaved={saved} />
    )
  );
  await waitFor(() => expect(catalog).toHaveBeenCalledOnce());
  act(() => notifyPrivateSessionEnd());
  await act(async () => finish(currencies));
  expect(screen.queryByLabelText('Target currency')).not.toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
});

it('refuses an unset canonical Trip currency instead of the native USD display fallback', async () => {
  tripCurrency.mockResolvedValue(null);
  render(
    wrap(
      <FamilyNewExpenseEntry editing={null} tripId={7} base="EUR" people={[]} me={1} onClose={closed} onSaved={saved} />
    )
  );
  await screen.findByText('Choose a Trip currency before recording an exchange rate.');
  expect(screen.queryByLabelText('Target currency')).not.toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
});
it.each(['header', 'currency'] as const)(
  'does not install a late canonical %s after the private session ends',
  async (kind) => {
    let finish: (v: never) => void = () => {};
    const pendingRead = kind === 'header' ? vi.mocked(fixture.repo.tripHeader) : tripCurrency;
    pendingRead.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    render(
      wrap(
        <FamilyNewExpenseEntry
          editing={null}
          tripId={7}
          base="EUR"
          people={[]}
          me={1}
          onClose={closed}
          onSaved={saved}
        />
      )
    );
    await waitFor(() => expect(pendingRead).toHaveBeenCalledOnce());
    act(() => notifyPrivateSessionEnd());
    await act(async () => finish((kind === 'header' ? { id, family_id: importOwner.family_id } : 'USD') as never));
    expect(screen.queryByLabelText('Target currency')).not.toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  }
);

it.each(['direct', 'propose'] as const)(
  'selects new receipt bytes and freezes the %s FX save in the mounted form',
  async (publication) => {
    submit.mockResolvedValue({ status: publication === 'direct' ? 'committed' : 'proposed' });
    render(wrap(<FamilyFxExpenseForm {...props({ publication })} />));
    const file = new File(['%PDF-one'], 'selected.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Add receipt files'), { target: { files: [file] } });
    expect(screen.getByText('selected.pdf')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: publication === 'direct' ? 'Save expense' : 'Propose expense' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0][0]).toMatchObject({
      files: [file],
      file_ids: [],
      publication,
      selection: { rate: '1.25', target: { currency_code: 'USD' } },
    });
    expect(legacy).not.toHaveBeenCalled();
  }
);

it('keeps a saved proposal distinct from a recorded expense when refreshing fails', async () => {
  submit.mockResolvedValue({ status: 'proposed' });
  saved.mockImplementationOnce(() => {
    throw Error('Opaque refresh failure');
  });
  render(wrap(<FamilyFxExpenseForm {...props({})} />));
  fireEvent.change(screen.getByLabelText('Save as'), { target: { value: 'propose' } });
  fireEvent.click(screen.getByRole('button', { name: 'Propose expense' }));
  await screen.findByText('The expense proposal was saved. Reopen the Trip to refresh its status.');
  expect(screen.queryByText('The expense was saved. Reopen the Trip to refresh this view.')).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
});

it('relabels an in-flight held save without reopening or resending the original', async () => {
  let finish!: (value: { status: string }) => void;
  submit.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByLabelText('Nombre del gasto');
  await act(async () => finish({ status: 'unknown' }));
  await screen.findByText('El guardado está retenido. Consulta el resultado original en la recuperación del viaje.');
  expect(screen.getByLabelText('Importe total')).toHaveValue('10.01');
  expect(screen.getByRole('button', { name: 'Guardar gasto' })).toBeDisabled();
  expect(open).toHaveBeenCalledOnce();
  expect(submit).toHaveBeenCalledOnce();
});
it('renders Arabic allocations and receipt-item templates while retaining exact input and FX values', async () => {
  act(() => useSettingsStore.getState().setLanguageTransient('ar'));
  render(wrap(<FamilyFxExpenseForm {...props()} />));
  const total = await screen.findByLabelText('المبلغ الإجمالي');
  expect(total).toHaveValue('10.01');
  expect(total.getAttribute('dir')).toBe('ltr');
  const preview = screen.getByLabelText('معاينة التحويل');
  expect(preview.querySelector('bdi[dir="ltr"]')?.textContent).toBe('12.51 USD');
  fireEvent.click(screen.getAllByLabelText('Alex')[0]);
  fireEvent.click(screen.getByRole('button', { name: 'استخدام الإجمالي' }));
  expect(screen.getByLabelText('دفع بواسطة Alex')).toHaveValue('10.01');
  fireEvent.change(screen.getByLabelText('التقسيم'), { target: { value: 'ticket' } });
  fireEvent.click(screen.getByRole('button', { name: 'إضافة بند إيصال' }));
  fireEvent.change(screen.getByLabelText('اسم البند 1'), { target: { value: 'Tea' } });
  fireEvent.change(screen.getByLabelText('مبلغ البند 1'), { target: { value: '10.01' } });
  fireEvent.click(screen.getByLabelText('Alex، البند 1'));
  fireEvent.click(screen.getByRole('button', { name: 'حفظ المصروف' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  const input = submit.mock.calls[0][0];
  expect(input.desired.items[0]).toMatchObject({ name: 'Tea', amount: '10.01', person_ids: [person] });
  expect(input.selection.rate).toBe('1.25');
});
it('localizes opening diagnostics without exposing an opaque catalog failure', async () => {
  catalog.mockRejectedValueOnce(Error('Opaque catalog failure'));
  render(
    wrap(
      <FamilyNewExpenseEntry editing={null} tripId={7} base="EUR" people={[]} me={1} onClose={closed} onSaved={saved} />
    )
  );
  await screen.findByText('This expense form could not open.');
  expect(screen.queryByText('Opaque catalog failure')).toBeNull();
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('No se pudo abrir este formulario de gasto.');
  expect(open).toHaveBeenCalledOnce();
});
