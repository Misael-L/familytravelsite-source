import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importTrip } from '../../../tests/helpers/familyImport';
import { fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { installPlannerFileUploadPort, type PlannerFileUploadPort } from '../../repo/plannerFileUploadPort';
import { FileUploadRecovery } from './FileUploadRecovery';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
let release: () => void;
let port: PlannerFileUploadPort;
beforeEach(async () => {
  fixture = await familyImportFixture();
  port = {
    subscribe: () => () => {},
    list: vi.fn().mockResolvedValue([{ id: 'original', name: 'ticket.pdf', bytes: 123, state: 'retained' }]),
    retry: vi.fn().mockResolvedValue({ file: { id: 1 } }),
    upload: vi.fn(),
  };
  release = installPlannerFileUploadPort(port);
});
afterEach(async () => {
  release();
  await fixture.close();
});
it('offers an explicit original retry without sending on mount or reload', async () => {
  render(<FileUploadRecovery canUpload={true} tripId={importTrip} />);
  expect(await screen.findByRole('button', { name: 'Retry original upload' })).toBeVisible();
  expect(port.retry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry original upload' }));
  await waitFor(() => expect(port.retry).toHaveBeenCalledWith(importTrip, 'original'));
});
it('an acknowledged original offers refresh rather than a second upload', async () => {
  vi.mocked(port.list).mockResolvedValue([{ id: 'original', name: 'ticket.pdf', bytes: 123, state: 'registered' }]);
  render(<FileUploadRecovery canUpload={true} tripId={importTrip} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh files' }));
  await waitFor(() => expect(port.retry).toHaveBeenCalledTimes(1));
  expect(port.upload).not.toHaveBeenCalled();
});
it('shows failure locally while keeping the original controls', async () => {
  vi.mocked(port.retry).mockRejectedValueOnce(new Error('Permission changed; original retained.'));
  render(<FileUploadRecovery canUpload={true} tripId={importTrip} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry original upload' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Permission changed');
  expect(screen.getByText(/ticket.pdf/)).toBeVisible();
});
it('clears visible filenames on session retirement and ignores an older list reply', async () => {
  let resolve: (value: Awaited<ReturnType<PlannerFileUploadPort['list']>>) => void;
  vi.mocked(port.list).mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    })
  );
  render(<FileUploadRecovery canUpload={true} tripId={importTrip} />);
  await waitFor(() => expect(port.list).toHaveBeenCalledTimes(1));
  invalidateOfflineSession();
  resolve([{ id: 'original', name: 'private-old-name.pdf', bytes: 123, state: 'retained' }]);
  await waitFor(() => expect(screen.queryByText(/private-old-name/)).not.toBeInTheDocument());
});
it('a late retry failure cannot appear in another Trip after navigation', async () => {
  let reject: (error: Error) => void;
  vi.mocked(port.retry).mockReturnValueOnce(
    new Promise((_resolve, r) => {
      reject = r;
    })
  );
  const view = render(<FileUploadRecovery canUpload={true} tripId={importTrip} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry original upload' }));
  vi.mocked(port.list).mockResolvedValueOnce([]);
  view.rerender(<FileUploadRecovery canUpload={true} tripId="another-trip" />);
  reject(new Error('Private error from the old Trip'));
  await waitFor(() => expect(screen.queryByText(/Private error/)).not.toBeInTheDocument());
});
it('renders no candidate controls with the ordinary port absent', () => {
  release();
  render(<FileUploadRecovery canUpload={true} tripId={importTrip} />);
  expect(screen.queryByRole('region', { name: 'Uploads kept on this device' })).not.toBeInTheDocument();
});

it('waits for current upload permission before retrying and preserves the visible original', async () => {
  const view = render(<FileUploadRecovery tripId={importTrip} canUpload={false} />);
  const retry = await screen.findByRole('button', { name: 'Retry original upload' });
  expect(retry).toBeDisabled();
  fireEvent.click(retry);
  expect(port.retry).not.toHaveBeenCalled();
  expect(screen.getByText(/ticket.pdf/)).toBeVisible();
  view.rerender(<FileUploadRecovery tripId={importTrip} canUpload={true} />);
  expect(retry).toBeEnabled();
  fireEvent.click(retry);
  await waitFor(() => expect(port.retry).toHaveBeenCalledWith(importTrip, 'original'));
});
it('can refresh an acknowledged upload while new upload permission is unavailable', async () => {
  vi.mocked(port.list).mockResolvedValue([{ id: 'original', name: 'ticket.pdf', bytes: 123, state: 'registered' }]);
  render(<FileUploadRecovery tripId={importTrip} canUpload={false} />);
  const refresh = await screen.findByRole('button', { name: 'Refresh files' });
  expect(refresh).toBeEnabled();
  fireEvent.click(refresh);
  await waitFor(() => expect(port.retry).toHaveBeenCalledOnce());
  expect(port.upload).not.toHaveBeenCalled();
});
