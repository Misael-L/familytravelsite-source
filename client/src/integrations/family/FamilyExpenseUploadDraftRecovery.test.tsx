import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { useSettingsStore } from '../../store/settingsStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { FamilyExpenseUploadDraftRecovery } from './FamilyExpenseUploadDraftRecovery';
import type { RetainedExpenseUploadDraft } from './plannerExpenseUploadDraftRecovery';
import { activateFamilyFrontend } from './runtime';
let draft: RetainedExpenseUploadDraft;
const withdrawn = vi.fn(async () => {}),
  continued = vi.fn(async () => {});
const mount = () =>
  render(
    <FamilyExpenseUploadDraftRecovery
      draft={draft}
      busy={false}
      run={async (work) => {
        await work();
      }}
      withdrawn={withdrawn}
      continued={continued}
    />
  );
beforeEach(() => {
  activateFamilyFrontend();
  resetAllStores();
  _resetNetworkMode();
  vi.clearAllMocks();
  draft = {
    name: 'Private original',
    total: '90071992547409.93',
    currency: 'EUR',
    receipts: 1,
    registered: 0,
    conversion: '1 EUR = 1.25000000 USD',
    canWithdraw: true,
    check: vi.fn(async () => {}),
    withdraw: vi.fn(async () => {}),
    continueUploads: vi.fn(async () => {}),
    prepareExpense: vi.fn(async () => {}),
  };
});
afterEach(() => {
  cleanup();
  _resetNetworkMode();
});
it('checks the retained draft locally and relabels its result without another action', async () => {
  mount();
  expect(screen.getByText('1 receipt retained; 0 registered. This expense draft has not been submitted.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check retained draft' }));
  await screen.findByText('The original draft and receipt bytes are intact.');
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('El borrador original y los bytes de los recibos están intactos.');
  expect(draft.check).toHaveBeenCalledOnce();
  expect(draft.withdraw).not.toHaveBeenCalled();
  expect(draft.continueUploads).not.toHaveBeenCalled();
  expect(draft.prepareExpense).not.toHaveBeenCalled();
});
it('keeps cancellation as a separate confirmation and preserves Keep draft', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel draft…' }));
  expect(draft.withdraw).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep draft' }));
  expect(screen.queryByRole('button', { name: 'Confirm cancel draft' })).toBeNull();
  expect(draft.withdraw).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel draft…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm cancel draft' }));
  await vi.waitFor(() => expect(withdrawn).toHaveBeenCalledOnce());
  expect(draft.withdraw).toHaveBeenCalledOnce();
  expect(draft.prepareExpense).not.toHaveBeenCalled();
});
it.each([false, true])('refuses network continuation when offline or read-only: %s', (readonly) => {
  if (readonly) draft.canWithdraw = false;
  else setForcedOffline(true);
  mount();
  expect(screen.getByRole('button', { name: 'Continue receipt uploads' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Check retained draft' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Cancel draft…' })).toHaveProperty('disabled', readonly);
});
it('prepares a completed upload separately from submitting any expense', async () => {
  draft.registered = 1;
  mount();
  expect(screen.queryByRole('button', { name: 'Continue receipt uploads' })).toBeNull();
  expect(screen.getByText('Prepare this expense save, then choose separately whether to submit it.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Prepare expense save' }));
  await vi.waitFor(() => expect(continued).toHaveBeenCalledOnce());
  expect(draft.prepareExpense).toHaveBeenCalledOnce();
  expect(draft.continueUploads).not.toHaveBeenCalled();
  expect(draft.withdraw).not.toHaveBeenCalled();
});
it('preserves exact source values and isolates them in Arabic', async () => {
  useSettingsStore.getState().setLanguageTransient('ar');
  mount();
  expect(await screen.findByRole('region', { name: 'مسودة مصروف غير مرسلة' })).toBeTruthy();
  expect(screen.getByText('90071992547409.93 EUR').closest('bdi')).toHaveAttribute('dir', 'ltr');
  expect(screen.getByText(draft.conversion!).closest('bdi')).toHaveAttribute('dir', 'ltr');
  expect(draft.total).toBe('90071992547409.93');
});
it('uses plural receipt wording for multiple originals', () => {
  draft.receipts = 2;
  mount();
  expect(
    screen.getByText('2 receipts retained; 0 registered. This expense draft has not been submitted.')
  ).toBeTruthy();
});
