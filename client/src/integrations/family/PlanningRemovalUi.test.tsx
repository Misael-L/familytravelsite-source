import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import base from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { costsReadFixture } from '../../../tests/helpers/exactCostsRead';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { planningRemovalUiModel } from '../../../tests/helpers/planningRemovalUi';
import { cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { FamilyCostsView } from '../../components/Budget/FamilyCostsView';
import { useTripStore } from '../../store/tripStore';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  model: ReturnType<typeof planningRemovalUiModel>,
  active: ReturnType<typeof costsReadFixture>,
  controller: FamilyPlannerController;
const legacy = vi.fn(),
  open = vi.fn();
const mount = () =>
  render(
    <FamilyPlannerControllerContext.Provider value={controller}>
      <FamilyCostsView tripId={active.id} />
    </FamilyPlannerControllerContext.Provider>
  );
async function setup(options: Parameters<typeof planningRemovalUiModel>[0] = {}) {
  model = planningRemovalUiModel(options);
  const s = model.baseline.snapshot.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: 'http://127.0.0.1:58071',
    native_user: 301510,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
  });
  const snapshot = parseSettlementSnapshot({
    ...base.cohorts.after_quick.snapshot,
    scope: s,
    trip_revision: model.baseline.snapshot.trip_revision,
    currency: { currency_code: 'USD', minor_unit: 2 },
    expenses: model.baseline.snapshot,
    payments: [],
    payment_count: 0,
  });
  const views = await fixture.repo.views(),
    trip = views.ids.register('trip', s.trip_id);
  const files = snapshot.expenses.receipts.map((receipt) => {
    const id = views.ids.register('file', receipt.file_id);
    return {
      id,
      trip_id: trip,
      filename: 'receipt.pdf',
      original_name: 'Original receipt.pdf',
      url: `/api/family/files/${id}/open`,
    };
  });
  active = costsReadFixture('after_quick', { raw: snapshot, files }, views);
  open.mockImplementation(async () => ({
    current: model.current,
    close: model.close,
    planningRemoval: { ...model.port, deleteForm: () => model.draft() },
    fx: {
      deletion: { observe: legacy },
      reviews: { list: async () => ({ payload: { proposals: [] } }) },
      deletionReviews: { list: async () => ({ payload: { proposals: [] } }) },
    },
  }));
  controller = {
    owner: { repository: fixture.repo, expenseWorkspace: { open } },
    publication: {
      trip: s.trip_id,
      layer: 'published',
      ids: active.views.ids,
      session: await fixture.repo.session(),
      current: () => true,
    },
  } as unknown as FamilyPlannerController;
  useTripStore.setState({
    familyCosts: active.publication,
    budgetItems: active.model.rows,
    files: active.files.map((file) => ({
      ...file,
      created_at: '2026-12-01T00:00:00.000Z',
      mime_type: file.mime_type ?? 'application/pdf',
      file_size: file.file_size ?? 12,
    })),
    trip: {
      id: active.id,
      family_uuid: s.trip_id,
      currency: 'USD',
      family_calendar: { trip_revision: snapshot.trip_revision },
    } as never,
  });
  return model;
}
beforeEach(() => {
  activateFamilyFrontend();
  resetAllStores();
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION: 'local-exact-v1',
    VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION: 'local-journal-v2',
    VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION: 'local-workspace-v2',
    VITE_FAMILY_COSTS_PLANNING_REMOVAL_QUALIFICATION: 'local-controls-v2',
  }))
    vi.stubEnv(k, v);
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await fixture?.close();
  vi.unstubAllEnvs();
});
async function removal() {
  mount();
  const name = model.baseline.entry.state.name;
  fireEvent.click(await screen.findByRole('button', { name: 'Remove ' + name }));
  await waitFor(() => expect(screen.queryByText('Opening expense removal…')).not.toBeInTheDocument());
  return screen.findByRole('dialog');
}
it('ordinary Costs removal shows saved planning counts and preserves the v2 original through review/confirm', async () => {
  await setup();
  const dialog = await removal(),
    planning = await within(dialog).findByRole('region', { name: 'Planning counts' });
  expect(within(planning).getByText('2')).toBeInTheDocument();
  expect(within(planning).getByText('3')).toBeInTheDocument();
  expect(model.attempts).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Review removal' }));
  await within(dialog).findByRole('button', { name: 'Remove expense' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove expense' }));
  await waitFor(() => expect(model.attempts).toHaveLength(1));
  expect(model.attempts[0]).toMatchObject({
    format: 'family.expense-fx-delete-intent.v2',
    command: {
      format: 'family.expense-fx-delete.v2',
      context: { planning: { desired: { person_count: 2, day_count: 3 } } },
    },
  });
  expect(legacy).not.toHaveBeenCalled();
});
it('propose-only removal retains the publication choice and has no legacy writer fallback', async () => {
  await setup({ proposeOnly: true });
  const dialog = await removal();
  await within(dialog).findByRole('region', { name: 'Planning counts' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Review removal' }));
  const send = await within(dialog).findByRole('button', { name: 'Submit removal proposal' });
  fireEvent.click(send);
  await waitFor(() => expect(model.attempts).toHaveLength(1));
  expect(model.attempts[0]).toMatchObject({ command: { publication: 'propose' } });
  expect(legacy).not.toHaveBeenCalled();
});
it('unknown removal remains held without another write', async () => {
  await setup({ unknown: true });
  const dialog = await removal();
  await within(dialog).findByRole('region', { name: 'Planning counts' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Review removal' }));
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Remove expense' }));
  await waitFor(() => expect(model.attempts).toHaveLength(1));
  expect(await within(dialog).findByText(/Removal not confirmed/i)).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Remove expense' })).not.toBeInTheDocument();
});
it('v2 proposal details keep planning, exact money and recorded FX visible before approval', async () => {
  await setup();
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Expense proposals' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Remove expense proposal 1' }));
  const planning = await within(dialog).findByRole('region', { name: 'Planning counts' });
  expect(within(planning).getByText('2')).toBeInTheDocument();
  expect(within(planning).getByText('3')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Approve proposal' }));
  await waitFor(() => expect(model.reviews).toHaveLength(1));
  expect(model.reviews[0]).toMatchObject({ args: { decision: 'approve' } });
  expect(legacy).not.toHaveBeenCalled();
});
it('authors can withdraw the observed v2 removal proposal without approving their own proposal', async () => {
  await setup({ author: true });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Expense proposals' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Remove expense proposal 1' }));
  const withdraw = await within(dialog).findByRole('button', { name: 'Withdraw proposal' });
  expect(within(dialog).getByRole('button', { name: 'Approve proposal' })).toBeDisabled();
  fireEvent.click(withdraw);
  await waitFor(() => expect(model.reviews).toHaveLength(1));
  expect(model.reviews[0]).toMatchObject({ args: { decision: 'withdraw' } });
});
it('a missing qualified port refuses instead of falling back to the old removal contract', async () => {
  await setup();
  open.mockResolvedValueOnce({
    current: model.current,
    close: model.close,
    planningRemoval: null,
    fx: { deletion: { observe: legacy } },
  });
  const dialog = await removal();
  expect(await within(dialog).findByRole('status')).toBeInTheDocument();
  expect(model.attempts).toHaveLength(0);
  expect(legacy).not.toHaveBeenCalled();
});
