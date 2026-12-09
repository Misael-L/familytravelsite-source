import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { useSettingsStore } from '../../store/settingsStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { financialRecoveryText as financial, financialRecoveryResult } from './financialRecoveryMessages';
import type { PlannerRecoveryResult, PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import { domainRecoveryMessage } from './retainedRecoveryMessages';
import { activateFamilyFrontend } from './runtime';
let live: boolean, task: RetainedTask, recovery: PlannerTaskRecovery;
const reload = vi.fn(async () => {}),
  cancel = vi.fn(async () => 'cancelled' as const),
  prepare = vi.fn();
const mount = () =>
  render(<FamilyPlannerTaskRecovery recovery={recovery} problem={{ current: () => live, retry: reload }} />);
beforeEach(() => {
  activateFamilyFrontend();
  resetAllStores();
  _resetNetworkMode();
  live = true;
  vi.clearAllMocks();
  task = {
    domain: 'booking',
    name: 'Literal A$&B العربية',
    action: 'create',
    check: vi.fn(async () => 'unknown' as const),
    retry: vi.fn(async () => 'unknown' as const),
    creation: { operation_id: 'original-operation', prepare },
  };
  prepare.mockImplementation(async () => ({ original: { id: 'original-operation' }, check: task.check, cancel }));
  recovery = { inspect: vi.fn(async () => task), export: vi.fn(async () => {}) };
});
afterEach(() => {
  cleanup();
  _resetNetworkMode();
});
it('relabels a held retry without another dispatch or inspection and coalesces overlapping clicks', async () => {
  let finish = (value: PlannerRecoveryResult) => {
    void value;
  };
  const pending = new Promise<PlannerRecoveryResult>((resolve) => {
    finish = resolve;
  });
  vi.mocked(task.retry).mockReturnValueOnce(pending);
  mount();
  const retry = await screen.findByRole('button', { name: 'Retry original save' });
  fireEvent.click(retry);
  fireEvent.click(retry);
  expect(task.retry).toHaveBeenCalledOnce();
  act(() => {
    finish('unknown');
  });
  await screen.findByText(
    'The original save is still unresolved. It has been retained unchanged. Retry sends that same original command.'
  );
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText(
    'El guardado original sigue sin resolverse y se conserva sin cambios. Reintentar envía el mismo comando original.'
  );
  expect(task.retry).toHaveBeenCalledOnce();
  expect(recovery.inspect).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});
it('shows actionable failure guidance instead of an opaque transport diagnostic', async () => {
  vi.mocked(task.check).mockRejectedValueOnce(Error('Opaque private RPC diagnostic'));
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Check original save' }));
  await screen.findByText(
    'This recovery action could not be confirmed. Inspect or export the saved original before trying again.'
  );
  expect(screen.queryByText('Opaque private RPC diagnostic')).toBeNull();
  expect(task.retry).not.toHaveBeenCalled();
  expect(recovery.inspect).toHaveBeenCalledTimes(2);
});
it('preserves explicit domain labels, result messages and literal names without treating them as translation keys', async () => {
  task.checkLabel = 'Inspect exact payment';
  task.retryLabel = task.checkLabel;
  task.unresolvedMessage = 'Literal domain guidance';
  task.resultMessage = () => 'Literal domain outcome';
  mount();
  expect(await screen.findByText('Literal A$&B العربية')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Retry original save' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: task.checkLabel }));
  await screen.findByText('Literal domain guidance');
  expect(task.check).toHaveBeenCalledOnce();
  expect(task.retry).not.toHaveBeenCalled();
});
it('requires separate preparation and cancellation confirmation, while Keep sends nothing', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel original booking save…' }));
  const group = await screen.findByRole('group', { name: 'Confirm cancellation of original save' });
  expect(group).toHaveTextContent('If it already saved, it will stay saved.');
  expect(cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep original save' }));
  expect(cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel original booking save…' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm cancellation' }));
  await waitFor(() => expect(cancel).toHaveBeenCalledOnce());
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(task.retry).not.toHaveBeenCalled();
});
it('keeps a prepared confirmation across locale changes without preparing or dispatching again', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel original booking save…' }));
  await screen.findByRole('button', { name: 'Confirm cancellation' });
  act(() => useSettingsStore.getState().setLanguageTransient('ar'));
  await screen.findByRole('group', { name: 'تأكيد إلغاء الحفظ الأصلي' });
  expect(screen.getByRole('button', { name: 'الإبقاء على الحفظ الأصلي' })).toBeTruthy();
  expect(screen.getByText('Literal A$&B العربية').closest('bdi')).toBeTruthy();
  expect(prepare).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
});
it('disables authenticated actions offline and leaves export available', async () => {
  setForcedOffline(true);
  mount();
  expect(await screen.findByRole('button', { name: 'Check original save' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel original booking save…' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Export retained work' }));
  await waitFor(() => expect(recovery.export).toHaveBeenCalledOnce());
  expect(task.check).not.toHaveBeenCalled();
  expect(task.retry).not.toHaveBeenCalled();
});
it('refuses captured controls after private ownership ends', async () => {
  mount();
  const retry = await screen.findByRole('button', { name: 'Retry original save' });
  live = false;
  fireEvent.click(retry);
  expect(task.retry).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});
it('relabels a confirmed result while canonical refresh waits without resending it', async () => {
  vi.mocked(task.check).mockResolvedValueOnce('committed');
  vi.mocked(recovery.inspect).mockResolvedValueOnce(task).mockResolvedValue(null);
  let finish = () => {};
  reload.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Check original save' }));
  await screen.findByText('The original save is confirmed. Loading the current Trip…');
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('El guardado original está confirmado. Cargando el viaje actual…');
  expect(task.check).toHaveBeenCalledOnce();
  expect(recovery.inspect).toHaveBeenCalledTimes(2);
  expect(reload).toHaveBeenCalledOnce();
  act(() => finish());
});
it('keeps explicit review cancellation guidance instead of the generic booking explanation', async () => {
  if (!task.creation) throw Error('Missing controls');
  task.creation.label = 'Cancel review only';
  task.creation.description = 'A completed decision stays in place.';
  task.creation.ariaLabel = 'Original review decision';
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel review only' }));
  expect(await screen.findByText('A completed decision stays in place.')).toBeTruthy();
  expect(screen.queryByText(/Cancel this original booking save/)).toBeNull();
  expect(cancel).not.toHaveBeenCalled();
});

it('relabels financial controls and a confirmed cancellation while preserving its result and original request', async () => {
  task.name = financial('nameSubject', 'fx');
  task.checkLabel = financial('checkSubject', 'fx');
  task.retryLabel = task.checkLabel;
  task.settlementMessage = (status) => financialRecoveryResult('fx', status);
  vi.mocked(task.check).mockResolvedValueOnce('cancelled');
  vi.mocked(recovery.inspect).mockResolvedValueOnce(task).mockResolvedValue(null);
  let finish = () => {};
  reload.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Check original result: Expense in another currency' }));
  await screen.findByText('Original request cancelled: Expense in another currency. Loading the current Trip…');
  expect(screen.queryByText(/Result confirmed:/)).toBeNull();
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('Solicitud original cancelada: Gasto en otra moneda. Cargando el viaje actual…');
  expect(task.check).toHaveBeenCalledOnce();
  expect(recovery.inspect).toHaveBeenCalledTimes(2);
  act(() => finish());
});
it('keeps a prepared financial review decision across locale changes without preparing or cancelling again', async () => {
  if (!task.creation) throw Error('Missing controls');
  task.creation.label = financial('cancelSubject', 'receiptReview');
  task.creation.description = domainRecoveryMessage('reviewHelp');
  task.creation.ariaLabel = financial('decisionSubject', 'receiptReview');
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel original request: Receipt proposal review…' }));
  await screen.findByRole('group', { name: 'Confirm cancellation of original save' });
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText(
    '¿Cancelar tu intento de revisión? Una decisión completada permanece y la propuesta de su autor sigue siendo independiente.'
  );
  expect(prepare).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
});
