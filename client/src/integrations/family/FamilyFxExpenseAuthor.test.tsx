import 'fake-indexeddb/auto';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxSessionSqlFixture.json';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { parseRetainedExpenseFx } from './expenseFxOriginal';
import { FamilyFxExpenseAuthor } from './FamilyFxExpenseAuthor';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  controller: FamilyPlannerController,
  trip: number,
  selection: any,
  page: any,
  live: boolean;
const open = vi.fn(),
  list = vi.fn(),
  select = vi.fn(),
  inspect = vi.fn(),
  withdraw = vi.fn(),
  close = vi.fn();
function Entry() {
  const [opened, setOpen] = useState(false);
  return (
    <FamilyFxExpenseAuthor
      tripId={trip}
      entry={{ open: opened, blocked: false, onOpen: () => setOpen(true), onClose: () => setOpen(false) }}
    />
  );
}
const ui = () => (
  <FamilyPlannerControllerContext.Provider value={controller}>
    <Entry />
  </FamilyPlannerControllerContext.Provider>
);
async function panel() {
  fireEvent.click(screen.getByRole('button', { name: 'Your expense proposals' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Your proposal 1 · Waiting for review' }));
  await screen.findByRole('region', { name: 'Your original expense proposal' });
  return screen.getByRole('dialog', { name: 'Your expense proposals' });
}
beforeEach(async () => {
  resetAllStores();
  activateFamilyFrontend();
  _resetNetworkMode();
  live = true;
  const records: Record<string, any> = wire.records,
    command = records.save_approved_author_command,
    scope = command.scope;
  fixture = await familyImportFixture({ ...importOwner, source: 'http://127.0.0.1:58071' });
  await fixture.repo.session();
  const views = await fixture.repo.views();
  trip = views.ids.register('trip', scope.trip_id);
  useTripStore.setState({ trip: { id: trip } as never });
  const row = {
    proposal_id: records.save_approved_author_outcome.acknowledgement.proposal_id,
    recorded_at: '2026-12-07T12:00:00.000000Z',
    expense_id: command.expense_id,
    action: command.action,
    command_sha256: 'a'.repeat(64),
    resolution: null,
  };
  selection = {
    row,
    original: parseRetainedExpenseFx({
      format: 'family.expense-fx-intent.v1',
      source_url: 'http://127.0.0.1:58071',
      command,
    }),
  };
  page = {
    format: 'family.expense-fx-author-history.v1',
    current_scope: scope,
    items: [row],
    has_more: false,
    next_cursor: null,
  };
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_AUTHOR_RECOVERY_QUALIFICATION: 'local-author-v1',
  }))
    vi.stubEnv(k, v);
  list.mockReset().mockResolvedValue(page);
  select.mockReset().mockResolvedValue(selection);
  inspect.mockReset().mockResolvedValue({ status: 'proposed' });
  withdraw.mockReset().mockResolvedValue({ status: 'cancelled' });
  close.mockReset().mockImplementation(() => {
    live = false;
  });
  open
    .mockReset()
    .mockResolvedValue({ current: () => live, close, fx: { authorHistory: { list, select, inspect, withdraw } } });
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: { trip: scope.trip_id, layer: 'published', ids: views.ids, people: [] },
  } as unknown as FamilyPlannerController;
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it.each(['unqualified', 'offline', 'unpublished'])('refuses author history while %s', (kind) => {
  if (kind === 'unqualified') vi.stubEnv('VITE_FAMILY_EXPENSE_AUTHOR_RECOVERY_QUALIFICATION', '');
  if (kind === 'offline') setForcedOffline(true);
  if (kind === 'unpublished') controller = { ...controller, publication: null };
  render(ui());
  const b = screen.queryByRole('button', { name: 'Your expense proposals' });
  if (b) {
    expect(b).toBeDisabled();
    fireEvent.click(b);
  }
  expect(open).not.toHaveBeenCalled();
});
it('shows exact original amounts and no Auth identifiers; selection never dispatches', async () => {
  render(ui());
  const d = await panel();
  const details = within(d).getByRole('region', { name: 'Your original expense proposal' });
  expect(details).toHaveTextContent(selection.original.command.context.desired.total + ' EUR');
  expect(details).not.toHaveTextContent(selection.original.command.scope.session_id);
  expect(inspect).not.toHaveBeenCalled();
  expect(withdraw).not.toHaveBeenCalled();
});
it('requires explicit confirmation and reports the independently won approval', async () => {
  withdraw.mockResolvedValue({ status: 'committed' });
  render(ui());
  const d = await panel();
  fireEvent.click(within(d).getByRole('button', { name: 'Withdraw proposal' }));
  expect(withdraw).not.toHaveBeenCalled();
  expect(within(d).getByRole('region', { name: 'Withdraw this proposal?' })).toBeVisible();
  fireEvent.click(within(d).getByRole('button', { name: 'Confirm withdrawal' }));
  await waitFor(() => expect(withdraw).toHaveBeenCalledExactlyOnceWith(selection));
  await waitFor(() => expect(within(d).queryByRole('button', { name: 'Withdraw proposal' })).not.toBeInTheDocument());
  expect(within(d).getByRole('status')).toHaveTextContent('Approved');
  fireEvent.click(within(d).getByRole('button', { name: 'Your proposal 1 · Approved' }));
  await waitFor(() => expect(select).toHaveBeenCalledTimes(2));
  expect(within(d).queryByRole('button', { name: 'Withdraw proposal' })).not.toBeInTheDocument();
  expect(within(d).getByRole('status')).toHaveTextContent('Approved');
});
it('checks the saved original without withdrawing it', async () => {
  render(ui());
  const d = await panel();
  fireEvent.click(within(d).getByRole('button', { name: 'Check current status' }));
  await waitFor(() => expect(inspect).toHaveBeenCalledExactlyOnceWith(selection));
  expect(withdraw).not.toHaveBeenCalled();
});
it('paginates with the exact server cursor instead of offset or fabricated rows', async () => {
  page.has_more = true;
  page.next_cursor = { recorded_at: page.items[0].recorded_at, proposal_id: page.items[0].proposal_id };
  render(ui());
  fireEvent.click(screen.getByRole('button', { name: 'Your expense proposals' }));
  const more = await screen.findByRole('button', { name: 'Load more' });
  await waitFor(() => expect(more).toBeEnabled());
  list.mockResolvedValue({ ...page, has_more: false, next_cursor: null, items: [] });
  fireEvent.click(more);
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(page.next_cursor));
});
it('blocks repeat withdrawal and closure during an unknown outcome', async () => {
  let done!: (v: any) => void;
  withdraw.mockImplementation(
    () =>
      new Promise((r) => {
        done = r;
      })
  );
  render(ui());
  const d = await panel();
  fireEvent.click(within(d).getByRole('button', { name: 'Withdraw proposal' }));
  fireEvent.click(within(d).getByRole('button', { name: 'Confirm withdrawal' }));
  await waitFor(() => expect(withdraw).toHaveBeenCalledOnce());
  for (const b of within(d).getAllByRole('button', { name: 'Close' })) expect(b).toBeDisabled();
  await act(async () => done({ status: 'unknown' }));
  await within(d).findByText('Result not confirmed. Check the original request through Trip recovery.');
});
it('removes private details when the authenticated lifetime ends', async () => {
  render(ui());
  await panel();
  act(() => notifyPrivateSessionEnd());
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'Your original expense proposal' })).not.toBeInTheDocument()
  );
  expect(withdraw).not.toHaveBeenCalled();
});
