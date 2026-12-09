import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import 'fake-indexeddb/auto';
import { useLayoutEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { FamilyNewExpenseEntry } from './FamilyNewExpenseEntry';
import { FamilyNewExpenseForm, type FamilyNewExpenseFormProps } from './FamilyNewExpenseForm';
import { FamilyIdentityRegistry } from './identity';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
import type { SelectedExpenseFormInput } from './selectedNewExpenseFormSession';
import { useSelectedNewExpenseForm } from './useSelectedNewExpenseForm';
vi.mock('./expenseBundleRecovery', async (original) => ({
  ...(await original<typeof import('./expenseBundleRecovery')>()),
  expenseBundleRecoveryQualificationEnabled: () => true,
}));
const id = crypto.randomUUID(),
  person = crypto.randomUUID();
const desired: ExactExpenseDesired = {
  format: 'family.expense-aggregate.v1',
  name: 'Lunch',
  category: 'food',
  currency_code: 'USD',
  total: '0.30',
  expense_date: null,
  note: null,
  reservation_id: null,
  exchange_rate: '1',
  split_mode: 'unallocated',
  shares: [],
  payers: [],
  items: [],
};
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, controller: FamilyPlannerController;
const submit = vi.fn(),
  open = vi.fn(),
  close = vi.fn(),
  saved = vi.fn(),
  closed = vi.fn(),
  observe = vi.fn();
let alive = true;
function context(ui: React.ReactNode) {
  return <FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>;
}
const props = (extra: Partial<FamilyNewExpenseFormProps> = {}): FamilyNewExpenseFormProps => ({
  tripId: 7,
  expenseId: id,
  initial: structuredClone(desired),
  people: [{ id: person, name: 'Alex' }],
  currencies: [{ code: 'USD', minorUnit: 2 }],
  onClose: closed,
  onSaved: saved,
  ...extra,
});
beforeEach(async () => {
  activateFamilyFrontend();
  saved.mockReset();
  resetAllStores();
  fixture = await familyImportFixture();
  vi.clearAllMocks();
  alive = true;
  submit.mockResolvedValue({ status: 'committed' });
  observe.mockResolvedValue({ state: null, observation: { currency_minor_unit: 2 } });
  open.mockImplementation(async () => ({
    close,
    current: () => alive,
    bundles: { newForm: () => ({ submit }) },
    observe,
  }));
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: { trip: id, layer: 'published', ids: { register: () => 7 } },
  } as unknown as FamilyPlannerController;
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
});
it.each(['0.30', '-0.30', '99999999999999.99'])(
  'keeps exact decimal text %s through the displayed save',
  async (total) => {
    render(context(<FamilyNewExpenseForm {...props()} />));
    fireEvent.change(screen.getByLabelText('Total amount'), { target: { value: total } });
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('committed'));
    expect(submit.mock.calls[0][0].desired.total).toBe(total);
    expect(submit).toHaveBeenCalledOnce();
  }
);
it.each(['0.301', '1e3', '0', 'NaN'])('refuses invalid or imprecise amount %s without a request', async (total) => {
  render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.change(screen.getByLabelText('Total amount'), { target: { value: total } });
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(open).not.toHaveBeenCalled();
});
it('supports exact custom shares, a payer, receipt bytes and proposal intent in one save', async () => {
  render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.click(screen.getAllByLabelText('Alex')[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Use total' }));
  fireEvent.change(screen.getByLabelText('Split'), { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText('Share for Alex'), { target: { value: '0.30' } });
  const receipt = new File(['receipt'], 'lunch.heic', { type: 'image/heic' });
  fireEvent.change(screen.getByLabelText('Add receipt files'), { target: { files: [receipt] } });
  expect(screen.getByText('lunch.heic')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Save as'), { target: { value: 'propose' } });
  submit.mockResolvedValue({ status: 'proposed' });
  fireEvent.click(screen.getByRole('button', { name: 'Propose expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('proposed'));
  const input: SelectedExpenseFormInput = submit.mock.calls[0][0];
  expect(input).toEqual(expect.objectContaining({ publication: 'propose', files: [receipt] }));
  expect(input.desired).toEqual(
    expect.objectContaining({
      payers: [{ person_id: person, amount: '0.30' }],
      shares: [{ person_id: person, amount: '0.30' }],
      split_mode: 'custom',
    })
  );
});
it('keeps an unconfirmed form frozen across publication pause, later clicks and input changes', async () => {
  let finish: (v: { status: string }) => void = () => {};
  submit.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  controller = { ...controller, publication: null };
  view.rerender(context(<FamilyNewExpenseForm {...props()} />));
  expect(screen.getByLabelText('Total amount')).toHaveValue('0.30');
  expect(screen.getByLabelText('Total amount')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Total amount'), { target: { value: '100' } });
  expect(screen.getByLabelText('Total amount')).toHaveValue('0.30');
  await act(async () => finish({ status: 'unknown' }));
  expect(screen.getByText(/save is held/)).toBeInTheDocument();
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(submit).toHaveBeenCalledOnce();
});
it('displays a failed request and keeps the original entered values', async () => {
  submit.mockRejectedValue(Error('Original result unknown'));
  render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await screen.findByText('Expense save not confirmed. Check the original request through Trip recovery.');
  expect(screen.queryByText('Original result unknown')).toBeNull();
  expect(screen.getByLabelText('Total amount')).toHaveValue('0.30');
  expect(saved).not.toHaveBeenCalled();
});
it.each(['unmount', 'private-end', 'owner'] as const)('never publishes a late completion after %s', async (kind) => {
  let finish: (v: { status: string }) => void = () => {};
  submit.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  if (kind === 'unmount') view.unmount();
  else if (kind === 'private-end')
    act(() => {
      notifyPrivateSessionEnd();
    });
  else {
    controller = { ...controller, owner: { ...controller.owner } as never };
    view.rerender(context(<FamilyNewExpenseForm {...props()} />));
  }
  if (kind !== 'unmount') expect(screen.queryByLabelText('Total amount')).not.toBeInTheDocument();
  await act(async () => finish({ status: 'committed' }));
  expect(saved).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
});
it('refuses combining existing receipt links and new files without silently dropping either', () => {
  const rid = crypto.randomUUID();
  render(
    context(
      <FamilyNewExpenseForm
        {...props({
          receipts: [{ id: rid, name: 'Saved receipt' }],
          initialFileIds: [rid],
          initialFiles: [new File(['x'], 'new.pdf')],
        })}
      />
    )
  );
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  expect(screen.getByText('new.pdf')).toBeInTheDocument();
  expect(screen.getByLabelText('Saved receipt')).toBeChecked();
  expect(open).not.toHaveBeenCalled();
});
it('requires assigned receipt items to balance before saving', async () => {
  render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.change(screen.getByLabelText('Split'), { target: { value: 'ticket' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add receipt item' }));
  fireEvent.change(screen.getByLabelText('Item 1 name'), { target: { value: 'Lunch' } });
  fireEvent.change(screen.getByLabelText('Item 1 amount'), { target: { value: '0.30' } });
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Alex, item 1'));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].desired.items[0]).toEqual(
    expect.objectContaining({ name: 'Lunch', amount: '0.30', person_ids: [person] })
  );
});
const nativeProps = () => ({
  tripId: 7,
  base: 'USD',
  people: [],
  me: 1,
  editing: null,
  onClose: closed,
  onSaved: saved,
});
it.each([{ placeId: 9 }, { lines: [{ name: 'Lunch', price: 0.3 }] }])(
  'refuses unsupported imported companions instead of dropping them (%j)',
  async (prefill) => {
    render(context(<FamilyNewExpenseEntry {...nativeProps()} prefill={prefill as never} />));
    await screen.findByText(/needs place or receipt-line support/);
    expect(open).not.toHaveBeenCalled();
  }
);
it('bootstraps a new form with observed currency precision and canonical member identities', async () => {
  const ids = new FamilyIdentityRegistry(crypto.randomUUID());
  const native = ids.register('person', person);
  vi.spyOn(fixture.repo, 'knownViews').mockReturnValue({ ids } as never);
  render(
    context(
      <FamilyNewExpenseEntry
        {...nativeProps()}
        people={[{ id: native, username: 'Alex' }]}
        prefill={{ name: 'Lunch', amount: 0.3 }}
      />
    )
  );
  await screen.findByLabelText('Total amount');
  expect(observe).toHaveBeenCalledWith(expect.objectContaining({ currency_code: 'USD', reservation_id: null }));
  expect(close).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].desired.shares).toEqual([{ person_id: person, amount: null }]);
});

it.each(['desktop', 'phone'] as const)(
  'opens the actual %s new-expense entry through the qualified form',
  async (kind) => {
    const ids = new FamilyIdentityRegistry(crypto.randomUUID());
    vi.spyOn(fixture.repo, 'knownViews').mockReturnValue({ ids } as never);
    const Entry =
      kind === 'desktop'
        ? (await import('../../components/Budget/CostsPanel')).ExpenseModal
        : (await import('../../mobile/screens/trip/sheets/MCostSheet')).default;
    render(context(<Entry {...nativeProps()} prefill={{ name: 'Lunch', amount: 0.3 }} />));
    await screen.findByLabelText('Total amount');
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(submit.mock.calls[0][0].desired.total).toBe('0.3');
  }
);
it('closes a pending workspace opening on unmount before any financial submission', async () => {
  let finish: (value: unknown) => void = () => {};
  open.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => finish({ close, current: () => true, bundles: { newForm: () => ({ submit }) } }));
  expect(close).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
});

it('requires exact multi-payer totals and custom shares to balance before dispatch', async () => {
  const second = crypto.randomUUID();
  render(
    context(
      <FamilyNewExpenseForm
        {...props({
          people: [
            { id: person, name: 'Alex' },
            { id: second, name: 'Sam' },
          ],
        })}
      />
    )
  );
  fireEvent.click(screen.getAllByLabelText('Alex')[0]);
  fireEvent.click(screen.getAllByLabelText('Sam')[0]);
  fireEvent.change(screen.getByLabelText('Paid by Alex'), { target: { value: '0.10' } });
  fireEvent.change(screen.getByLabelText('Paid by Sam'), { target: { value: '0.20' } });
  fireEvent.change(screen.getByLabelText('Split'), { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText('Share for Alex'), { target: { value: '0.10' } });
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Share for Sam'), { target: { value: '0.20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].desired.payers).toEqual([
    { person_id: person, amount: '0.10' },
    { person_id: second, amount: '0.20' },
  ]);
});
it('keeps a confirmed save distinct from a failing view callback', async () => {
  saved.mockImplementation(() => {
    throw Error('view failed');
  });
  render(context(<FamilyNewExpenseForm {...props()} />));
  fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
  await screen.findByText('The expense was saved. Reopen the Trip to refresh this view.');
  expect(submit).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Save expense' })).toBeDisabled();
});

it('owns the save lifetime before committed-view listeners can submit the first attempt', async () => {
  const result = vi.fn(),
    failure = vi.fn();
  function CommittedSave() {
    const action = useSelectedNewExpenseForm(7, saved);
    useLayoutEffect(() => {
      void action
        .save({ expense_id: id, desired: structuredClone(desired), publication: 'direct', files: [], file_ids: [] })
        .then(result, failure);
    }, []);
    return null;
  }
  render(context(<CommittedSave />));
  await waitFor(() => expect(result.mock.calls.length + failure.mock.calls.length).toBe(1));
  expect(failure).not.toHaveBeenCalled();
  expect(saved).toHaveBeenCalledWith('committed');
  expect(submit).toHaveBeenCalledOnce();
});

it('keeps a saved proposal distinct from a recorded expense when refreshing fails', async () => {
  submit.mockResolvedValue({ status: 'proposed' });
  saved.mockImplementationOnce(() => {
    throw Error('Opaque refresh failure');
  });
  render(context(<FamilyNewExpenseForm {...props({})} />));
  fireEvent.change(screen.getByLabelText('Save as'), { target: { value: 'propose' } });
  fireEvent.click(screen.getByRole('button', { name: 'Propose expense' }));
  await screen.findByText('The expense proposal was saved. Reopen the Trip to refresh its status.');
  expect(screen.queryByText('The expense was saved. Reopen the Trip to refresh this view.')).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
});
