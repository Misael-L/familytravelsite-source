import 'fake-indexeddb/auto';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  createNativeLifecycleFixture,
  type NativeLifecycleFixture,
} from '../../../tests/helpers/bookingLifecycleNative';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { act, cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import api from '../../api/client';
import { useReservationCard } from '../../components/Planner/bookings/useReservationCard';
import { useReservationDelete } from '../../components/Planner/bookings/useReservationDelete';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingLifecycleArchiveSnapshot } from './bookingLifecycleQueue';
import { createBookingLifecycleWorkspacePort } from './bookingLifecycleWorkspacePort';
import { FamilyBookingLifecycle, FamilyBookingLifecycleEntry } from './FamilyBookingLifecycle';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { FamilyPlannerControllerContext } from './plannerControllerContext';

const sdk = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: async () => ({ user_id: fixture.f.actor.userId, session_id: fixture.f.session }),
}));
let fixture: NativeLifecycleFixture;
const adapter = api.defaults.adapter,
  deleted = vi.fn(),
  beforeDelete = vi.fn(),
  onError = vi.fn();
function DesktopRemove() {
  const row = useTripStore((s) => s.reservations.find((r) => r.id === fixture.activeId));
  const actions = useReservationDelete(deleted, onError, beforeDelete);
  return row ? <button onClick={() => actions.requestDelete(row)}>Desktop remove booking</button> : null;
}
function PhoneRemove() {
  const row = useTripStore((s) => s.reservations.find((r) => r.id === fixture.activeId));
  return row ? <PhoneButton row={row} /> : null;
}
function PhoneButton({ row }: { row: NonNullable<ReturnType<typeof useTripStore.getState>['reservations'][number]> }) {
  const actions = useReservationCard(row, { settings: {}, toast: { error: onError }, t: (key) => key }, deleted);
  return <button onClick={actions.askDelete}>Phone remove booking</button>;
}
function Controls({ phone = false }: { phone?: boolean }) {
  const owner = currentPlannerBoundaryOwner();
  if (!owner) throw new Error('Installed planner boundary required');
  const publication = useSyncExternalStore(owner.subscribe, owner.get, owner.get);
  return (
    <FamilyPlannerControllerContext.Provider value={{ owner, publication, gov: {} as never }}>
      {phone ? <PhoneRemove /> : <DesktopRemove />}
      <FamilyBookingLifecycleEntry />
      <FamilyBookingLifecycle port={fixture.cohort.bookingLifecycle} />
    </FamilyPlannerControllerContext.Provider>
  );
}

const saves = () => sdk.rpc.mock.calls.filter(([name]) => name === 'save_family_booking_lifecycle_v1');
const reviews = () => sdk.rpc.mock.calls.filter(([name]) => name === 'review_family_booking_lifecycle_v1');
const snapshot = () => bookingLifecycleArchiveSnapshot(captureWriteSession());
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  fixture = await createNativeLifecycleFixture(sdk.rpc);
  deleted.mockReset();
  beforeDelete.mockReset();
  onError.mockReset();
});
afterEach(async () => {
  cleanup();
  fixture?.release();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
it.each(['desktop', 'phone'] as const)(
  'the real shared %s remove control confirms Trash and preserves linked data',
  async (layout) => {
    Object.defineProperty(window, 'innerWidth', { value: layout === 'phone' ? 390 : 1440, configurable: true });
    render(<Controls phone={layout === 'phone'} />);
    fireEvent.click(screen.getByRole('button', { name: `${layout === 'phone' ? 'Phone' : 'Desktop'} remove booking` }));
    await screen.findByRole('button', { name: 'Move to booking Trash' });
    expect(screen.getByText('1 expense · 1 linked file · 1 traveler link kept')).toBeDefined();
    expect(saves()).toHaveLength(0);
    expect(deleted).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Move to booking Trash' }));
    await waitFor(() => expect(fixture.active()).toHaveLength(0));
    await screen.findByText('The original booking decision is confirmed.');
    expect(useTripStore.getState().budgetItems).toEqual(fixture.budget);
    expect(useTripStore.getState().files).toEqual(fixture.files);
    expect(useTripStore.getState().familyBookingLifecycle?.retainedReservations).toHaveLength(2);
    expect(await screen.findByText(/Kept expense: Active linked cost/)).toBeDefined();
    expect(saves()).toHaveLength(1);
    expect(deleted).not.toHaveBeenCalled();
    if (layout === 'desktop') expect(beforeDelete).toHaveBeenCalledTimes(1);
  }
);
it('restores the original retained identity and keeps its linked expenses, files and travelers', async () => {
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Booking Trash & review' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Restore Preserved API booking' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Restore booking' }));
  await waitFor(() => expect(fixture.active().map((r) => r.id)).toContain(fixture.trashId));
  expect(useTripStore.getState().budgetItems).toEqual(fixture.budget);
  expect(useTripStore.getState().files).toEqual(fixture.files);
  expect(fixture.active().find((r) => r.id === fixture.trashId)?.travelers).toHaveLength(1);
});
it('a Propose-only user submits and explicitly withdraws the same original without changing published bookings', async () => {
  fixture.f.permission = 'propose';
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Propose moving to Trash' }));
  await screen.findByText(/Submitted for Family review/);
  expect(fixture.active()).toHaveLength(1);
  expect(saves()).toHaveLength(1);
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw my proposal…' }));
  expect(fixture.f.proposals).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm proposal withdrawal' }));
  await waitFor(() => expect(fixture.f.proposals).toHaveLength(0));
  await waitFor(async () => expect((await snapshot()).entries[0].state).toBe('cancelled'));
  expect(fixture.active()).toHaveLength(1);
  expect(saves()).toHaveLength(1);
});
it.each([true, false])('Family review accept=%s keeps its complete decision and note', async (accept) => {
  fixture.seedProposal();
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Booking Trash & review' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Review Trash proposal' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Family review note' }), {
    target: { value: '  Keep this exact decision  ' },
  });
  fireEvent.click(screen.getByRole('button', { name: accept ? 'Approve moving to Trash' : 'Reject proposal' }));
  await screen.findByText(accept ? 'The Family booking proposal was approved.' : 'The booking proposal was rejected.');
  expect(reviews()).toHaveLength(1);
  expect(reviews()[0][1].p_command).toMatchObject({ accept, note: '  Keep this exact decision  ' });
  expect(fixture.active()).toHaveLength(accept ? 0 : 1);
  expect(useTripStore.getState().budgetItems).toEqual(fixture.budget);
});
it('a lost reply retries the unchanged original and does not dispatch a second Trash', async () => {
  fixture.f.loseReply = true;
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move to booking Trash' }));
  await screen.findByRole('alert');
  const original = (await fixture.originalRows())[0];
  expect(original).toBeDefined();
  expect(fixture.active()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Retry original action' }));
  await waitFor(() => expect(fixture.active()).toHaveLength(0));
  expect(saves()).toHaveLength(1);
  expect((await snapshot()).entries[0].row).toEqual(original);
});
it('closing after a lost reply leaves its original for cold recovery', async () => {
  fixture.f.loseReply = true;
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move to booking Trash' }));
  await screen.findByRole('alert');
  const row = (await fixture.originalRows())[0];
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await expect(fixture.cohort.loadTrip(fixture.native)).rejects.toMatchObject({ code: 'planner_local_work' });
  expect((await fixture.originalRows())[0]).toEqual(row);
  const problem = currentPlannerBoundaryOwner()?.getProblem(),
    task = await problem?.taskRecovery?.inspect();
  expect(await task?.retry()).toBe('committed');
  await problem?.retry();
  expect(fixture.active()).toHaveLength(0);
  expect(saves()).toHaveLength(1);
  expect(useTripStore.getState().budgetItems).toEqual(fixture.budget);
});
it('active itinerary dependencies disable Trash before retaining or dispatching an operation', async () => {
  fixture.f.blocked = true;
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  expect(await screen.findByRole('button', { name: 'Move to booking Trash' })).toBeDisabled();
  expect(screen.getByText(/anchored to a current itinerary day/)).toBeDefined();
  expect(await fixture.originalRows()).toEqual([]);
  expect(saves()).toHaveLength(0);
});
it('offline keeps the dialog but disables its controls without queuing a new action', async () => {
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  const button = await screen.findByRole('button', { name: 'Move to booking Trash' });
  act(() => setForcedOffline(true));
  expect(button).toBeDisabled();
  expect(await fixture.originalRows()).toEqual([]);
  expect(saves()).toHaveLength(0);
});
it.each(['source', 'person', 'private owner', 'disposal'] as const)(
  'a changed %s retires the open dialog before dispatch',
  async (kind) => {
    const page = render(<Controls />);
    fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
    await screen.findByRole('button', { name: 'Move to booking Trash' });
    act(() => {
      if (kind === 'source') fixture.f.source = 'https://other.fixture.invalid';
      if (kind === 'person') fixture.f.actor = { ...fixture.f.actor, personId: fixture.f.actor.userId };
      if (kind === 'private owner') invalidateOfflineSession();
      if (kind === 'disposal') fixture.cohort.bookingLifecycle.reset();
    });
    page.rerender(<Controls />);
    expect(screen.queryByRole('button', { name: 'Move to booking Trash' })).toBeNull();
    expect(saves()).toHaveLength(0);
  }
);

it('server admission remains required unless this owned UI candidate explicitly opts out', async () => {
  const port = createBookingLifecycleWorkspacePort(fixture.repo, async () => {}, {
    qualified: true,
    source: () => fixture.f.source,
  });
  const session = await port.open(fixture.native),
    form = await session.prepare(fixture.activeId, 'trash');
  expect(() => form.submit('direct')).toThrow('not admitted');
  expect(await fixture.originalRows()).toEqual([]);
  expect(saves()).toHaveLength(0);
  form.close();
  session.close();
  port.reset();
});
it('duplicate submissions coalesce around one retained original and one server dispatch', async () => {
  const session = await fixture.cohort.bookingLifecycle.open(fixture.native);
  const form = await session.prepare(fixture.activeId, 'trash');
  const first = form.submit('direct'),
    duplicate = form.submit('direct');
  expect(duplicate).toBe(first);
  await first;
  expect(saves()).toHaveLength(1);
  expect((await snapshot()).entries).toHaveLength(1);
  form.close();
  session.close();
});
it('a lost review reply preserves its decision and note and rejects changed replay', async () => {
  const q = fixture.seedProposal(),
    session = await fixture.cohort.bookingLifecycle.open(fixture.native);
  const data = await session.read(),
    form = await session.review(data, q.id);
  fixture.f.loseReply = true;
  await expect(form.submit({ accept: true, note: 'Original note' })).rejects.toThrow('lost');
  const row = (await fixture.originalRows())[0];
  expect(() => form.submit({ accept: false, note: 'Changed note' })).toThrow('unchanged');
  expect((await fixture.originalRows())[0]).toEqual(row);
  await form.retry();
  expect(reviews()).toHaveLength(1);
  expect((await snapshot()).entries[0].row).toEqual(row);
  form.close();
  session.close();
});
it('a refresh failure after confirmation retries only the confirmed original outcome', async () => {
  const session = await fixture.cohort.bookingLifecycle.open(fixture.native),
    form = await session.prepare(fixture.activeId, 'trash');
  fixture.f.failRead = true;
  await expect(form.submit('direct')).rejects.toThrow();
  expect(await fixture.originalRows()).toEqual([]);
  expect((await snapshot()).entries[0].proof).toMatchObject({ status: 'committed' });
  fixture.f.failRead = false;
  await form.retry();
  expect(saves()).toHaveLength(1);
  expect(fixture.active()).toHaveLength(0);
  form.close();
  session.close();
});
it('a sign-in change after opening cannot submit the old observed action', async () => {
  const session = await fixture.cohort.bookingLifecycle.open(fixture.native),
    form = await session.prepare(fixture.activeId, 'trash');
  fixture.f.session = crypto.randomUUID();
  await expect(form.submit('direct')).rejects.toThrow('sign-in');
  expect(await fixture.originalRows()).toEqual([]);
  expect(saves()).toHaveLength(0);
  form.close();
  session.close();
});
it('mutating a served proposal descriptor is refused before any review request', async () => {
  const q = fixture.seedProposal(),
    session = await fixture.cohort.bookingLifecycle.open(fixture.native),
    data = await session.read();
  data.proposals[0].command_sha256 = 'e'.repeat(64);
  sdk.rpc.mockClear();
  await expect(session.review(data, q.id)).rejects.toThrow('original lifecycle proposal');
  expect(sdk.rpc).not.toHaveBeenCalled();
  expect(await fixture.originalRows()).toEqual([]);
  session.close();
});
it('a changed review permission is checked against fresh booking context before retention', async () => {
  const q = fixture.seedProposal(),
    session = await fixture.cohort.bookingLifecycle.open(fixture.native),
    data = await session.read();
  fixture.f.permission = 'propose';
  await expect(session.review(data, q.id)).rejects.toThrow('Direct Family review permission');
  expect(reviews()).toHaveLength(0);
  expect(await fixture.originalRows()).toEqual([]);
  session.close();
});
it('a superseded review reports that this attempt did not execute', async () => {
  const q = fixture.seedProposal(),
    session = await fixture.cohort.bookingLifecycle.open(fixture.native),
    data = await session.read();
  const form = await session.review(data, q.id);
  fixture.f.supersede = true;
  expect((await form.submit({ accept: true, note: null })).status).toBe('superseded');
  expect(reviews()).toHaveLength(0);
  expect((await snapshot()).entries[0].proof).toMatchObject({ status: 'superseded', acknowledgement: null });
  form.close();
  session.close();
});
it('a blocked approval can still be rejected by an authorized reviewer', async () => {
  fixture.seedProposal();
  fixture.f.blocked = true;
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Booking Trash & review' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Review Trash proposal' }));
  expect(await screen.findByRole('button', { name: 'Approve moving to Trash' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reject proposal' })).not.toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Reject proposal' }));
  await screen.findByText('The booking proposal was rejected.');
  expect(fixture.active()).toHaveLength(1);
});
it('an initial queue-read failure offers a working retry without sending a mutation', async () => {
  let fail = true;
  fixture.f.beforeReply = async (name) => {
    if (name === 'get_family_booking_lifecycle_proposals_v1' && fail) {
      fail = false;
      throw new Error('Synthetic queue unavailable');
    }
  };
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Booking Trash & review' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Retry booking Trash' }));
  await screen.findByRole('button', { name: 'Restore Preserved API booking' });
  expect(saves()).toHaveLength(0);
  expect(reviews()).toHaveLength(0);
});
it('permission refusal keeps the original until a separately confirmed cancellation', async () => {
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  const confirm = await screen.findByRole('button', { name: 'Move to booking Trash' });
  fixture.f.permission = 'none';
  fireEvent.click(confirm);
  await screen.findByRole('alert');
  expect(await fixture.originalRows()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel original attempt…' }));
  expect(sdk.rpc.mock.calls.filter(([, args]) => args.p_cancel === true)).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm attempt cancellation' }));
  await waitFor(async () => expect((await snapshot()).entries[0].state).toBe('cancelled'));
  expect(fixture.active()).toHaveLength(1);
});
it('cancelling after a lost committed reply confirms that change and never restores it implicitly', async () => {
  fixture.f.loseReply = true;
  render(<Controls />);
  fireEvent.click(screen.getByRole('button', { name: 'Desktop remove booking' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Move to booking Trash' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel original attempt…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm attempt cancellation' }));
  await waitFor(() => expect(fixture.active()).toHaveLength(0));
  expect(saves()).toHaveLength(1);
  expect((await snapshot()).entries[0].proof).toMatchObject({ status: 'committed' });
});
