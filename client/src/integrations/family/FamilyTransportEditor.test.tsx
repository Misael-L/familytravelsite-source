import 'fake-indexeddb/auto';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildReservation } from '../../../tests/helpers/factories';
import { conversionProtocolFixture } from '../../../tests/helpers/familyTransportConversion';
import { transportFixture } from '../../../tests/helpers/familyTransportDocuments';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { richTransportFormDocument, transportFormDays } from '../../../tests/helpers/transportForm';
import { TransportModal } from '../../components/Planner/TransportModal';
import { invalidateOfflineSession } from '../../db/offlineDb';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MTransportFormSheet from '../../mobile/screens/trip/sheets/MTransportFormSheet';
import { FamilyTransportEditor } from './FamilyTransportEditor';
import { transportFormDraft } from './transportFormDraft';
import type { TransportNativePort, TransportNativeSession } from './transportNativePort';
const binding = vi.hoisted(() => ({
  value: { owned: true, owner: null as { transportForms: TransportNativePort } | null },
  family: true,
}));
vi.mock('./plannerBoundaryOwner', async (original) => ({
  ...(await original<typeof import('./plannerBoundaryOwner')>()),
  usePlannerBoundaryBinding: () => binding.value,
}));
vi.mock('./runtime', async (original) => ({
  ...(await original<typeof import('./runtime')>()),
  isFamilyFrontendActive: () => binding.family,
}));
const save = vi.fn(),
  closed = vi.fn(),
  rawSave = vi.fn(),
  refresh = vi.fn(),
  inspect = vi.fn();
let port: TransportNativePort,
  sessions: TransportNativeSession[],
  valid: boolean,
  conversion: Awaited<ReturnType<typeof conversionProtocolFixture>>['context']['original'] | null;
beforeEach(() => {
  valid = true;
  conversion = null;
  sessions = [];
  binding.family = true;
  for (const fn of [save, closed, rawSave, refresh, inspect]) fn.mockReset();
  save.mockResolvedValue(buildReservation());
  refresh.mockResolvedValue(undefined);
  inspect.mockResolvedValue(null);
  port = {
    reset: vi.fn(),
    open: vi.fn(async () => {
      let ended = false;
      const s = {
        initial: transportFormDraft(conversion ? transportFixture() : richTransportFormDocument()),
        days: transportFormDays,
        conversion,
        current: () => valid && !ended,
        close: vi.fn(() => {
          ended = true;
        }),
        save,
        refresh,
        catalog: { search: vi.fn(async () => []), choose: vi.fn() },
        recovery: { inspect, export: vi.fn() },
      } as unknown as TransportNativeSession;
      sessions.push(s);
      return s;
    }),
  };
  binding.value = { owned: true, owner: { transportForms: port } };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const ready = () => screen.findByLabelText('Transport title');
const button = () => screen.getByRole('button', { name: 'Save transport' });
const open = (phone = false) =>
  render(<FamilyTransportEditor port={port} request={{ tripId: 21 }} phone={phone} onClose={closed} />);
it.each([false, true])('uses the actual %s shell and saves the complete form before closing', async (phone) => {
  open(phone);
  await ready();
  fireEvent.change(screen.getByLabelText('Booking notes'), { target: { value: 'Edited' } });
  fireEvent.click(button());
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[0][0].header.notes).toBe('Edited');
  expect(save.mock.calls[0][0].schedule.legs[0].departure.local_time).toBe('01:30:00.123456');
  expect(sessions[0].close).toHaveBeenCalled();
});
it('the desktop entrypoint bypasses every legacy save callback in a Family planner', async () => {
  render(
    <Routes>
      <Route
        path="/trips/:id"
        element={
          <TransportModal isOpen onClose={closed} onSave={rawSave} reservation={null} days={[]} selectedDayId={null} />
        }
      />
    </Routes>,
    { initialEntries: ['/trips/21'] }
  );
  await ready();
  fireEvent.click(button());
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(port.open).toHaveBeenCalledWith(expect.objectContaining({ tripId: '21' }));
  expect(rawSave).not.toHaveBeenCalled();
});
it('the actual phone entrypoint uses the same port and clears its dialog state only after success', async () => {
  const p = {
    tripId: 21,
    showTransportModal: true,
    editingTransport: null,
    transportPrefill: null,
    transportModalAutomated: false,
    transitPrefill: null,
    setShowTransportModal: closed,
    setEditingTransport: vi.fn(),
    setTransportModalDayId: vi.fn(),
    setTransportModalAutomated: vi.fn(),
    setTransitPrefill: vi.fn(),
    handleSaveTransport: rawSave,
  } as unknown as TripPlanner;
  render(<MTransportFormSheet planner={p} onOpenExpense={vi.fn()} />);
  await ready();
  fireEvent.click(button());
  await waitFor(() => expect(closed).toHaveBeenCalledWith(false));
  expect(rawSave).not.toHaveBeenCalled();
});
it('a released Family owner cannot fall back to a legacy transport form', async () => {
  binding.value = { owned: true, owner: null };
  binding.family = false;
  render(<TransportModal isOpen onClose={closed} onSave={rawSave} reservation={null} days={[]} selectedDayId={null} />);
  await screen.findByText('Transport editing is not available in this planner session yet.');
  expect(screen.queryByLabelText('Transport title')).not.toBeInTheDocument();
  expect(rawSave).not.toHaveBeenCalled();
});
it('keeps validation errors editable without preparing a save', async () => {
  open();
  await ready();
  fireEvent.change(screen.getByLabelText('Transport title'), { target: { value: '' } });
  fireEvent.click(button());
  await screen.findByText('Check the transport fields, dates, sources and clock offsets.');
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Transport title')).toBeEnabled();
});
it('freezes an interrupted save and retries the exact same complete intent', async () => {
  save.mockRejectedValueOnce(new Error('Reply lost'));
  open();
  await ready();
  fireEvent.click(button());
  await screen.findByText('Reply lost');
  expect(screen.getByLabelText('Transport title')).toBeDisabled();
  expect(closed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry original transport save' }));
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
});
it('blocks saves while a destructive route decision is pending', async () => {
  open();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Add stop after 1' }));
  expect(button()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Keep current route' }));
  expect(button()).toBeEnabled();
});
it('closing the actual view retires its session before any late result can close another opening', async () => {
  let finish: (() => void) | undefined;
  save.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      })
  );
  const view = open();
  await ready();
  fireEvent.click(button());
  await waitFor(() => expect(save).toHaveBeenCalled());
  view.rerender(<FamilyTransportEditor port={port} request={{ tripId: 22 }} onClose={closed} />);
  await ready();
  await act(async () => finish?.());
  expect(closed).not.toHaveBeenCalled();
  expect(sessions[0].current()).toBe(false);
});
it('hides every private field when the original session ends', async () => {
  open();
  await ready();
  await act(async () => {
    valid = false;
    invalidateOfflineSession();
  });
  expect(screen.queryByLabelText('Booking notes')).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('session ended');
});
it('StrictMode closes the retired asynchronous opening and retains only the current session', async () => {
  render(<FamilyTransportEditor port={port} request={{ tripId: 21 }} onClose={closed} />, { reactStrictMode: true });
  await ready();
  expect(port.open).toHaveBeenCalledTimes(2);
  expect(sessions[0].current()).toBe(false);
  fireEvent.click(button());
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
});
it('requires explicit original review and a resolution note for legacy conversion', async () => {
  conversion = (await conversionProtocolFixture()).context.original;
  open();
  await screen.findByRole('group', { name: 'Convert original transport' });
  expect(screen.queryByLabelText('Transport title')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Convert original booking' }));
  await screen.findByText(/explain the chosen clocks/);
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Why these clocks were chosen'), {
    target: { value: 'Dates will be agreed later' },
  });
  fireEvent.click(screen.getByLabelText('I reviewed the original booking and the chosen clocks.'));
  fireEvent.click(screen.getByRole('button', { name: 'Convert original booking' }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(save.mock.calls[0].slice(1)).toEqual(['Dates will be agreed later', true]);
});
