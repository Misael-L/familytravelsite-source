import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/hotelBookingForms.json';
import {
  hotelBookingWebsiteFixture,
  type HotelBookingWebsiteFixture,
} from '../../../tests/helpers/hotelBookingWebsite';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { ReservationModal } from '../../components/Planner/ReservationModal';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MReservationSheet from '../../mobile/screens/trip/sheets/MReservationSheet';
import { installPlannerBookingPort, type PlannerBookingSession } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { bookingUnitReviewArchiveSnapshot, parseBookingUnitReviewRow } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { bookingUnitOriginal } from './bookingUnitVersions';
import { hotelLocationContext } from './hotelLocationUnitContract';
import { usePlannerBookingForm } from './usePlannerBookingForm';
let f: HotelBookingWebsiteFixture;
const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  closed = vi.fn(),
  legacy = vi.fn(async () => undefined);
vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
  translateApiError: (_: unknown, e: Error) => e.message,
}));
vi.mock('../../components/shared/Toast', () => ({ useToast: () => toast }));
vi.mock('react-router', async (original) => ({
  ...(await original<typeof import('react-router')>()),
  useParams: () => ({ id: String(f?.native) }),
}));
vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => f.auth(),
}));
beforeEach(async () => {
  installTestLocks();
  cleanup();
  resetAllStores();
  _resetNetworkMode();
  await resetOfflineTestDatabase();
  setAuthed(true);
  installFamilyCommandRetention();
  vi.clearAllMocks();
  f = await hotelBookingWebsiteFixture();
});
afterEach(async () => {
  cleanup();
  f?.release();
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});
const rows = () => captureWriteSession().db.mutationQueue.toArray();
it('opens the complete original hotel and retains one v5 operation before dispatch', async () => {
  const form = await f.open();
  expect(form.unit.hotel).toEqual(f.c);
  await form.unit.save({ ...f.data(), notes: 'Own hotel note' }, [], f.selected());
  const p = [...f.originals.values()][0];
  expect(p.command.booking).toEqual({ notes: 'Own hotel note' });
  expect(p.command.format).toBe('family.booking-unit.v5');
  const snapshot = await bookingUnitArchiveSnapshot(captureWriteSession());
  expect(snapshot.entries[0].row.schemaVersion).toBe(15);
  expect(parseBookingUnitRow(snapshot.entries[0].row)).toEqual(p);
  expect(f.writes()).toHaveLength(1);
});
it('a lost reply retains schema15 and cold recovery checks without dispatching a duplicate', async () => {
  f.state.loseSave = true;
  const form = await f.open(),
    data = f.data();
  await expect(form.unit.save(data, [], [])).rejects.toThrow();
  const row = (await rows())[0],
    before = JSON.stringify(row);
  expect(row.schemaVersion).toBe(15);
  await expect(form.unit.save({ ...data, notes: 'Changed' }, [], [])).rejects.toThrow('unchanged');
  form.close();
  const recovery = await createBookingUnitRecovery(f.repo, row, { source: () => f.state.source, auth: f.auth });
  expect((await recovery.check()).status).toBe('committed');
  expect(f.writes()).toHaveLength(1);
  expect(JSON.stringify((await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row)).toBe(before);
});
it('publication and hotel/location companions cannot change on an original retry', async () => {
  f.state.loseSave = true;
  const form = await f.open(),
    data = f.data();
  await expect(form.unit.save(data, [], [])).rejects.toThrow();
  data.family_hotel.publication = 'propose';
  await expect(form.unit.save(data, [], [])).rejects.toThrow('unchanged');
  expect(f.writes()).toHaveLength(1);
});
it('a failed refresh recovers the known receipt and repeats no child or whole-unit writes', async () => {
  f.state.failRefresh = true;
  const form = await f.open(),
    data = f.data();
  await expect(form.unit.save(data, [], [])).rejects.toThrow('confirmed');
  f.state.failRefresh = false;
  expect((await form.unit.save(data, [], [])).status).toBe('committed');
  expect(f.writes()).toHaveLength(1);
});
it('a successor sign-in can cancel a retained unknown v5 original but cannot submit it', async () => {
  const p = bookingUnitOriginal.parse({
    format: 'family.booking-unit-intent.v5',
    source_url: f.state.source,
    command: {
      format: 'family.booking-unit.v5',
      publication: 'direct',
      operation_id: crypto.randomUUID(),
      reservation_id: f.c.reservation_id,
      scope: f.c.scope,
      observation: f.c.observation,
      action: 'update',
      booking: { notes: 'Unknown retained original' },
      travelers: [],
      hotel: { format: 'family.hotel-booking-companion.v1', kind: 'retain' },
      location: { format: 'family.hotel-location-companion.v1', kind: 'retain' },
    },
  });
  const row = await retainBookingUnit(captureWriteSession(), p, f.native);
  f.state.sid = crypto.randomUUID();
  const recovery = await createBookingUnitRecovery(f.repo, row, { source: () => f.state.source, auth: f.auth });
  await expect(recovery.retry()).rejects.toThrow('earlier sign-in');
  expect((await recovery.cancel()).status).toBe('cancelled');
  expect(f.writes()).toHaveLength(0);
});
it.each([7, 9, 11, 13])('schema15 cannot be relabeled as schema%s', async (schemaVersion) => {
  f.state.loseSave = true;
  await expect((await f.open()).unit.save(f.data(), [], [])).rejects.toThrow();
  const row = (await rows())[0];
  expect(() => parseBookingUnitRow({ ...row, schemaVersion })).toThrow();
});
it.each(['source', 'disposed', 'actor', 'signout', 'offline', 'draft', 'closed'] as const)(
  'a hotel opening refuses %s changes before dispatch',
  async (kind) => {
    const form = await f.open();
    if (kind === 'source') f.state.source = 'https://other.fixture.invalid';
    if (kind === 'disposed') f.state.disposed = true;
    if (kind === 'actor') f.setActor({ ...f.actor(), personId: crypto.randomUUID() });
    if (kind === 'signout') setAuthed(false);
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'draft') f.repo.setLayer(f.c.scope.trip_id, 'myDraft');
    if (kind === 'closed') form.close();
    await expect(form.unit.save(f.data(), [], [])).rejects.toThrow();
    expect(f.writes()).toHaveLength(0);
  }
);
it('a stale native hotel snapshot refuses opening before a save', async () => {
  const r = f.request();
  (r.original as typeof r.original & { family_hotel_booking: { trip_revision: number } }).family_hotel_booking
    .trip_revision++;
  await expect(f.open(r)).rejects.toThrow('Reload');
  expect(f.writes()).toHaveLength(0);
});
it('hotel review dispatches v5 with a schema16 journal and recovers a lost review response', async () => {
  f.release();
  f = await hotelBookingWebsiteFixture(true);
  const s = await f.port.open(f.native),
    form = s.review(s.initial, s.initial.proposals[0].id);
  f.state.loseReview = true;
  await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
  const row = (await rows())[0];
  expect(row.schemaVersion).toBe(16);
  expect(parseBookingUnitReviewRow(row)).toMatchObject({ protocol: 'family.booking-unit.v5' });
  expect(parseBookingUnitReviewRow(row).format).toBe('family.booking-unit-review-intent.v5');
  form.close();
  const recovery = await createBookingUnitReviewRecovery(f.repo, row, { source: () => f.state.source, auth: f.auth });
  expect((await recovery.check()).status).toBe('committed');
  expect(f.rpc.mock.calls.filter(([n]) => n === 'review_family_booking_unit_v5')).toHaveLength(1);
  expect((await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries[0].row).toEqual(row);
});
function Desktop() {
  const [shown, show] = useState(true),
    r = useTripStore.getState().reservations.find((r) => r.type === 'hotel');
  return (
    <ReservationModal
      isOpen={shown}
      onClose={() => {
        closed();
        show(false);
      }}
      reservation={r}
      onSave={legacy}
      days={[]}
      places={[]}
      assignments={{}}
      selectedDayId={null}
      onFileDelete={legacy}
      tripMembers={[]}
    />
  );
}
function Phone() {
  const [shown, show] = useState(true),
    r = useTripStore.getState().reservations.find((r) => r.type === 'hotel');
  const planner = {
    t: (k: string) => k,
    toast,
    tripId: f.native,
    days: [],
    places: [],
    assignments: {},
    tripAccommodations: [],
    tripMembers: [],
    selectedDayId: null,
    showReservationModal: shown,
    setShowReservationModal: (v: boolean) => {
      if (!v) closed();
      show(v);
    },
    editingReservation: r,
    setEditingReservation: vi.fn(),
    reservationPrefill: null,
    bookingForAssignmentId: null,
    setBookingForAssignmentId: vi.fn(),
    setReservationModalDayId: vi.fn(),
    importReviewActive: false,
    handleSaveReservation: legacy,
    canUploadFiles: false,
    tripActions: { addFile: legacy },
  } as unknown as TripPlanner;
  return (
    <MReservationSheet
      planner={planner}
      onOpenExpense={() => {
        void legacy();
      }}
    />
  );
}
it.each(['desktop', 'phone'])(
  '%s uses the same complete hotel fields and whole-unit save instead of legacy callbacks',
  async (shell) => {
    render(shell === 'desktop' ? <Desktop /> : <Phone />);
    await screen.findByLabelText('Hotel booking details');
    fireEvent.change(screen.getByLabelText('Stay choice'), { target: { value: 'update' } });
    fireEvent.change(screen.getByLabelText('Stay check-in window end'), { target: { value: '02:00:00' } });
    fireEvent.change(screen.getByLabelText('Stay notes'), { target: { value: 'Phone and desktop guidance' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.update' }));
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(legacy).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    const p = [...f.originals.values()][0];
    expect(p.command.booking).toEqual({});
    expect('hotel' in p.command && p.command.hotel).toMatchObject({
      kind: 'update',
      changes: { check_in_window_end: '02:00:00', notes: 'Phone and desktop guidance' },
    });
  }
);
it('hotel form admission requires the hotel coherent read, prior timing saves and review candidate', async () => {
  const { createFamilyPlannerCohort } = await import('./plannerCohort');
  expect(() => createFamilyPlannerCohort(f.repo, { hotelBookings: true, reportError: vi.fn() })).toThrow(
    'complete hotel read'
  );
});
it('an explicit proposal returns proposed without calling independent stay or location writers', async () => {
  const form = await f.open(),
    data = f.data();
  data.family_hotel.publication = 'propose';
  expect((await form.unit.save(data, [], [])).status).toBe('proposed');
  expect(f.writes()).toHaveLength(1);
  expect(
    f.rpc.mock.calls.every(([name]) =>
      [
        'get_family_booking_unit_context_v5',
        'get_family_booking_unit_outcome_v5',
        'save_family_booking_unit_v5',
      ].includes(name)
    )
  ).toBe(true);
});
it('switching a new form to hotel closes a late ordinary opening without rebasing typed hotel details', async () => {
  f.release();
  let resolveOrdinary!: (session: PlannerBookingSession) => void;
  const ordinaryClose = vi.fn(),
    hotelClose = vi.fn();
  const opening = new Promise<PlannerBookingSession>((resolve) => {
    resolveOrdinary = resolve;
  });
  const hotel: PlannerBookingSession = {
    close: hotelClose,
    save: vi.fn(),
    unit: {
      publication: 'direct',
      initialTravelers: [],
      hotel: hotelLocationContext.parse(wire.new_context),
      save: vi.fn(),
    },
  };
  const open = vi.fn(async (request) => (request.kind === 'hotel' ? hotel : opening)),
    release = installPlannerBookingPort({ unitMode: true, hotelMode: true, open });
  try {
    const { result, rerender, unmount } = renderHook(
      ({ kind }: { kind: 'hotel' | 'ordinary' }) =>
        usePlannerBookingForm(true, { ...f.request(), original: null, kind }),
      { initialProps: { kind: 'ordinary' } }
    );
    rerender({ kind: 'hotel' });
    await waitFor(() => expect(result.current.hotel).toBeDefined());
    act(() => result.current.changeHotel({ ...result.current.hotel.draft, stay_notes: 'Typed hotel draft' }));
    await act(async () => resolveOrdinary({ close: ordinaryClose, save: vi.fn() }));
    expect(ordinaryClose).toHaveBeenCalledOnce();
    expect(result.current.hotel.draft.stay_notes).toBe('Typed hotel draft');
    expect(open.mock.calls.map(([request]) => request.kind)).toEqual(['ordinary', 'hotel']);
    unmount();
    await waitFor(() => expect(hotelClose).toHaveBeenCalledOnce());
  } finally {
    release();
  }
});
