import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  bookingReviewWorkspaceFixture,
  type BookingReviewFixture,
} from '../../../tests/helpers/familyBookingReviewWorkspace';
import raw from '../../../tests/helpers/fixtures/bookingReviewWorkspace.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import ReservationsPanel from '../../components/Planner/ReservationsPanel';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import MBookingsTab from '../../mobile/screens/trip/tabs/MBookingsTab';
import { setAuthed } from '../../sync/authGate';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { FamilyBookingReview } from './FamilyBookingReview';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { createBookingReviewWorkspacePort } from './bookingReviewWorkspacePort';
import { bookingUnitIntent } from './bookingUnitContract';
import { retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';

let fixture: BookingReviewFixture, stop: () => void;
const adapter = api.defaults.adapter;
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => fixture.auth(),
}));
vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
  translateApiError: (_t: unknown, e: Error) => e.message,
}));
vi.mock('../../mobile/components/MDancingTrek', () => ({ default: () => null }));
beforeEach(async () => {
  cleanup();
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  mutationQueue._resetFlushing();
  fixture = await bookingReviewWorkspaceFixture();
  stop = installFamilyCommandRetention();
});
afterEach(() => {
  cleanup();
  fixture.port.reset();
  stop();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});
const rows = () => offlineDb.mutationQueue.toArray();
async function opened() {
  render(<FamilyBookingReview port={fixture.port} tripId={fixture.native} />);
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  await screen.findByRole('button', { name: 'View full proposal' });
}
async function selected() {
  await opened();
  fireEvent.click(screen.getByRole('button', { name: 'View full proposal' }));
  await screen.findByRole('region', { name: 'Review full booking proposal' });
}
it('accepts owned real-service reviewer and author shapes', () => {
  expect(bookingReviewWorkspaceView.parse(raw.reviewer).proposals[0].own_original).toBeNull();
  expect(bookingReviewWorkspaceView.parse(raw.author).proposals[0].own_original).not.toBeNull();
});
it('refuses incomplete, duplicate, cross-Trip and wrongly attributed author originals', () => {
  const source = structuredClone(raw.author);
  for (const value of [
    { ...source, current: [] },
    { ...source, proposals: [...source.proposals, ...source.proposals] },
    { ...source, current: [{ ...source.current[0], reservation_id: crypto.randomUUID() }] },
    { ...source, scope: { ...source.scope, user_id: crypto.randomUUID() } },
    {
      ...source,
      proposals: [
        {
          ...source.proposals[0],
          own_original: {
            ...source.proposals[0].own_original,
            scope: { ...source.scope, person_id: crypto.randomUUID() },
          },
        },
      ],
    },
  ])
    expect(() => bookingReviewWorkspaceView.parse(value)).toThrow();
});
it('does not open an unqualified review port', async () => {
  await expect(createBookingReviewWorkspacePort(fixture.repo, fixture.refresh).open(fixture.native)).rejects.toThrow(
    'not admitted'
  );
  expect(fixture.rpc).not.toHaveBeenCalled();
});
it('normal startup requires backend review admission without sending a decision', async () => {
  const port = createBookingReviewWorkspacePort(fixture.repo, fixture.refresh, {
    qualified: true,
    requireNativeControls: true,
    source: () => fixture.state.source,
    auth: fixture.auth,
  });
  await expect(port.open(fixture.native)).rejects.toThrow('server has not admitted');
  expect(fixture.writes()).toEqual([]);
  expect(await rows()).toEqual([]);
  fixture.view.native_controls = true;
  const session = await port.open(fixture.native);
  session.close();
  expect(fixture.writes()).toEqual([]);
});
it('the current and submitted travelers remain separate and empty means Unassigned', async () => {
  await selected();
  expect(screen.getByRole('region', { name: 'Complete booking proposal' })).toHaveTextContent('Current travelers');
  expect(screen.getByText('Unassigned')).toBeVisible();
  expect(fixture.writes()).toHaveLength(0);
});
it.each([true, false])('shared UI accept=%s sends the whole proposal and note exactly once', async (accept) => {
  await selected();
  fireEvent.change(screen.getByRole('textbox', { name: 'Family review note' }), {
    target: { value: 'Exact Family decision' },
  });
  const button = screen.getByRole('button', { name: accept ? 'Approve full proposal' : 'Reject full proposal' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText(
    accept ? 'The full booking proposal was approved.' : 'The full booking proposal was rejected.'
  );
  expect(fixture.writes()).toHaveLength(1);
  expect(fixture.writes()[0][1].p_command).toMatchObject({
    accept,
    note: 'Exact Family decision',
    proposal_id: fixture.original().id,
  });
  expect(await rows()).toEqual([]);
});
it('lost review reply locks the original and retry does not dispatch again', async () => {
  fixture.state.loseReview = true;
  await selected();
  fireEvent.click(screen.getByRole('button', { name: 'Approve full proposal' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('textbox', { name: 'Family review note' })).toBeDisabled();
  expect(await rows()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry original review' }));
  await screen.findByText('The full booking proposal was approved.');
  expect(fixture.writes()).toHaveLength(1);
});
it('unchanged original retries can refresh a known decision after planner reload failure', async () => {
  fixture.state.failRead = true;
  const session = await fixture.port.open(fixture.native),
    form = session.review(session.initial, fixture.original().id),
    decision = { accept: false, note: 'Keep rejected' };
  await expect(form.submit(decision)).rejects.toThrow('confirmed');
  expect(fixture.writes()).toHaveLength(1);
  fixture.state.failRead = false;
  expect((await form.submit(decision)).status).toBe('rejected');
  expect(fixture.writes()).toHaveLength(1);
});
it('a changed retry decision cannot reuse the original review operation', async () => {
  fixture.state.loseReview = true;
  const session = await fixture.port.open(fixture.native),
    form = session.review(session.initial, fixture.original().id);
  await expect(form.submit({ accept: true, note: 'Original note' })).rejects.toThrow();
  await expect(form.submit({ accept: false, note: 'Changed' })).rejects.toThrow('unchanged');
  expect(fixture.writes()).toHaveLength(1);
});
it('permission changes refuse review but allow cancellation of the exact unknown attempt', async () => {
  await selected();
  fixture.state.permission = false;
  fireEvent.click(screen.getByRole('button', { name: 'Approve full proposal' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel original review…' }));
  expect(
    fixture.rpc.mock.calls.some(
      ([name, args]) => name === 'get_family_booking_unit_review_outcome_v2' && args.p_cancel === true
    )
  ).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm review cancellation' }));
  await screen.findByText(/This attempt did not decide its proposal/);
  expect(fixture.view.proposals).toHaveLength(1);
});
it('authors can inspect but cannot approve without current Direct authority', async () => {
  fixture.port.reset();
  fixture = await bookingReviewWorkspaceFixture('author');
  await selected();
  expect(screen.queryByRole('button', { name: 'Approve full proposal' })).toBeNull();
  expect(screen.getByText(/Approval and rejection require Family review permission/)).toBeVisible();
  expect(fixture.writes()).toHaveLength(0);
});
it('author withdrawal requires confirmation and keeps an exact original', async () => {
  fixture.port.reset();
  fixture = await bookingReviewWorkspaceFixture('author');
  await opened();
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw my proposal…' }));
  expect(fixture.rpc.mock.calls.filter(([name]) => name === 'get_family_booking_unit_outcome_v1')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Keep proposal' }));
  expect(fixture.rpc.mock.calls.filter(([name]) => name === 'get_family_booking_unit_outcome_v1')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw my proposal…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm proposal withdrawal' }));
  await screen.findByText('Your pending booking proposal was withdrawn.');
  expect(fixture.view.proposals).toEqual([]);
  expect(await rows()).toEqual([]);
});
it('a new author sign-in can withdraw the original without executing it', async () => {
  fixture.port.reset();
  fixture = await bookingReviewWorkspaceFixture('author');
  fixture.state.sid = crypto.randomUUID();
  const session = await fixture.port.open(fixture.native);
  expect((await session.withdraw(session.initial, fixture.original().id)).status).toBe('withdrawn');
  expect(fixture.writes()).toHaveLength(0);
});
it('lost withdrawal reply remains retained and an explicit retry settles the same original', async () => {
  fixture.port.reset();
  fixture = await bookingReviewWorkspaceFixture('author');
  const session = await fixture.port.open(fixture.native);
  fixture.state.loseWithdraw = true;
  await expect(session.withdraw(session.initial, fixture.original().id)).rejects.toThrow('reply lost');
  expect(await rows()).toHaveLength(1);
  expect((await session.withdraw(session.initial, fixture.original().id)).status).toBe('withdrawn');
  expect(fixture.writes()).toHaveLength(0);
});
it('a completed approval is never relabeled as a successful withdrawal', async () => {
  fixture.port.reset();
  fixture = await bookingReviewWorkspaceFixture('author');
  const session = await fixture.port.open(fixture.native);
  fixture.unit.set(fixture.original().operation_id, 'committed');
  fixture.view.proposals = [];
  fixture.view.current = [];
  expect((await session.withdraw(session.initial, fixture.original().id)).status).toBe('already_published');
  expect(fixture.view.proposals).toHaveLength(0);
});
it('a reviewer cannot borrow another author original for withdrawal', async () => {
  const session = await fixture.port.open(fixture.native);
  await expect(session.withdraw(session.initial, fixture.original().id)).rejects.toThrow('exact author');
  expect(await rows()).toEqual([]);
});
it('a copied or substituted view cannot open a review operation', async () => {
  const session = await fixture.port.open(fixture.native);
  expect(() => session.review(structuredClone(session.initial), fixture.original().id)).toThrow(
    'original proposal view'
  );
  expect(await rows()).toEqual([]);
});
it.each(['source', 'session', 'actor', 'offline', 'reset'] as const)(
  '%s retirement prevents an old review submission',
  async (change) => {
    const session = await fixture.port.open(fixture.native),
      form = session.review(session.initial, fixture.original().id);
    if (change === 'source') fixture.state.source = 'https://other.example.test';
    if (change === 'session') fixture.state.sid = crypto.randomUUID();
    if (change === 'actor') fixture.setActor({ ...fixture.actor(), personId: crypto.randomUUID() });
    if (change === 'offline') setForcedOffline(true);
    if (change === 'reset') fixture.port.reset();
    await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
    expect(fixture.writes()).toHaveLength(0);
  }
);
it('closing a form refuses submission without discarding another original', async () => {
  const session = await fixture.port.open(fixture.native),
    form = session.review(session.initial, fixture.original().id);
  form.close();
  await expect(form.submit({ accept: true, note: null })).rejects.toThrow('ended');
  expect(await rows()).toEqual([]);
});
it('retained review recovery remains reachable after closing and reopening the dialog', async () => {
  fixture.state.loseReview = true;
  await selected();
  fireEvent.click(screen.getByRole('button', { name: 'Approve full proposal' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Family booking proposals' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  await screen.findByRole('region', { name: 'family.recovery.title' });
  const inspect = await screen.findByRole('button', { name: 'Check original review result' });
  await waitFor(() => expect(inspect).toBeEnabled());
  fireEvent.click(inspect);
  await waitFor(async () => expect(await rows()).toEqual([]));
  expect(fixture.writes()).toHaveLength(1);
});
it('a retired local session cannot adopt a pending view response', async () => {
  const implementation = fixture.rpc.getMockImplementation();
  fixture.rpc.mockImplementationOnce(async (name, args) => {
    const value = await implementation(name, args);
    invalidateOfflineSession();
    return value;
  });
  await expect(fixture.port.open(fixture.native)).rejects.toThrow();
  expect(fixture.writes()).toHaveLength(0);
});
it.each(['desktop', 'phone'] as const)(
  '%s real booking tab exposes the shared proposal dialog through its qualified owner',
  async (shell) => {
    const controller = {
      owner: { bookingReview: fixture.port },
      publication: { trip: fixture.view.scope.trip_id, layer: 'published', current: () => true },
      gov: {},
    } as unknown as FamilyPlannerController;
    const screenUi =
      shell === 'desktop' ? (
        <ReservationsPanel
          tripId={fixture.native}
          reservations={[]}
          days={[]}
          assignments={{}}
          onAdd={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onNavigateToFiles={vi.fn()}
        />
      ) : (
        <MBookingsTab
          planner={
            {
              t: (key: string) => key,
              reservations: [],
              days: [],
              tripId: fixture.native,
              tripMembers: [],
              TRANSPORT_TYPES: new Set(),
              can: () => false,
              handleDeleteReservation: vi.fn(),
            } as never
          }
          shell={{ bookingsCompact: false } as never}
        />
      );
    render(
      <FamilyPlannerControllerContext.Provider value={controller}>{screenUi}</FamilyPlannerControllerContext.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
    await screen.findByRole('button', { name: 'View full proposal' });
  }
);

it('the same-device archived author original can be withdrawn without rebuilding it', async () => {
  fixture.port.reset();
  fixture = await bookingReviewWorkspaceFixture('author');
  const session = await fixture.port.open(fixture.native);
  const command = session.initial.proposals[0].own_original;
  const p = bookingUnitIntent.parse({
    format: 'family.booking-unit-intent.v1',
    source_url: fixture.state.source,
    command,
  });
  const row = await retainBookingUnit(captureWriteSession(), p, fixture.native);
  const recovery = await createBookingUnitRecovery(fixture.repo, row, {
    source: () => fixture.state.source,
    auth: fixture.auth,
  });
  expect((await recovery.check()).status).toBe('proposed');
  expect(await rows()).toEqual([]);
  expect((await session.withdraw(session.initial, fixture.original().id)).status).toBe('withdrawn');
  expect(fixture.writes()).toHaveLength(0);
});
it('the original port joins duplicate review submission and keeps its decision unchanged', async () => {
  const session = await fixture.port.open(fixture.native),
    form = session.review(session.initial, fixture.original().id),
    decision = { accept: true, note: 'Same complete decision' };
  const [a, b] = await Promise.all([form.submit(decision), form.submit(decision)]);
  expect(a.status).toBe('approved');
  expect(b.status).toBe('approved');
  expect(fixture.writes()).toHaveLength(1);
});
it('guest proposal travelers display by canonical Person identity without an Auth account', async () => {
  const id = crypto.randomUUID();
  fixture.view.roster.push({ person_id: id, display_name: 'Guest traveler', is_guest: true, active: true });
  fixture.view.proposals[0].intent.travelers.push(id);
  fixture.view.proposals[0].intent.travelers.sort();
  await selected();
  expect(screen.getByText('Guest traveler · Guest')).toBeVisible();
  expect(fixture.writes()).toHaveLength(0);
});

it('an in-place change to the displayed proposal cannot become a review command', async () => {
  const session = await fixture.port.open(fixture.native);
  session.initial.proposals[0].intent.booking.title = 'Altered displayed title';
  expect(() => session.review(session.initial, fixture.original().id)).toThrow('original proposal view');
  expect(await rows()).toEqual([]);
});

it('temporary offline mode keeps an open review and its note until reconnection', async () => {
  await selected();
  const field = screen.getByRole('textbox', { name: 'Family review note' });
  fireEvent.change(field, { target: { value: 'Keep this note offline' } });
  act(() => setForcedOffline(true));
  expect(field).toHaveValue('Keep this note offline');
  expect(field).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Approve full proposal' })).toBeDisabled();
  expect(fixture.writes()).toHaveLength(0);
  act(() => setForcedOffline(false));
  expect(field).toHaveValue('Keep this note offline');
  expect(field).not.toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Approve full proposal' }));
  await screen.findByText('The full booking proposal was approved.');
  expect(fixture.writes()[0][1].p_command).toMatchObject({ note: 'Keep this note offline' });
});
it('opening offline refuses the server read without ending an existing session', async () => {
  const session = await fixture.port.open(fixture.native);
  fixture.rpc.mockClear();
  setForcedOffline(true);
  expect(session.current()).toBe(true);
  await expect(session.read()).rejects.toThrow('Reconnect');
  expect(fixture.rpc).not.toHaveBeenCalled();
});

it('the review read refuses an array body before any server RPC', async () => {
  await expect(api.post(`/trips/${fixture.view.scope.trip_id}/family/booking-unit-review/view`, [])).rejects.toThrow(
    'complete booking review read'
  );
  expect(fixture.rpc).not.toHaveBeenCalled();
});

it('a dialog opened offline can load proposals after reconnecting without being closed', async () => {
  setForcedOffline(true);
  render(<FamilyBookingReview port={fixture.port} tripId={fixture.native} />);
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  await screen.findByRole('alert');
  expect(fixture.rpc).not.toHaveBeenCalled();
  act(() => setForcedOffline(false));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh proposals' }));
  await screen.findByRole('button', { name: 'View full proposal' });
});
