import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fxReviewFixture } from '../../../tests/helpers/familyFxReview';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { FamilyFxExpenseReview } from './FamilyFxExpenseReview';
import { FxExpenseProposalDetails } from './FxExpenseProposalDetails';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:58071' }));
let f: ReturnType<typeof fxReviewFixture>,
  fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  controller: FamilyPlannerController;
let trip: number, people: { id: number; username: string }[];
const open = vi.fn();
const ui = () => (
  <FamilyPlannerControllerContext.Provider value={controller}>
    <FamilyFxExpenseReview tripId={trip} people={people} />
  </FamilyPlannerControllerContext.Provider>
);
async function panel(deletion = false) {
  fireEvent.click(screen.getByRole('button', { name: 'Expense proposals' }));
  fireEvent.click(
    await screen.findByRole('button', { name: deletion ? 'Remove expense proposal 2' : 'New expense proposal 1' })
  );
  await screen.findByRole('region', { name: 'Expense proposal details' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Approve proposal' })).toBeEnabled());
}
beforeEach(async () => {
  resetAllStores();
  activateFamilyFrontend();
  _resetNetworkMode();
  f = fxReviewFixture();
  fixture = await familyImportFixture({ ...importOwner, source: 'http://127.0.0.1:58071' });
  await fixture.repo.session();
  const views = await fixture.repo.views();
  trip = views.ids.register('trip', f.scope.trip_id);
  people = [{ id: views.ids.register('person', f.changes.access.payload.author_person_id), username: 'Alex' }];
  for (const [k, v] of Object.entries({
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  }))
    vi.stubEnv(k, v);
  open.mockReset().mockResolvedValue(f.workspace);
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: { trip: f.scope.trip_id, layer: 'published', ids: views.ids },
  } as unknown as FamilyPlannerController;
  useTripStore.setState({ trip: { id: trip } as never });
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  _resetNetworkMode();
});
it.each(['unqualified', 'unpublished', 'offline'])('does not open a workspace when %s', async (kind) => {
  if (kind === 'unqualified') vi.stubEnv('VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION', '');
  if (kind === 'unpublished') controller = { ...controller, publication: null };
  if (kind === 'offline') setForcedOffline(true);
  render(ui());
  const entry = screen.queryByRole('button', { name: 'Expense proposals' });
  if (entry) {
    expect(entry).toBeDisabled();
    fireEvent.click(entry);
  }
  expect(open).not.toHaveBeenCalled();
});
it.each([false, true])('shows precise human-readable review details, deletion=%s', async (deletion) => {
  render(ui());
  await panel(deletion);
  const details = screen.getByRole('region', { name: 'Expense proposal details' });
  expect(details).toHaveTextContent('Exact original');
  expect(details).toHaveTextContent('10.01 EUR');
  expect(details).toHaveTextContent(deletion ? '1 EUR = 1.25000000 USD' : '1 EUR = 1.25 USD');
  expect(within(details).getByRole('region', { name: 'Proposed payers' })).toHaveTextContent('Alex: 10.01 EUR');
  expect(within(details).getByRole('region', { name: 'Proposed shares' })).toHaveTextContent(
    deletion ? 'Alex: 10.01 EUR' : 'Alex: Equal share'
  );
  expect(details).toHaveTextContent('0 retained receipts');
  for (const value of [f.scope.user_id, f.scope.session_id, f.changes.access.payload.command_sha256])
    expect(details).not.toHaveTextContent(value);
  if (deletion) expect(details).toHaveTextContent('original receipt files stay available');
});
it.each(
  [false, true].flatMap((deletion) =>
    ['approved', 'rejected'].map((label) => ({ deletion, label: label as 'approved' | 'rejected' }))
  )
)('shows a verified $label result for deletion=$deletion and cannot dispatch again', async ({ deletion, label }) => {
  f = fxReviewFixture(label);
  open.mockResolvedValue(f.workspace);
  render(ui());
  await panel(deletion);
  const port = deletion ? f.removals.port : f.changes.port;
  fireEvent.click(screen.getByRole('button', { name: label === 'approved' ? 'Approve proposal' : 'Reject proposal' }));
  await screen.findByText(`Expense proposal ${label}. Current expenses have been refreshed.`);
  expect(port.command).toHaveBeenCalledOnce();
  expect(port.command.mock.calls[0][1]).toBe('submit');
  for (const name of ['Approve proposal', 'Reject proposal', 'Reload proposals'])
    expect(screen.getByRole('button', { name })).toBeDisabled();
});
it('holds a lost reply without resending and leaves explicit Trip recovery after closing', async () => {
  f.changes.port.command.mockRejectedValue(Error('Lost review reply'));
  render(ui());
  await panel();
  fireEvent.change(screen.getByLabelText('Decision note (optional)'), { target: { value: 'Approve exact amount' } });
  const button = screen.getByRole('button', { name: 'Approve proposal' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The review could not finish. Saved requests are preserved.'
  );
  expect(screen.getByText(/check Trip recovery before/)).toBeInTheDocument();
  expect(f.changes.port.prepare).toHaveBeenCalledOnce();
  expect(f.changes.port.command).toHaveBeenCalledOnce();
  expect(f.changes.port.command.mock.calls[0][0].command.note).toBe('Approve exact amount');
  expect(screen.getByLabelText('Decision note (optional)')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /^Close$/ }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it.each(['permission', 'admission', 'resolved', 'utf8', 'offline'])('prevents %s from dispatching', async (kind) => {
  if (kind === 'permission') f.changes.access.payload.can_review = false;
  if (kind === 'admission') f.changes.access.admission.commands = false;
  if (kind === 'resolved') f.changes.access.payload.resolution = 'approved';
  render(ui());
  fireEvent.click(screen.getByRole('button', { name: 'Expense proposals' }));
  fireEvent.click(await screen.findByRole('button', { name: 'New expense proposal 1' }));
  await screen.findByRole('region', { name: 'Expense proposal details' });
  if (kind === 'utf8')
    fireEvent.change(screen.getByLabelText('Decision note (optional)'), { target: { value: '😀'.repeat(5001) } });
  if (kind === 'offline') act(() => setForcedOffline(true));
  expect(screen.getByRole('button', { name: 'Approve proposal' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Approve proposal' }));
  expect(f.changes.port.prepare).not.toHaveBeenCalled();
});
it.each(['unmount', 'private-end', 'owner'] as const)('retires late decisions after %s', async (kind) => {
  let finish: (v: any) => void = () => {};
  f.changes.port.command.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(ui());
  await panel();
  fireEvent.click(screen.getByRole('button', { name: 'Approve proposal' }));
  await waitFor(() => expect(f.changes.port.command).toHaveBeenCalledOnce());
  if (kind === 'unmount') view.unmount();
  else if (kind === 'private-end') act(() => notifyPrivateSessionEnd());
  else {
    controller = { ...controller, owner: { ...controller.owner } as never };
    view.rerender(ui());
  }
  await act(async () => finish({ status: 'unknown' }));
  expect(screen.queryByText(/proposal approved/)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Expense proposal details' })).not.toBeInTheDocument();
  expect(f.close).toHaveBeenCalled();
});
it('keeps its workspace alive during its own publication pause', async () => {
  let finish: (v: any) => void = () => {};
  f.changes.port.command.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(ui());
  await panel();
  fireEvent.click(screen.getByRole('button', { name: 'Approve proposal' }));
  await waitFor(() => expect(f.changes.port.command).toHaveBeenCalledOnce());
  controller = { ...controller, publication: null };
  view.rerender(ui());
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(f.close).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /^Close$/ })).toBeDisabled();
  await act(async () => finish({ status: 'unknown' }));
  expect(screen.getByText(/Decision not confirmed/)).toBeInTheDocument();
});
it('closes a late workspace without issuing private reads', async () => {
  let finish: (v: any) => void = () => {};
  open.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(ui());
  fireEvent.click(screen.getByRole('button', { name: 'Expense proposals' }));
  await waitFor(() => expect(open).toHaveBeenCalledOnce());
  view.unmount();
  await act(async () => finish(f.workspace));
  expect(f.close).toHaveBeenCalled();
  expect(f.changes.port.list).not.toHaveBeenCalled();
  expect(f.removals.port.list).not.toHaveBeenCalled();
});
it('preserves large decimals and consistent former-traveler labels across allocations', () => {
  const p = structuredClone(f.changes.access.payload),
    author = p.author_person_id;
  p.original_business.context.desired.total = '9007199254740993.01';
  p.original_business.context.desired.items = [
    { id: crypto.randomUUID(), name: 'Ticket', amount: '9007199254740993.01', person_ids: [author] },
  ];
  render(<FxExpenseProposalDetails proposal={p} names={new Map()} />);
  expect(screen.getByRole('region', { name: 'Expense proposal details' })).toHaveTextContent('9007199254740993.01 EUR');
  for (const label of ['Proposed payers', 'Proposed shares', 'Proposed receipt items'])
    expect(screen.getByRole('region', { name: label })).toHaveTextContent('Traveler no longer in this Trip (1)');
});

it('a blocked controlled entry cannot open a workspace or notify its owner', () => {
  const onOpen = vi.fn();
  render(
    <FamilyPlannerControllerContext.Provider value={controller}>
      <FamilyFxExpenseReview
        tripId={trip}
        people={people}
        entry={{ open: false, blocked: true, onOpen, onClose: vi.fn() }}
      />
    </FamilyPlannerControllerContext.Provider>
  );
  const button = screen.getByRole('button', { name: 'Expense proposals' });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(onOpen).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

it.each([
  [
    'es',
    'Propuestas de gastos',
    'Propuesta de nuevo gasto 1',
    'Detalles de la propuesta de gasto',
    'Aprobar propuesta',
  ],
  ['ar', 'مقترحات المصروفات', 'مقترح نفقة جديدة 1', 'تفاصيل مقترح النفقة', 'الموافقة على المقترح'],
])(
  'renders the actual %s catalogue and preserves isolated exact money',
  async (language, title, choice, details, approve) => {
    useSettingsStore.getState().setLanguageTransient(language);
    render(ui());
    fireEvent.click(await screen.findByRole('button', { name: title }));
    fireEvent.click(await screen.findByRole('button', { name: choice }));
    const detail = await screen.findByRole('region', { name: details });
    for (const value of within(detail).getAllByText('10.01 EUR', { exact: true })) {
      expect(value.tagName).toBe('BDI');
      expect(value).toHaveAttribute('dir', 'ltr');
    }
    await waitFor(() => expect(screen.getByRole('button', { name: approve })).toBeEnabled());
    expect(detail).not.toHaveTextContent(f.scope.user_id);
    expect(detail).not.toHaveTextContent(f.scope.session_id);
  }
);
it('localizes a pending decision result in the newly selected language without another request', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    command = f.changes.port.command.getMockImplementation()!;
  f.changes.port.command.mockImplementation(async (o, m) => {
    await gate;
    return command(o, m);
  });
  render(ui());
  await panel();
  fireEvent.click(screen.getByRole('button', { name: 'Approve proposal' }));
  await waitFor(() => expect(f.changes.port.command).toHaveBeenCalledOnce());
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByRole('button', { name: 'Aprobar propuesta' });
  await act(async () => release());
  await screen.findByText('Propuesta de gasto aprobada. Se actualizaron los gastos actuales.');
  expect(f.changes.port.command).toHaveBeenCalledOnce();
});
it('does not expose backend diagnostics when a decision is held', async () => {
  f.changes.port.command.mockRejectedValue(Error('private-account-and-session-diagnostic'));
  render(ui());
  await panel();
  fireEvent.click(screen.getByRole('button', { name: 'Approve proposal' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Saved requests are preserved');
  expect(document.body.textContent).not.toContain('private-account-and-session-diagnostic');
});
