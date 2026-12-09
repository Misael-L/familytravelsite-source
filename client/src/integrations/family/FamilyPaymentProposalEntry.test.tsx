import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { costsReadFixture } from '../../../tests/helpers/exactCostsRead';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { paymentProposalModel } from '../../../tests/helpers/paymentProposalModel';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { FamilyCostsView } from '../../components/Budget/FamilyCostsView';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useTripStore } from '../../store/tripStore';
import { FamilyPaymentProposalEntry } from './FamilyPaymentProposalEntry';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
import { activateFamilyFrontend } from './runtime';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  m: ReturnType<typeof paymentProposalModel>,
  active: ReturnType<typeof costsReadFixture>,
  controller: FamilyPlannerController;
const closed = vi.fn(),
  open = vi.fn();
const wrap = (ui: React.ReactNode) => (
  <FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>
);
const mount = () => render(wrap(<FamilyPaymentProposalEntry tripId={active.id} onClose={closed} />));
async function configure(
  kind: 'payment' | 'settlement' = 'payment',
  options: Parameters<typeof paymentProposalModel>[1] = {}
) {
  if (fixture) await fixture.close();
  m = paymentProposalModel(kind, options);
  const s = m.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source: 'http://127.0.0.1:58071',
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
    native_user: 27518,
  });
  await fixture.repo.session();
  active = costsReadFixture('after_quick', { raw: m.snapshot }, await fixture.repo.views());
  open.mockImplementation(async () => ({ current: m.current, close: m.close, reviews: () => m.session() }));
  controller = {
    owner: { repository: fixture.repo, paymentWorkspace: { open } },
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
    files: [],
    trip: {
      id: active.id,
      family_uuid: s.trip_id,
      currency: 'USD',
      family_calendar: { trip_revision: m.snapshot.trip_revision },
    } as never,
  });
}
beforeEach(async () => {
  activateFamilyFrontend();
  resetAllStores();
  vi.clearAllMocks();
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  await configure();
});
afterEach(async () => {
  cleanup();
  await fixture.close();
  fixture = undefined as never;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
async function detail() {
  fireEvent.click(await screen.findByRole('button', { name: /proposal 1/ }));
  await screen.findByRole('region', { name: 'Proposal details' });
}
it.each(
  (['payment', 'settlement'] as const).flatMap((kind) =>
    (['approve', 'reject', 'withdraw'] as const).map((action) => ({ kind, action }))
  )
)('reviews then confirms $kind $action using one modeled decision', async ({ kind, action }) => {
  await configure(kind, { author: action === 'withdraw' });
  mount();
  await detail();
  expect(m.model().attempts).toHaveLength(0);
  if (action !== 'withdraw')
    fireEvent.change(screen.getByLabelText('Decision note'), { target: { value: 'Checked all saved amounts' } });
  fireEvent.click(
    screen.getByRole('button', {
      name: action === 'approve' ? 'Review approval' : action === 'reject' ? 'Review rejection' : 'Review withdrawal',
    })
  );
  const confirm = await screen.findByRole('button', {
    name: action === 'approve' ? 'Confirm approval' : action === 'reject' ? 'Confirm rejection' : 'Confirm withdrawal',
  });
  expect(m.model().attempts).toHaveLength(0);
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText(
    action === 'approve' ? 'Proposal approved.' : action === 'reject' ? 'Proposal rejected.' : 'Proposal withdrawn.'
  );
  expect(m.model().attempts).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull();
});
it('never offers self approval or rejection to the proposal author', async () => {
  await configure('payment', { author: true });
  mount();
  await detail();
  expect(screen.queryByRole('button', { name: 'Review approval' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Review rejection' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Review withdrawal' })).toBeTruthy();
  expect(screen.queryByLabelText('Decision note')).toBeNull();
});
it.each([{ status: 'unknown' as const }, { fail: true }])(
  'holds an uncertain decision without offering another confirmation',
  async (options) => {
    await configure('settlement', options);
    mount();
    await detail();
    fireEvent.click(screen.getByRole('button', { name: 'Review approval' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm approval' }));
    await screen.findByText(/Close this panel before starting another proposal decision/);
    expect(m.model().attempts).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Confirm approval' })).toBeNull();
  }
);
it.each(['cancelled', 'superseded'] as const)('reports a known %s without calling it approved', async (status) => {
  await configure('payment', { status });
  mount();
  await detail();
  fireEvent.click(screen.getByRole('button', { name: 'Review approval' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm approval' }));
  await screen.findByText(
    status === 'cancelled'
      ? 'The original decision was cancelled.'
      : 'The original decision was superseded. Reload proposals for the current result.'
  );
  expect(screen.queryByText('Proposal approved.')).toBeNull();
});
it('shows the checked decision note before confirmation and freezes editing', async () => {
  mount();
  await detail();
  fireEvent.change(screen.getByLabelText('Decision note'), { target: { value: 'Exact decision note' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review rejection' }));
  await screen.findByRole('button', { name: 'Confirm rejection' });
  expect(screen.getByText('Decision note: Exact decision note')).toBeTruthy();
  expect(screen.queryByLabelText('Decision note')).toBeNull();
});
it('private end retires a reviewed decision before confirmation', async () => {
  mount();
  await detail();
  fireEvent.click(screen.getByRole('button', { name: 'Review approval' }));
  const confirm = await screen.findByRole('button', { name: 'Confirm approval' });
  notifyPrivateSessionEnd();
  fireEvent.click(confirm);
  await screen.findByText('This proposal review ended. Reopen it in the current Trip.');
  expect(m.model().attempts).toHaveLength(0);
});
it('opens from actual Costs with direct authoring closed', async () => {
  render(wrap(<FamilyCostsView tripId={active.id} />));
  fireEvent.click(screen.getByRole('button', { name: 'Payment proposals' }));
  await screen.findByRole('button', { name: /proposal 1/ });
  expect(open).toHaveBeenCalledOnce();
});
it('keeps proposal controls absent without their separate qualification', () => {
  vi.stubEnv('VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION', '');
  render(wrap(<FamilyCostsView tripId={active.id} />));
  expect(screen.queryByRole('button', { name: 'Payment proposals' })).toBeNull();
  expect(open).not.toHaveBeenCalled();
});

it.each(['payment', 'settlement'] as const)('isolates exact %s money from RTL prose', async (kind) => {
  await configure(kind);
  act(() => useSettingsStore.getState().setLanguageTransient('ar'));
  mount();
  const entry = await screen.findByRole('button', { name: /1/ });
  fireEvent.click(entry);
  const region = await screen.findByRole('region', { name: 'تفاصيل المقترح' });
  const amounts = region.querySelectorAll('bdi[dir="ltr"]');
  expect(amounts.length).toBeGreaterThan(0);
  expect(region.textContent).not.toContain('costs.paymentReview.');
  expect(document.documentElement.dir).toBe('rtl');
});
it('relabels a completed decision after a language change without resending it', async () => {
  mount();
  await detail();
  fireEvent.click(screen.getByRole('button', { name: 'Review approval' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm approval' }));
  await screen.findByText('Proposal approved.');
  const reads = [...m.model().reads];
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('Propuesta aprobada.');
  expect(m.model().reads).toEqual(reads);
  expect(m.model().attempts).toHaveLength(1);
});
it('shows localized load failure without exposing backend diagnostics', async () => {
  open.mockRejectedValue(Error('Private transport diagnostic'));
  mount();
  await screen.findByText('Payment proposals could not load.');
  expect(screen.queryByText('Private transport diagnostic')).toBeNull();
});
it('localizes a held result while preserving one original decision', async () => {
  await configure('payment', { fail: true });
  mount();
  await detail();
  fireEvent.click(screen.getByRole('button', { name: 'Review approval' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm approval' }));
  await screen.findByText('The review could not finish. Saved requests are preserved.');
  expect(screen.queryByText('Modeled reply lost.')).toBeNull();
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  await screen.findByText('No se pudo completar la revisión. Las solicitudes guardadas se conservan.');
  expect(m.model().attempts).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Confirmar aprobación' })).toBeNull();
});
it('keeps confirm blocked until the checked decision finishes loading', async () => {
  let release!: () => void;
  const original = m.port.detail;
  m.port.detail = async (...args) => {
    await new Promise<void>((r) => {
      release = r;
    });
    return original(...args);
  };
  mount();
  fireEvent.click(await screen.findByRole('button', { name: /proposal 1/ }));
  await waitFor(() => expect(release).toBeTypeOf('function'));
  act(() => release());
  await screen.findByRole('region', { name: 'Proposal details' });
  fireEvent.click(screen.getByRole('button', { name: 'Review approval' }));
  await screen.findByText('Checking current proposal…');
  expect(screen.queryByRole('button', { name: 'Confirm approval' })).toBeNull();
  expect(m.model().attempts).toHaveLength(0);
  act(() => release());
  await screen.findByRole('button', { name: 'Confirm approval' });
  expect(m.model().attempts).toHaveLength(0);
});

it.each([
  ['New payment', 'Propuesta de nuevo pago 1'],
  ['Change payment', 'Propuesta de cambiar pago 1'],
  ['Remove payment', 'Propuesta de eliminar pago 1'],
  ['Settle all', 'Propuesta de liquidación total 1'],
  ['Settle transfer', 'Propuesta de transferencia 1'],
  ['toString', 'Propuesta 1'],
])('localizes list hint %s as a complete template', async (label, translated) => {
  m.row.label = label;
  act(() => useSettingsStore.getState().setLanguageTransient('es'));
  mount();
  await screen.findByRole('button', { name: new RegExp(translated) });
  expect(m.model().attempts).toHaveLength(0);
});
