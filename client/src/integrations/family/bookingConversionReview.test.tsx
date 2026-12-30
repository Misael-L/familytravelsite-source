import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  bookingConversionReviewFixture,
  type ConversionReviewFixture,
} from '../../../tests/helpers/familyBookingConversionReview';
import raw from '../../../tests/helpers/fixtures/bookingConversionReviews.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import ReservationsPanel from '../../components/Planner/ReservationsPanel';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import MBookingsTab from '../../mobile/screens/trip/tabs/MBookingsTab';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingUnitReviewArchiveSnapshot } from './bookingUnitReviewQueue';
import { FamilyBookingReview } from './FamilyBookingReview';
import { createPlannerBookingUnitRecovery } from './plannerBookingUnitRecovery';
import { createPlannerBookingUnitReviewRecovery } from './plannerBookingUnitReviewRecovery';
import { FamilyPlannerControllerContext, type FamilyPlannerController } from './plannerControllerContext';
let f: ConversionReviewFixture, stop: () => void;
const adapter = api.defaults.adapter;
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => f.auth(),
}));
vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k, locale: 'en' }),
  translateApiError: (_t: unknown, e: Error) => e.message,
}));
beforeEach(async () => {
  cleanup();
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  f = await bookingConversionReviewFixture();
  stop = installFamilyCommandRetention();
});
afterEach(() => {
  cleanup();
  f.port.reset();
  stop();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});
const rows = () => offlineDb.mutationQueue.toArray();
async function opened() {
  render(<FamilyBookingReview port={f.port} tripId={f.native} />);
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  await screen.findAllByRole('button', { name: 'View full proposal' });
}
async function selected() {
  await opened();
  const item = screen.getByText(/Convert .+ to .+/).closest('li');
  if (!item) throw Error('Missing conversion proposal');
  fireEvent.click(within(item).getByRole('button', { name: 'View full proposal' }));
  await screen.findByRole('region', { name: 'Booking type conversion' });
}
it('shows the actual conversion direction, reason and explicit cleared venue alongside retained timing', async () => {
  await selected();
  const detail = screen.getByRole('region', { name: 'Complete booking proposal' });
  expect(detail).toHaveTextContent('The reservation is an event, not lodging');
  expect(screen.getByLabelText('Current booking type')).toHaveTextContent('hotel');
  expect(screen.getByLabelText('Proposed booking type')).toHaveTextContent('event');
  expect(screen.getByLabelText('Proposed conversion venue')).toHaveTextContent('Unlinked; Address not set');
  expect(screen.getByLabelText('Proposed timing')).toHaveTextContent('Keep the current dates and clocks');
  expect(detail).toHaveTextContent('Keep saved places unchanged');
  expect(detail).toHaveTextContent('Keep the existing stay and arrival');
  expect(detail).toHaveTextContent('Proposed travelers');
  expect(f.writes()).toHaveLength(0);
});
it.each([true, false])(
  'decides the whole conversion accept=%s through the exact v6 review/outcome path',
  async (accept) => {
    await selected();
    fireEvent.change(screen.getByRole('textbox', { name: 'Family review note' }), {
      target: { value: 'Exact conversion decision' },
    });
    fireEvent.click(screen.getByRole('button', { name: accept ? 'Approve full proposal' : 'Reject full proposal' }));
    await screen.findByText(
      accept ? 'The full booking proposal was approved.' : 'The full booking proposal was rejected.'
    );
    expect(f.writes()).toHaveLength(1);
    expect(f.writes()[0][0]).toBe('review_family_booking_unit_v6');
    expect(f.writes()[0][1].p_command).toMatchObject({
      accept,
      note: 'Exact conversion decision',
      proposal_id: f.original().id,
    });
    expect(await rows()).toEqual([]);
    expect(f.rpc.mock.calls.some(([n]) => n === 'get_family_booking_unit_review_outcome_v6')).toBe(true);
  }
);
it('keeps a mixed older proposal on its historical review generation', async () => {
  const session = await f.port.open(f.native),
    q = session.initial.proposals.find((q) => 'protocol' in q && q.protocol === 'family.booking-unit.v5');
  if (!q) throw Error('Missing older hotel');
  expect((await session.review(session.initial, q.id).submit({ accept: false, note: null })).status).toBe('rejected');
  expect(f.writes()[0][0]).toBe('review_family_booking_unit_v5');
  expect(f.rpc.mock.calls.some(([n]) => n === 'get_family_booking_unit_review_outcome_v2')).toBe(true);
});
it('locks the original decision and note after a lost reply and recovers without another review', async () => {
  f.state.loseReview = true;
  await selected();
  fireEvent.change(screen.getByRole('textbox', { name: 'Family review note' }), {
    target: { value: 'Keep this exact note' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Approve full proposal' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('textbox', { name: 'Family review note' })).toBeDisabled();
  expect((await rows())[0].schemaVersion).toBe(18);
  fireEvent.click(screen.getByRole('button', { name: 'Retry original review' }));
  await screen.findByText('The full booking proposal was approved.');
  expect(f.writes()).toHaveLength(1);
  expect((await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries[0].row.body).toMatchObject({
    format: 'family.booking-unit-review-intent.v6',
    command: { accept: true, note: 'Keep this exact note' },
  });
});
it('recovers a confirmed review after planner refresh failure without sending another decision', async () => {
  f.state.failRead = true;
  const s = await f.port.open(f.native),
    form = s.review(s.initial, f.original().id),
    decision = { accept: false, note: 'Retained rejection' };
  await expect(form.submit(decision)).rejects.toThrow('confirmed');
  f.state.failRead = false;
  expect((await form.submit(decision)).status).toBe('rejected');
  expect(f.writes()).toHaveLength(1);
});
it('refuses changed decision text after an uncertain dispatch', async () => {
  f.state.loseReview = true;
  const s = await f.port.open(f.native),
    form = s.review(s.initial, f.original().id);
  await expect(form.submit({ accept: true, note: 'First' })).rejects.toThrow();
  const row = (await rows())[0];
  await expect(form.submit({ accept: false, note: 'Replacement' })).rejects.toThrow('unchanged');
  expect((await rows())[0]).toEqual(row);
  expect(f.writes()).toHaveLength(1);
});
it('cold recovery settles a lost v6 review using the common recovery surface', async () => {
  f.state.loseReview = true;
  const s = await f.port.open(f.native);
  await expect(s.review(s.initial, f.original().id).submit({ accept: true, note: null })).rejects.toThrow();
  s.close();
  const recovery = createPlannerBookingUnitReviewRecovery(f.repo, f.view.scope.trip_id, {
    source: () => f.state.source,
    current: () => true,
  });
  const task = await recovery.inspect();
  expect(task.name).toBe('Original booking conversion review');
  expect(await task.check()).toBe('committed');
  expect(await rows()).toEqual([]);
  expect(f.writes()).toHaveLength(1);
});
it('a lost cancellation reply keeps the review pending until cold recovery verifies cancellation', async () => {
  f.state.failReview = true;
  f.state.loseCancel = true;
  const s = await f.port.open(f.native),
    form = s.review(s.initial, f.original().id);
  await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
  await expect(form.cancel()).rejects.toThrow();
  expect((await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries[0].state).toBe('pending');
  s.close();
  const recovery = createPlannerBookingUnitReviewRecovery(f.repo, f.view.scope.trip_id, {
      source: () => f.state.source,
      current: () => true,
    }),
    task = await recovery.inspect();
  expect(await task.retry()).toBe('cancelled');
  expect(f.view.proposals.some((q) => q.id === f.original().id)).toBe(true);
  expect(await rows()).toEqual([]);
});
it('the author can withdraw the exact v6 original without creating a review attempt', async () => {
  f.port.reset();
  f = await bookingConversionReviewFixture('author');
  const s = await f.port.open(f.native);
  expect((await s.withdraw(s.initial, f.original().id)).status).toBe('withdrawn');
  expect(f.writes()).toHaveLength(0);
  expect(await rows()).toEqual([]);
});
it('lost author withdrawal recovers the original conversion separately from review cancellation', async () => {
  f.port.reset();
  f = await bookingConversionReviewFixture('author');
  f.state.loseWithdraw = true;
  const s = await f.port.open(f.native);
  await expect(s.withdraw(s.initial, f.original().id)).rejects.toThrow();
  s.close();
  const recovery = createPlannerBookingUnitRecovery(f.repo, f.view.scope.trip_id, {
      source: () => f.state.source,
      current: () => true,
    }),
    task = await recovery.inspect();
  expect(task.name).toBe('Original booking conversion');
  expect(await task.retry()).toBe('cancelled');
  expect(f.writes()).toHaveLength(0);
});
it('a reviewer cannot withdraw a redacted author original', async () => {
  const s = await f.port.open(f.native);
  await expect(s.withdraw(s.initial, f.original().id)).rejects.toThrow('exact author');
  expect(await rows()).toEqual([]);
});
it('known source type changes disable approval while keeping rejection available', async () => {
  const current = f.view.current.find((c) => c.reservation_id === f.original().intent.reservation_id);
  if (!current?.state) throw Error('Missing current state');
  current.state.booking.record.type = 'other';
  await selected();
  expect(screen.getByRole('button', { name: 'Approve full proposal' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reject full proposal' })).not.toBeDisabled();
  expect(f.writes()).toHaveLength(0);
});
it('an altered displayed conversion cannot become a decision', async () => {
  const s = await f.port.open(f.native),
    q = s.initial.proposals.find((q) => 'conversion' in q.intent);
  if (!q || !('conversion' in q.intent)) throw Error('Missing conversion');
  q.intent.conversion.reason = 'Different intent';
  expect(() => s.review(s.initial, q.id)).toThrow('original proposal view');
  expect(await rows()).toEqual([]);
});
it.each(['offline', 'source', 'actor', 'signin', 'database', 'closed'] as const)(
  'fences %s before retaining a conversion review',
  async (kind) => {
    const s = await f.port.open(f.native),
      form = s.review(s.initial, f.original().id);
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'source') f.state.source = 'https://other.fixture.invalid';
    if (kind === 'actor') f.setActor({ ...f.actor(), personId: crypto.randomUUID() });
    if (kind === 'signin') f.state.sid = crypto.randomUUID();
    if (kind === 'database') invalidateOfflineSession();
    if (kind === 'closed') s.close();
    await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
    expect(f.writes()).toHaveLength(0);
    expect(await rows()).toEqual([]);
  }
);
it('temporary offline mode preserves an open review note', async () => {
  await selected();
  const field = screen.getByRole('textbox', { name: 'Family review note' });
  fireEvent.change(field, { target: { value: 'Keep while reconnecting' } });
  act(() => setForcedOffline(true));
  expect(field).toHaveValue('Keep while reconnecting');
  expect(field).toBeDisabled();
  act(() => setForcedOffline(false));
  expect(field).toHaveValue('Keep while reconnecting');
});

it.each(['desktop', 'phone'] as const)('%s booking tab renders the actual shared conversion details', async (shell) => {
  const controller = {
    owner: { bookingReview: f.port },
    publication: { trip: f.view.scope.trip_id, layer: 'published', current: () => true },
    gov: {},
  } as unknown as FamilyPlannerController;
  const ui =
    shell === 'desktop' ? (
      <ReservationsPanel
        tripId={f.native}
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
            t: (k: string) => k,
            reservations: [],
            days: [],
            tripId: f.native,
            tripMembers: [],
            TRANSPORT_TYPES: new Set(),
            can: () => false,
            handleDeleteReservation: vi.fn(),
          } as never
        }
        shell={{ bookingsCompact: false } as never}
      />
    );
  render(<FamilyPlannerControllerContext.Provider value={controller}>{ui}</FamilyPlannerControllerContext.Provider>);
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  await screen.findAllByRole('button', { name: 'View full proposal' });
  const item = screen.getByText(/Convert .+ to .+/).closest('li');
  if (!item) throw Error('Missing conversion entry');
  fireEvent.click(within(item).getByRole('button', { name: 'View full proposal' }));
  expect(await screen.findByRole('region', { name: 'Booking type conversion' })).toHaveTextContent(
    'The reservation is an event, not lodging'
  );
});
it('a later sign-in can cancel an unsent cold review but cannot dispatch it', async () => {
  f.state.failReview = true;
  const s = await f.port.open(f.native);
  await expect(
    s.review(s.initial, f.original().id).submit({ accept: true, note: 'Original session' })
  ).rejects.toThrow();
  s.close();
  f.state.sid = crypto.randomUUID();
  const recovery = createPlannerBookingUnitReviewRecovery(f.repo, f.view.scope.trip_id, {
      source: () => f.state.source,
      current: () => true,
    }),
    task = await recovery.inspect();
  expect(await task.check()).toBe('unknown');
  const attempts = f.writes().length;
  await expect(task.retry()).rejects.toThrow('sign-in');
  expect(f.writes()).toHaveLength(attempts);
  const cancellation = await task.creation.prepare();
  expect(await cancellation.cancel()).toBe('cancelled');
  expect(f.view.proposals.some((q) => q.id === f.original().id)).toBe(true);
});
it('lost committed review can be checked from a later sign-in', async () => {
  f.state.loseReview = true;
  const s = await f.port.open(f.native);
  await expect(s.review(s.initial, f.original().id).submit({ accept: true, note: null })).rejects.toThrow();
  s.close();
  f.state.sid = crypto.randomUUID();
  const recovery = createPlannerBookingUnitReviewRecovery(f.repo, f.view.scope.trip_id, {
      source: () => f.state.source,
      current: () => true,
    }),
    task = await recovery.inspect();
  expect(await task.check()).toBe('committed');
  expect(f.writes()).toHaveLength(1);
  expect(await rows()).toEqual([]);
});
it('view permission does not expose conversion decision controls', async () => {
  const q = f.view.proposals.find((q) => q.id === f.original().id);
  if (!q) throw Error('Missing proposal');
  q.can_review = false;
  await selected();
  expect(screen.queryByRole('button', { name: 'Approve full proposal' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reject full proposal' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Booking type conversion' })).toBeVisible();
  expect(await rows()).toEqual([]);
});
it('a missing current booking can be rejected without offering conversion approval', async () => {
  f.view.current.forEach((c) => {
    c.state = null;
  });
  await selected();
  expect(screen.getByRole('button', { name: 'Approve full proposal' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reject full proposal' })).not.toBeDisabled();
});
it('wrong review generations refuse without a fallback request', async () => {
  f.rpc.mockResolvedValueOnce({ ...f.view, format: 'family.booking-unit-review-view.v5' });
  await expect(f.port.open(f.native)).rejects.toThrow();
  expect(f.rpc).toHaveBeenCalledTimes(1);
});

it('renders every actual outbound conversion choice including clock replacement and independent stay preservation', async () => {
  f.port.reset();
  f = await bookingConversionReviewFixture('reviewer', raw.outbound.reviewer);
  await selected();
  expect(screen.getByLabelText('Proposed timing')).toHaveTextContent('09:30:01.654321');
  expect(screen.getByText(/Reason for replacing legacy timing:/)).toHaveTextContent(
    'Family chose this explicit confirmed time'
  );
  const companions = screen.getByRole('region', { name: 'Hotel companions for review' });
  expect(companions).toHaveTextContent('Unlink this booking from its stay; keep the stay details and arrival');
  expect(companions).toHaveTextContent('Independent stay guidance');
  expect(companions).toHaveTextContent('15:00:59');
  expect(companions).toHaveTextContent('(next day)');
  expect(screen.getByLabelText('Proposed Notes')).toHaveTextContent('Independent revised booking note');
});
it('renders every actual inbound manual lodging, stay, arrival and coordinate choice', async () => {
  f.port.reset();
  f = await bookingConversionReviewFixture('reviewer', raw.inbound.reviewer);
  await selected();
  expect(screen.getByLabelText('Proposed conversion venue')).toHaveTextContent(
    'Reviewed new lodging (new saved lodging); Independent reservation address'
  );
  expect(screen.getByLabelText('Proposed conversion visit')).toHaveTextContent('Unlinked');
  const companions = screen.getByRole('region', { name: 'Hotel companions for review' });
  expect(companions).toHaveTextContent('Create and link this stay');
  expect(companions).toHaveTextContent('Day 1 (date unchosen) → Day 3 (date unchosen)');
  expect(companions).toHaveTextContent('15:00:59');
  expect(companions).toHaveTextContent('11:00:13');
  expect(companions).toHaveTextContent('America/New_York');
  expect(companions).toHaveTextContent('Independent stay guidance');
  expect(companions).toHaveTextContent('ensure an arrival stop');
  expect(companions).toHaveTextContent('0.00000000, -73.12345678');
  expect(companions).toHaveTextContent('Saved lodging address');
});
it('renders actual shared-place overrides, explicit clears and all affected-reference counts', async () => {
  f.port.reset();
  f = await bookingConversionReviewFixture('reviewer', raw.shared.reviewer);
  await selected();
  const place = screen.getByLabelText('Shared lodging change');
  expect(place).toHaveTextContent('Reviewed shared lodging name');
  expect(place).toHaveTextContent('Clear override; use inherited value where available');
  expect(place).toHaveTextContent('Acknowledged affected references:');
  expect(place).toHaveTextContent('active stays');
  expect(place).toHaveTextContent('active visits');
  expect(place).toHaveTextContent('bookings');
  expect(place).toHaveTextContent('retained stays');
  expect(place).toHaveTextContent('retained visits');
});
it('reopens a lost v6 review as retained work without needing its removed proposal', async () => {
  f.state.loseReview = true;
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
  expect(f.writes()).toHaveLength(1);
});
it.each(['outbound', 'inbound', 'shared', 'mixed', 'cancel_review', 'withdraw', 'authority'] as const)(
  'validates actual redacted and author-owned %s review views',
  (name) => {
    const packet = raw[name];
    expect(bookingReviewWorkspaceView.parse(packet.reviewer)).toEqual(packet.reviewer);
    expect(bookingReviewWorkspaceView.parse(packet.author)).toEqual(packet.author);
    const own = packet.author.proposals.find((q) => q.id === packet.proposal_id);
    expect(own?.own_original).toEqual(packet.command);
    expect(packet.reviewer.proposals.find((q) => q.id === packet.proposal_id)?.own_original).toBeNull();
  }
);
