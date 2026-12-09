import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { buildBudgetItem, buildTrip, buildUser } from '../../../tests/helpers/factories';
import { resetAllStores, seedStore } from '../../../tests/helpers/store';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import MCostSheet from '../../mobile/screens/trip/sheets/MCostSheet';
import { ExpenseModal } from './CostsPanel';

const toast = vi.hoisted(() => ({ error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock('../shared/Toast', async original => ({
  ...(await original<typeof import('../shared/Toast')>()),
  useToast: () => toast,
}));
const files = vi.hoisted(() => ({ upload: vi.fn(), delete: vi.fn(), permanentDelete: vi.fn() }));
vi.mock('../../api/client', async original => ({
  ...(await original<typeof import('../../api/client')>()),
  filesApi: files,
}));
const people = [{ id: 1, username: 'alice', avatar_url: null }];
beforeEach(() => {
  resetAllStores();
  seedStore(useAuthStore, { user: buildUser(), isAuthenticated: true });
  seedStore(useTripStore, { trip: buildTrip({ id: 1, currency: 'EUR' }) });
  localStorage.setItem('trek_fx_EUR', JSON.stringify({ rates: { EUR: 1 }, ts: Date.now() }));
  files.upload.mockReset().mockResolvedValue({ file: { id: 7 } });
  files.delete.mockReset();
  files.permanentDelete.mockReset();
});

describe.each([
  ['desktop', ExpenseModal],
  ['phone', MCostSheet],
] as const)('%s expense form recovery notice', (_name, Form) => {
  it('holds an expense committed before a lost reply and keeps its receipt', async () => {
    const remote: number[][] = [];
    const update = vi.fn(async (_trip, _id, body) => {
      remote.push(body.receipt_file_ids);
      throw new Error('saved, but response lost');
    });
    useTripStore.setState({ updateBudgetItem: update });
    const onSaved = vi.fn();
    render(<Form tripId={1} base="EUR" people={people} me={1}
      editing={buildBudgetItem({ id: 9, name: 'Dinner', total_price: 40 })}
      onClose={vi.fn()} onSaved={onSaved} />);
    const picker = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(picker).toBeTruthy();
    fireEvent.change(picker, { target: { files: [new File(['bill'], 'bill.jpg', { type: 'image/jpeg' })] } });
    const submit = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('We could not confirm whether this expense was saved.'));
    expect(submit).toBeDisabled();
    expect(screen.getByText('bill.jpg')).toBeVisible();
    expect(update).toHaveBeenCalledTimes(1);
    expect(files.upload).toHaveBeenCalledTimes(1);
    expect(remote).toEqual([[7]]);
    expect(files.delete).not.toHaveBeenCalled();
    expect(files.permanentDelete).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
