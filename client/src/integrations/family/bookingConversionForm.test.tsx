import 'fake-indexeddb/auto';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/bookingConversionJournals.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { ReservationModal } from '../../components/Planner/ReservationModal';
import { invalidateOfflineSession, offlineDb } from '../../db/offlineDb';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MReservationSheet from '../../mobile/screens/trip/sheets/MReservationSheet';
import { installPlannerBookingPort, type PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import type { Reservation } from '../../types';
import { bookingConversionContext, type BookingConversionContext } from './bookingConversionContextContract';
import { openingBookingConversion, prepareBookingConversion } from './bookingConversionDraft';
import { bookingConversionCommand } from './bookingConversionUnitContract';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { openObservedBookingConversion } from './observedBookingConversion';
import { PlannerCohortBookings } from './plannerCohortBookings';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';

vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k, locale: 'en' }),
  translateApiError: (_t: unknown, e: Error) => e.message,
}));
vi.mock('../../components/shared/Toast', () => ({ useToast: () => toast }));
vi.mock('react-router', async (original) => ({
  ...(await original<typeof import('react-router')>()),
  useParams: () => ({ id: String(native) }),
}));
const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  legacy = vi.fn(),
  closed = vi.fn(),
  rpc = vi.fn();
const adapter = api.defaults.adapter;
let c: BookingConversionContext,
  repo: FamilyFrontendRepository,
  actor: FamilySession,
  sid: string,
  source: string,
  native: number;
let disposed: boolean, lose: boolean, failHydrate: boolean, release: () => void, stop: () => void;
let commands: Map<string, ReturnType<typeof bookingConversionCommand.parse>>;
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const lifetime = () => ({ qualified: true, source: () => source, disposed: () => disposed, auth });
function original() {
  const r = c.state.booking.record,
    ids = repo.knownViews().ids;
  return {
    id: ids.register('reservation', r.id),
    trip_id: native,
    title: r.title,
    type: r.type,
    status: r.status,
    notes: r.notes,
    url: r.url,
    confirmation_number: r.confirmation_code,
    metadata: JSON.stringify(r.metadata),
    family_booking_snapshot: structuredClone(c.state.booking),
    family_booking_allocation: { person_ids: [...c.state.travelers], trip_revision: c.observation.trip_revision },
    family_booking_timing: {
      reservation_id: r.id,
      timing: c.state.timing,
      legacy_original_retained: c.state.legacy_original_retained,
      trip_revision: c.observation.trip_revision,
    },
    family_booking_venue: { venue: structuredClone(c.state.venue), trip_revision: c.observation.trip_revision },
    family_hotel_booking: {
      venue: structuredClone(c.venue),
      linked_stay: structuredClone(c.linked_stay),
      trip_revision: c.observation.trip_revision,
    },
  } as unknown as Reservation;
}
const people = () =>
  c.roster.map((id, i) => ({
    id: repo.knownViews().ids.register('person', id),
    username: i === 0 ? 'Parent' : 'Guest',
  }));
const request = (): PlannerBookingRequest => ({
  tripId: native,
  original: original(),
  accommodations: [],
  places: [],
  withCheckInEnd: true,
  people: people(),
});
function draft() {
  const d = { ...openingBookingConversion(c), reason: 'Correct the original booking classification' };
  if (c.venue === null) {
    d.hotel.venue_action = 'set';
    d.hotel.venue_location_id = '';
    d.hotel.venue_address = '';
  }
  return d;
}

const rowCount = () => offlineDb.mutationQueue.count();
const saves = () => rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v6');
const hydrate = async () => {
  if (failHydrate) throw Error('Synthetic refresh failed');
  const last = [...commands.values()].slice(-1)[0];
  if (last?.publication === 'direct')
    useTripStore.setState({ reservations: [{ ...original(), type: last.conversion.to_type }] });
};
async function chooseContext(
  key: 'hotel_context' | 'ordinary_context' | 'timed_hotel_context' | 'proposal_context' = 'hotel_context'
) {
  c = bookingConversionContext.parse(structuredClone(wire[key]));
  const s = c.scope;
  sid = s.session_id;
  actor = {
    userId: s.user_id,
    familyId: s.family_id,
    personId: s.person_id,
    user: {
      username: 'Synthetic actor',
      email: 'conversion@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source })
  );
  await repo.session();
  native = repo.knownViews().ids.register('trip', s.trip_id);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic Trip' } as never, reservations: [original()] });
  api.defaults.adapter = createFamilyAxiosAdapter(createBookingUnitHandler(repo, { source: () => source, rpc, auth }));
}
beforeEach(async () => {
  vi.clearAllMocks();
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  source = 'https://fixture.invalid';
  disposed = lose = failHydrate = false;
  commands = new Map();
  await chooseContext();
  rpc.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v6') return structuredClone(c);
    const p = bookingConversionCommand.parse(args.p_command);
    if (name === 'save_family_booking_unit_v6') {
      commands.set(p.operation_id, p);
      if (lose) {
        lose = false;
        throw Error('Synthetic lost reply');
      }
    }
    const saved = commands.get(p.operation_id),
      status = saved ? (p.publication === 'direct' ? 'committed' : 'proposed') : 'unknown';
    const receipt = {
      format: 'family.booking-unit-receipt.v1',
      operation_id: p.operation_id,
      trip_id: p.scope.trip_id,
      reservation_id: p.reservation_id,
      action: 'update',
      status,
      changed: status === 'committed',
      read_current_required: true,
    };
    if (name === 'save_family_booking_unit_v6') return receipt;
    if (name === 'get_family_booking_unit_outcome_v6')
      return {
        format: 'family.booking-unit-outcome.v6',
        current_scope: { ...p.scope, session_id: sid },
        operation_id: p.operation_id,
        trip_id: p.scope.trip_id,
        reservation_id: p.reservation_id,
        status,
        acknowledgement: saved ? receipt : null,
      };
    throw Error('Unexpected endpoint ' + name);
  });
  stop = installFamilyCommandRetention();
  release = installPlannerBookingPort({
    unitMode: true,
    hotelMode: true,
    conversionMode: true,
    open: async () => ({
      unit: { initialTravelers: [], publication: 'direct', save: legacy },
      save: legacy,
      close: vi.fn(),
    }),
    openConversion: (r) => openObservedBookingConversion(repo, r, hydrate, lifetime()),
  });
});
afterEach(() => {
  cleanup();
  release();
  stop();
  disposed = true;
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
});

it.each(['hotel_context', 'ordinary_context', 'timed_hotel_context', 'proposal_context'] as const)(
  'prepares a faithful %s without changing the observed context',
  async (key) => {
    await chooseContext(key);
    const before = structuredClone(c),
      d = draft(),
      p = prepareBookingConversion(c, d);
    expect(p.conversion.timing).toEqual({ kind: 'retain' });
    expect(p.booking).toEqual({});
    expect(c).toEqual(before);
    expect(p.conversion.from_type).toBe(c.state.booking.record.type);
  }
);
it.each(['hotel_id', 'place_id'] as const)(
  'requires explicit venue confirmation when %s remains beside a normalized venue',
  (field) => {
    c.venue = { location_id: null, address_text: 'Saved normalized address' };
    c.state.venue = structuredClone(c.venue);
    c.state.booking.record[field] = crypto.randomUUID();
    const d = { ...openingBookingConversion(c), reason: 'Confirm this reference for the new booking category' };
    expect(() => prepareBookingConversion(c, d)).toThrow('explicitly');
    d.hotel.venue_action = 'set';
    expect(prepareBookingConversion(c, d).conversion.venue).toEqual({ kind: 'set', value: c.venue });
  }
);
it('preserves explicit microseconds and unchosen dates through the shared clock draft', async () => {
  await chooseContext('timed_hotel_context');
  const d = draft();
  d.timing.enabled = true;
  d.timing.start.local_time = '08:00:00.123456';
  const p = prepareBookingConversion(c, d);
  expect(p.conversion.timing.kind).toBe('replace');
  if (p.conversion.timing.kind !== 'replace') throw Error('Missing explicit replacement');
  expect(p.conversion.timing.choice.intent.start.local_time).toBe('08:00:00.123456');
});
it('requires an explicit choice for unclassified legacy venues', () => {
  const legacy = bookingConversionContext.parse({
    ...c,
    venue: null,
    state: { ...c.state, venue: { location_id: null, address_text: null } },
  });
  const d = { ...openingBookingConversion(legacy), reason: 'Review the legacy venue' };
  expect(() => prepareBookingConversion(legacy, d)).toThrow('explicitly');
  d.hotel.venue_action = 'set';
  d.hotel.venue_location_id = '';
  d.hotel.venue_address = '';
  expect(prepareBookingConversion(legacy, d).conversion.venue).toEqual({
    kind: 'set',
    value: { location_id: null, address_text: null },
  });
});
it('requires an explicit reason, valid travelers and one publication mode for every selected change', () => {
  expect(() => prepareBookingConversion(c, openingBookingConversion(c))).toThrow();
  expect(() => prepareBookingConversion(c, { ...draft(), travelers: [crypto.randomUUID()] })).toThrow('travelers');
  const d = draft();
  c.admission.direct = false;
  expect(() => prepareBookingConversion(c, d)).toThrow('permissions');
  d.publication = 'propose';
  expect(prepareBookingConversion(c, d).publication).toBe('propose');
});
it('rejects raw effects, hidden date edits and unsupported stay edits as a whole', () => {
  expect(() => prepareBookingConversion(c, { ...draft(), files: [123] })).toThrow('complete');
  const d = draft();
  d.hotel.dates.start_date = '2027-04-02';
  expect(() => prepareBookingConversion(c, d)).toThrow('timing');
  const e = draft();
  e.hotel.stay_action = 'update';
  expect(() => prepareBookingConversion(c, e)).toThrow();
});
it('rejects stale published originals before preparing a conversion', async () => {
  const r = request();
  r.original.title = 'Unsaved prop title';
  // Raw saved facts, rather than a changed native title, own the opening observation.
  expect((await openObservedBookingConversion(repo, r, hydrate, lifetime())).context.state.booking.record.title).toBe(
    c.state.booking.record.title
  );
  const stale = request();
  (stale.original as unknown as { family_booking_allocation: { trip_revision: number } }).family_booking_allocation
    .trip_revision++;
  await expect(openObservedBookingConversion(repo, stale, hydrate, lifetime())).rejects.toThrow('Reload');
  expect(saves()).toHaveLength(0);
});
it('retains one exact v6 original and recovers a lost reply without a second save', async () => {
  const f = await openObservedBookingConversion(repo, request(), hydrate, lifetime());
  const d = draft();
  lose = true;
  await expect(f.save(d)).rejects.toThrow();
  expect(await rowCount()).toBe(1);
  const original = (await offlineDb.mutationQueue.toArray())[0];
  await expect(f.save({ ...d, reason: 'Different conversion' })).rejects.toThrow('unchanged');
  expect((await offlineDb.mutationQueue.toArray())[0]).toEqual(original);
  expect((await f.save(d)).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(await rowCount()).toBe(0);
});
it('returns the durable proposal identity without fabricating a published conversion', async () => {
  await chooseContext('proposal_context');
  const f = await openObservedBookingConversion(repo, request(), hydrate, lifetime()),
    d = draft();
  d.publication = 'propose';
  expect((await f.save(d)).status).toBe('proposed');
  expect(useTripStore.getState().reservations[0].type).toBe(c.state.booking.record.type);
});
it('retries a confirmed conversion after refresh failure without resending', async () => {
  const f = await openObservedBookingConversion(repo, request(), hydrate, lifetime()),
    d = draft();
  failHydrate = true;
  await expect(f.save(d)).rejects.toThrow('confirmed');
  failHydrate = false;
  expect((await f.save(d)).status).toBe('committed');
  expect(saves()).toHaveLength(1);
});
it.each(['offline', 'closed', 'disposed', 'source', 'signin', 'database'] as const)(
  'fences a %s opening before retention or dispatch',
  async (kind) => {
    const f = await openObservedBookingConversion(repo, request(), hydrate, lifetime());
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'closed') f.close();
    if (kind === 'disposed') disposed = true;
    if (kind === 'source') source = 'https://other.fixture.invalid';
    if (kind === 'signin') sid = crypto.randomUUID();
    if (kind === 'database') invalidateOfflineSession();
    await expect(f.save(draft())).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    expect(await rowCount()).toBe(0);
  }
);
it('does not expose conversions on an unqualified cohort', async () => {
  const cohort = new PlannerCohortBookings(
    repo,
    hydrate,
    () => false,
    () => source,
    { bookingUnits: true, hotelBookings: true }
  );
  expect(cohort.conversionMode).toBe(false);
  await expect(cohort.openConversion(request())).rejects.toThrow('not admitted');
  expect(saves()).toHaveLength(0);
});
function Desktop() {
  const [open, setOpen] = useState(true);
  return (
    <ReservationModal
      isOpen={open}
      onClose={() => {
        closed();
        setOpen(false);
      }}
      onSave={legacy}
      reservation={original()}
      days={[]}
      places={[]}
      assignments={{}}
      selectedDayId={null}
      accommodations={[]}
      onFileDelete={legacy}
      tripMembers={people()}
    />
  );
}
function Phone() {
  const [open, setOpen] = useState(true);
  const planner = {
    t: (k: string) => k,
    toast,
    tripId: native,
    days: [],
    places: [],
    tripAccommodations: [],
    tripMembers: people(),
    selectedDayId: null,
    showReservationModal: open,
    setShowReservationModal: (v: boolean) => {
      if (!v) closed();
      setOpen(v);
    },
    editingReservation: original(),
    setEditingReservation: vi.fn(),
    reservationPrefill: null,
    bookingForAssignmentId: null,
    setBookingForAssignmentId: vi.fn(),
    assignments: {},
    importReviewActive: false,
    advanceImportReview: legacy,
    handleSaveReservation: legacy,
    canUploadFiles: false,
    setReservationModalDayId: vi.fn(),
    reservationModalDayId: null,
    tripActions: { addFile: legacy },
  } as unknown as TripPlanner;
  return <MReservationSheet planner={planner} onOpenExpense={legacy} />;
}
it.each(['desktop', 'phone'] as const)(
  '%s returns to typed ordinary edits when a conversion is cancelled',
  async (shell) => {
    render(shell === 'desktop' ? <Desktop /> : <Phone />);
    const title = await screen.findByDisplayValue(c.state.booking.record.title);
    fireEvent.change(title, { target: { value: 'My unsaved title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Convert saved booking…' }));
    const reason = await screen.findByRole('textbox', { name: 'Reason for conversion' });
    fireEvent.change(reason, { target: { value: 'Change classification' } });
    fireEvent.click(screen.getByRole('button', { name: 'Return to booking edits' }));
    expect(await screen.findByDisplayValue('My unsaved title')).toBeTruthy();
    expect(saves()).toHaveLength(0);
    expect(legacy).not.toHaveBeenCalled();
  }
);
it.each(['desktop', 'phone'] as const)('%s submits through the shared retained conversion path', async (shell) => {
  render(shell === 'desktop' ? <Desktop /> : <Phone />);
  fireEvent.click(await screen.findByRole('button', { name: 'Convert saved booking…' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Reason for conversion' }), {
    target: { value: 'Correct saved type' },
  });
  expect(screen.queryByRole('heading', { name: 'Reservation dates' })).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Booking venue choice' }), { target: { value: 'set' } });
  fireEvent.click(screen.getByRole('button', { name: 'Convert booking' }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(saves()).toHaveLength(1);
  expect(legacy).not.toHaveBeenCalled();
});

it.each(['desktop', 'phone'] as const)(
  '%s blocks a retained legacy place reference before journaling and explains the explicit venue choice',
  async (shell) => {
    c.venue = { location_id: null, address_text: 'Saved normalized address' };
    c.state.venue = structuredClone(c.venue);
    c.state.booking.record.hotel_id = crypto.randomUUID();
    render(shell === 'desktop' ? <Desktop /> : <Phone />);
    fireEvent.click(await screen.findByRole('button', { name: 'Convert saved booking…' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Reason for conversion' }), {
      target: { value: 'Confirm the new category' },
    });
    expect(screen.getByText(/Confirm the booking venue for this type change/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Convert booking' }));
    expect((await screen.findByRole('alert')).textContent).toContain('explicitly');
    expect(saves()).toHaveLength(0);
    expect(await rowCount()).toBe(0);
    expect(legacy).not.toHaveBeenCalled();
  }
);
