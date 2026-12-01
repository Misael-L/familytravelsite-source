import 'fake-indexeddb/auto';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workspaceFixture } from '../../../tests/helpers/familyStayWorkspace';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { FamilyStayWorkspace } from './FamilyStayWorkspace';
import { stayOriginalIdentity } from './stayManagementProtocol';
import type { StayWorkspaceData, StayWorkspacePort, StayWorkspaceSession } from './stayWorkspacePort';
let data: StayWorkspaceData, session: StayWorkspaceSession, port: StayWorkspacePort, current: boolean;
const submit = vi.fn(),
  close = vi.fn(),
  prepare = vi.fn(),
  recover = vi.fn(),
  review = vi.fn();
const form = () => ({ close, admission: { direct: true, propose: true }, submit });
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  const f = workspaceFixture();
  data = { view: f.view, choices: f.choices, retained: [], problem: '' };
  current = true;
  submit.mockReset().mockImplementation(async () => ({ status: 'committed', data: structuredClone(data) }));
  close.mockReset();
  prepare.mockReset().mockImplementation(async () => form());
  review.mockReset().mockImplementation(async () => form());
  recover.mockReset().mockImplementation(async () => ({ status: 'cancelled', data }));
  session = {
    close: () => {
      current = false;
      close();
    },
    current: () => current,
    read: vi.fn(async () => data),
    refresh: vi.fn(async () => data),
    create: prepare,
    change: prepare,
    review,
    recover,
    page: vi.fn(async () => data),
  };
  port = { reset: vi.fn(), open: vi.fn(async () => session) };
});
afterEach(async () => {
  cleanup();
  await resetOfflineTestDatabase();
  vi.restoreAllMocks();
});
async function open() {
  render(<FamilyStayWorkspace port={port} tripId={1} />);
  fireEvent.click(screen.getByRole('button', { name: 'Lodgings · Trash · Family review' }));
  await screen.findByRole('button', { name: 'Add lodging' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add lodging' })).toBeEnabled());
}
const select = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
it('shows active stays, discoverable Trash, Family proposals and retained work together', async () => {
  await open();
  expect(screen.getByRole('dialog')).toBeVisible();
  for (const name of ['Active lodgings', 'Lodging Trash', 'Family lodging proposals', 'Retained lodging work'])
    expect(screen.getByRole('region', { name })).toBeVisible();
  expect(screen.getByText(/Day 1 – Day 3.*Dates not chosen/)).toBeVisible();
});
it('creates numbered stays with optional hotel facts kept separate', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Add lodging' }));
  select('Stay notes', 'Stay only');
  fireEvent.click(screen.getByLabelText('Create a hotel reservation with this stay'));
  select('Hotel reservation title', 'Hotel booking');
  select('Hotel reservation notes', 'Hotel only');
  select('Reservation start date', '2028-05-01');
  select('Reservation end date', '2028-05-02');
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(submit.mock.calls[0][0]).toMatchObject({
    stay: { dates: { kind: 'trip_days' }, notes: 'Stay only' },
    booking: { notes: 'Hotel only', dates: { start_date: '2028-05-01', end_date: '2028-05-02' } },
  });
});
it('sends an explicit Family proposal without pretending it is published', async () => {
  submit.mockImplementation(async () => ({ status: 'proposed', data }));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Add lodging' }));
  select('Save as', 'propose');
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Proposed for Family review. The published itinerary is unchanged.');
  expect(submit.mock.calls[0][0]).toHaveProperty('publication', 'propose');
});
it('edits a stay and explicitly unlinks its hotel without changing booking facts', async () => {
  const before = structuredClone(data.view.stays[0].booking);
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Manual lodging' }));
  select('Stay notes', 'New stay note');
  fireEvent.change(screen.getByLabelText(/^Linked hotel reservation/), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(submit.mock.calls[0][0]).toMatchObject({
    action: 'save',
    payload: { target: { notes: 'New stay note' }, booking: { kind: 'set', reservation_id: null } },
  });
  expect(data.view.stays[0].booking).toEqual(before);
});
it('requires confirmation for Trash and preserves the explicit keep-stop choice', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Move Manual lodging to Trash' }));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Keep its own arrival as an independent stop'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm move to Trash' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(submit.mock.calls[0][0]).toMatchObject({ action: 'trash', payload: { keep_stop: true } });
});
it('opens retained reversed spans for explicit correction rather than silently repairing them', async () => {
  const row = structuredClone(data.view.stays[0]),
    dates = row.calendar.dates;
  if (dates.kind !== 'trip_days') throw new Error('Expected numbered fixture');
  row.calendar.active = false;
  row.calendar.valid_order = false;
  row.calendar.dates = { ...dates, arrival: dates.departure, departure: dates.arrival };
  data.view.stays = [];
  data.view.trash.items = [{ state: row, deleted_at: '2026-11-30T12:00:00Z' }];
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Restore Manual lodging' }));
  expect(screen.getByRole('alert')).toHaveTextContent('retained day order changed');
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText(/Choose an arrival day/);
  expect(submit).not.toHaveBeenCalled();
  select('Arrival day', dates.arrival.id);
  select('Departure day', dates.departure.id);
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(submit.mock.calls[0][0]).toHaveProperty('action', 'restore');
});
it('freezes uncertain input and retries exactly the same original intent', async () => {
  submit.mockRejectedValueOnce(new Error('Response interrupted'));
  vi.mocked(session.read)
    .mockResolvedValueOnce(data)
    .mockResolvedValue({ ...data, choices: null, problem: 'Original work is unresolved' });
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Add lodging' }));
  select('Stay notes', 'Keep this original');
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Response interrupted');
  await waitFor(() => expect(session.read).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText('Stay notes')).toBeDisabled();
  expect(screen.getByLabelText('Stay notes')).toHaveValue('Keep this original');
  expect(screen.getByRole('button', { name: 'Retry original lodging save' })).toBeEnabled();
  const before = stayOriginalIdentity(submit.mock.calls[0][0]);
  fireEvent.click(screen.getByRole('button', { name: 'Retry original lodging save' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(stayOriginalIdentity(submit.mock.calls[1][0])).toBe(before);
  expect(prepare).toHaveBeenCalledTimes(1);
});
it('allows choosing Propose after a direct permission refusal before retention', async () => {
  prepare.mockImplementation(async () => ({ ...form(), admission: { direct: false, propose: true } }));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Add lodging' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText(/cannot publish this lodging directly/);
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Save as')).toBeEnabled();
  select('Save as', 'propose');
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(submit.mock.calls[0][0]).toHaveProperty('publication', 'propose');
});
it.each([true, false])('shows full independent proposal facts and retains the %s review decision', async (accept) => {
  const f = workspaceFixture().f;
  if (f.packet.kind !== 'create') throw new Error('Creation fixture');
  data.view.creation_proposals = [
    {
      id: crypto.randomUUID(),
      command_sha256: 'd'.repeat(64),
      author_person_id: f.scope.person_id,
      intent: { ...f.intent, publication: 'propose' },
      operation_id: f.packet.command.operation_id,
      status: 'proposed',
      resolution: null,
      can_review: true,
    },
  ];
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Review proposal' }));
  expect(screen.getByText(/Hotel dates: 2028-04-01/)).toBeVisible();
  select('Family review note', 'Family decision');
  fireEvent.click(
    screen.getByRole('button', { name: accept ? 'Approve full lodging proposal' : 'Reject full lodging proposal' })
  );
  await screen.findByText(
    accept
      ? 'The full lodging proposal was approved. The current planner is refreshed.'
      : 'The lodging proposal was rejected. The published itinerary is kept.'
  );
  expect(submit.mock.calls[0][0]).toEqual({ accept, note: 'Family decision' });
});
it('clears private values when the original account session ends', async () => {
  await open();
  await act(async () => {
    current = false;
    invalidateOfflineSession();
  });
  expect(screen.queryByText('Manual lodging')).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('session ended');
});
it('retires the session synchronously when the dialog is closed', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: /^(Close|common.close)$/ }));
  expect(current).toBe(false);
  expect(close).toHaveBeenCalled();
});
it('does not load a private late reply into a closed dialog', async () => {
  let resolve: ((s: StayWorkspaceSession) => void) | undefined;
  port.open = vi.fn(
    () =>
      new Promise<StayWorkspaceSession>((r) => {
        resolve = r;
      })
  );
  render(<FamilyStayWorkspace port={port} tripId={1} />);
  fireEvent.click(screen.getByRole('button', { name: 'Lodgings · Trash · Family review' }));
  await waitFor(() => expect(port.open).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: /^(Close|common.close)$/ }));
  await act(async () => resolve?.(session));
  expect(close).toHaveBeenCalled();
  expect(session.read).not.toHaveBeenCalled();
});
it('survives StrictMode effect replay with only the current session visible', async () => {
  let opened = 0;
  port.open = vi.fn(async () => (++opened === 1 ? { ...session, close: vi.fn() } : session));
  render(
    <StrictMode>
      <FamilyStayWorkspace port={port} tripId={1} />
    </StrictMode>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Lodgings · Trash · Family review' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add lodging' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Add lodging' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save lodging' }));
  await screen.findByText('Saved. The current planner is refreshed.');
  expect(submit).toHaveBeenCalledTimes(1);
});
