import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import old from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import {
  ordinaryBookingWebsiteFixture,
  type OrdinaryBookingFixture,
} from '../../../tests/helpers/ordinaryBookingWebsite';
import { cleanup, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { ReservationModal } from '../../components/Planner/ReservationModal';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MReservationSheet from '../../mobile/screens/trip/sheets/MReservationSheet';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingTimingDraftChoice, openingBookingTiming, type BookingTimingDraft } from './bookingTimingDraft';
import {
  bookingUnitArchiveSnapshot,
  parseBookingUnitRow,
  retainBookingUnit,
  saveBookingUnitDecision,
} from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { bookingUnitReviewArchiveSnapshot, parseBookingUnitReviewRow } from './bookingUnitReviewQueue';
import { bookingUnitOriginal, checkedBookingUnitOriginalOutcome } from './bookingUnitVersions';
import { FamilyBookingReview } from './FamilyBookingReview';
import { nativeTimedBookingFields } from './nativeTimedBooking';
import { ordinaryBookingCommand } from './ordinaryBookingContract';
import { createFamilyPlannerCohort } from './plannerCohort';
import { timedBookingContext } from './timedBookingUnitContract';
let f: OrdinaryBookingFixture;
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
  f = await ordinaryBookingWebsiteFixture('reviewer', true);
});
afterEach(async () => {
  cleanup();
  f?.release();
  f?.port.reset();
  vi.restoreAllMocks();
  _resetNetworkMode();
  await resetOfflineTestDatabase();
});
const ctx = () => timedBookingContext.parse(f.context());
const draft = () => openingBookingTiming(ctx());
const data = (d: BookingTimingDraft = draft()) => ({ ...f.fields(), family_timing: d });
const precise = (): BookingTimingDraft => ({
  ...draft(),
  enabled: true,
  time_zone: 'UTC',
  start: { date: { kind: 'civil', value: '2027-04-01' }, local_time: '09:00:00.123456', utc_offset: '+00:00' },
});
const journal = () => bookingUnitArchiveSnapshot(captureWriteSession());
const rows = () => captureWriteSession().db.mutationQueue.toArray();

it('the complete opening exposes timing without sharing its mutable canonical observation', async () => {
  const c = ctx(),
    form = await f.open();
  expect(form.unit.timing).toEqual(c);
  form.unit.timing.scope.person_id = crypto.randomUUID();
  await form.unit.save({ ...data(), notes: 'Only notes' }, [], f.selected());
  expect([...f.originals.values()][0].command.scope).toEqual(c.scope);
});
it('notes preserve unedited timing by omission and v3 grammar stays distinct from historical v2', async () => {
  const p = nativeTimedBookingFields(ctx(), f.request(), { ...data(), notes: 'Keep existing clocks' }, [], f.ids);
  expect(p).toEqual({ notes: 'Keep existing clocks' });
  const form = await f.open();
  await form.unit.save({ ...data(), notes: 'Keep existing clocks' }, [], []);
  const original = [...f.originals.values()][0];
  expect(original.format).toBe('family.booking-unit-intent.v3');
  expect(ordinaryBookingCommand.safeParse(original.command).success).toBe(false);
});
it('precise clocks, ordinary fields and an explicit empty Person selection save together', async () => {
  const form = await f.open();
  await form.unit.save({ ...data(precise()), location: 'Precise address' }, [], []);
  expect(f.row().record.starts_at).toBe('2027-04-01T09:00:00.123456Z');
  expect(f.view.booking_allocations[0].person_ids).toEqual([]);
  const p = [...f.originals.values()][0];
  expect(p.command.booking).toMatchObject({
    timing: { intent: { start: { local_time: '09:00:00.123456', utc_offset_seconds: 0 } } },
    venue: { address_text: 'Precise address' },
  });
  expect((await journal()).entries[0].row.schemaVersion).toBe(11);
});
it('explicit empty timing clears a confirmed clock while an ordinary later edit preserves microseconds', async () => {
  let form = await f.open();
  await form.unit.save(data(precise()), [], f.selected());
  form.close();
  const before = structuredClone(ctx().state.timing);
  form = await f.open();
  await form.unit.save({ ...data(), notes: 'Keep precision' }, [], f.selected());
  expect(ctx().state.timing).toEqual(before);
  form.close();
  form = await f.open();
  const d = draft();
  d.enabled = true;
  d.time_zone = null;
  d.start = { date: { kind: 'unspecified' }, local_time: null, utc_offset: null };
  await form.unit.save(data(d), [], f.selected());
  expect(f.row().record.starts_at).toBeNull();
  expect(f.row().dates.start_date).toBeNull();
});
it('creates a fully undated booking without inventing dates or adding people', async () => {
  const form = await f.open({ ...f.request(), original: null });
  const c = form.unit.timing;
  const blank = {
    ...f.fields(),
    title: 'Undated plan',
    type: 'event',
    location: '',
    place_id: '',
    assignment_id: '',
    accommodation_id: '',
    reservation_time: null,
    reservation_end_time: null,
    metadata: {},
    endpoints: [],
    needs_review: false,
    family_timing: openingBookingTiming(c),
  };
  await form.unit.save(blank, [], []);
  expect([...f.originals.values()][0].command.booking).toMatchObject({
    dates: { start_date: null, end_date: null },
    timing: { intent: { start: { date: { kind: 'unspecified' } }, end: { date: { kind: 'unspecified' } } } },
  });
});
it('end-only timing stays anchored to its explicit chosen date', () => {
  const d = {
    ...draft(),
    enabled: true,
    time_zone: 'UTC',
    end: { date: { kind: 'civil' as const, value: '2027-04-02' }, local_time: '00:00:00.000001', utc_offset: '+00:00' },
  };
  expect(bookingTimingDraftChoice(ctx(), d).intent).toMatchObject({
    start: { date: { kind: 'unspecified' } },
    end: { date: { kind: 'civil', value: '2027-04-02' }, local_time: '00:00:00.000001' },
  });
});
it.each(['files', 'cost', 'importing'])(
  'refuses the whole %s companion without dispatching any timing or address write',
  async (effect) => {
    const form = await f.open();
    await expect(
      form.unit.save({ ...data(precise()), location: 'Must not partially save' }, [effect], [])
    ).rejects.toThrow();
    expect(f.writes()).toHaveLength(0);
    expect(await rows()).toHaveLength(0);
  }
);
it('a legacy clock is preserved until an explicit reason authorizes replacement', async () => {
  Object.assign(f.row().record, { starts_at: '-infinity', ends_at: 'infinity', timing_kind: 'legacy_unclassified' });
  await f.hydrate();
  const form = await f.open();
  await form.unit.save({ ...data(), notes: 'Preserve original' }, [], f.selected());
  expect(f.row().record.starts_at).toBe('-infinity');
  form.close();
  const next = await f.open(),
    d = precise();
  await expect(next.unit.save(data(d), [], f.selected())).rejects.toThrow('Explain');
  d.legacy_replacement_reason = 'Chosen after family review';
  await next.unit.save(data(d), [], f.selected());
  expect(ctx().state.legacy_original_retained).toBe(true);
});
it('does not accept hidden generic timestamp changes alongside a timing choice', () => {
  expect(() =>
    nativeTimedBookingFields(
      ctx(),
      f.request(),
      { ...data(precise()), reservation_time: '2027-04-01T10:00' },
      [],
      f.ids
    )
  ).toThrow('explicit timing');
});
it('a changed disabled timing draft cannot silently discard an edit', () => {
  const d = draft();
  d.time_zone = 'UTC';
  expect(() => bookingTimingDraftChoice(ctx(), d)).toThrow('Enable');
});
it('requires fresh owning day observations instead of rebasing them', () => {
  const d = draft();
  d.enabled = true;
  d.start = {
    date: { kind: 'day', day_id: crypto.randomUUID(), observed_civil_day: null },
    local_time: '00:00',
    utc_offset: null,
  };
  expect(() => bookingTimingDraftChoice(ctx(), d)).toThrow('Trip day changed');
});
it('lost save responses retain schema11 and recover the exact original without another write', async () => {
  f.state.loseSave = true;
  const form = await f.open();
  await expect(form.unit.save(data(precise()), [], f.selected())).rejects.toThrow();
  const row = (await rows())[0],
    before = JSON.stringify(row);
  expect(row.schemaVersion).toBe(11);
  expect(isSupportedMutationFormat(row)).toBe(false);
  await expect(
    form.unit.save({ ...data(precise()), notes: 'Changed after dispatch' }, [], f.selected())
  ).rejects.toThrow('unchanged');
  const engine = await createBookingUnitRecovery(f.repo, row, { source: () => f.state.source, auth: f.auth });
  expect((await engine.check()).status).toBe('committed');
  expect(f.writes()).toHaveLength(1);
  expect(JSON.stringify((await journal()).entries[0].row)).toBe(before);
});
it('a failed refresh retries the known decision rather than dispatching again', async () => {
  f.state.failRefresh = true;
  const form = await f.open();
  const d = data(precise());
  await expect(form.unit.save(d, [], f.selected())).rejects.toThrow('confirmed');
  f.state.failRefresh = false;
  await form.unit.save(d, [], f.selected());
  expect(f.writes()).toHaveLength(1);
});
it('a successor session cancels an unknown schema11 original without submitting it', async () => {
  const c = ctx();
  const p = bookingUnitOriginal.parse({
    format: 'family.booking-unit-intent.v3',
    source_url: f.state.source,
    command: {
      format: 'family.booking-unit.v3',
      publication: 'direct',
      operation_id: crypto.randomUUID(),
      reservation_id: c.reservation_id,
      scope: c.scope,
      observation: c.observation,
      action: 'update',
      booking: { notes: 'Exact unknown original' },
      travelers: [],
    },
  });
  const row = await retainBookingUnit(captureWriteSession(), p, f.native);
  f.state.sid = crypto.randomUUID();
  const engine = await createBookingUnitRecovery(f.repo, row, { source: () => f.state.source, auth: f.auth });
  expect((await engine.cancel()).status).toBe('cancelled');
  expect(f.writes()).toHaveLength(0);
  expect(parseBookingUnitRow((await journal()).entries[0].row)).toEqual(p);
});
it.each([7, 9])('a schema11 body cannot be mislabeled as historical schema%s', async (version) => {
  f.state.loseSave = true;
  const form = await f.open();
  await expect(form.unit.save(data(precise()), [], f.selected())).rejects.toThrow();
  const row = (await rows())[0];
  expect(() => parseBookingUnitRow({ ...row, schemaVersion: version })).toThrow();
});
it('the older outcome generation cannot acknowledge a v3 original', async () => {
  const form = await f.open();
  await form.unit.save(data(precise()), [], f.selected());
  const e = (await journal()).entries[0];
  expect(() =>
    checkedBookingUnitOriginalOutcome(bookingUnitOriginal.parse(parseBookingUnitRow(e.row)), {
      ...(e.proof as object),
      format: 'family.booking-unit-outcome.v2',
    })
  ).toThrow();
});
it.each([1, 2] as const)(
  'v3 work preserves a prior terminal v%s row, hash and proof byte for byte',
  async (version) => {
    const c = ctx(),
      { days_sha256: _day, references_sha256: _refs, ...v1 } = c.observation;
    const command = {
      ...old.proposal,
      format: `family.booking-unit.v${version}`,
      operation_id: crypto.randomUUID(),
      scope: c.scope,
      observation: version === 1 ? v1 : { ...v1, references_sha256: c.observation.references_sha256 },
      booking: { notes: 'Historical original' },
    };
    const p = bookingUnitOriginal.parse({
      format: `family.booking-unit-intent.v${version}`,
      source_url: f.state.source,
      command,
    });
    const owner = captureWriteSession(),
      row = await retainBookingUnit(owner, p, f.native);
    await saveBookingUnitDecision(owner, await journal(), row, {
      format: `family.booking-unit-outcome.v${version}`,
      current_scope: c.scope,
      operation_id: p.command.operation_id,
      trip_id: c.scope.trip_id,
      reservation_id: c.reservation_id,
      status: 'cancelled',
      acknowledgement: null,
    });
    const before = JSON.stringify((await journal()).entries[0]);
    const form = await f.open();
    await form.unit.save(data(precise()), [], f.selected());
    expect(JSON.stringify((await journal()).entries.find((e) => e.id === row.id))).toBe(before);
  }
);
it('refuses an opening with timing or revision different from the complete served booking', async () => {
  const original = f.request().original;
  (original as typeof original & { family_booking_timing: { trip_revision: number } }).family_booking_timing
    .trip_revision++;
  await expect(f.open({ ...f.request(), original })).rejects.toThrow('complete original booking timing');
  expect(await rows()).toHaveLength(0);
});
it('review displays exact proposed timing and named references without object placeholders', async () => {
  render(<FamilyBookingReview tripId={f.native} port={f.port} />);
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  fireEvent.click(await screen.findByRole('button', { name: 'View full proposal' }));
  await screen.findByText('09:00:00.123456', { exact: false });
  expect(screen.queryByText('[object Object]')).toBeNull();
});
it.each([false, true])(
  'v3 review decision accept=%s uses schema12 and the existing durable outcome API',
  async (accept) => {
    const session = await f.port.open(f.native),
      q = session.initial.proposals[0],
      form = session.review(session.initial, q.id);
    expect((await form.submit({ accept, note: 'Reviewed explicit clocks' })).status).toBe(
      accept ? 'approved' : 'rejected'
    );
    const archive = await bookingUnitReviewArchiveSnapshot(captureWriteSession());
    expect(archive.entries[0].row.schemaVersion).toBe(12);
    expect(parseBookingUnitReviewRow(archive.entries[0].row).format).toBe('family.booking-unit-review-intent.v3');
    expect(f.rpc.mock.calls.some(([name]) => name === 'get_family_booking_unit_review_outcome_v2')).toBe(true);
  }
);
it('lost review replies retain the original decision and do not approve twice', async () => {
  const session = await f.port.open(f.native),
    q = session.initial.proposals[0],
    form = session.review(session.initial, q.id);
  f.state.loseReview = true;
  await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
  const row = (await rows())[0];
  expect(row.schemaVersion).toBe(12);
  expect(isSupportedMutationFormat(row)).toBe(false);
  await expect(form.submit({ accept: false, note: null })).rejects.toThrow('unchanged');
  await form.submit({ accept: true, note: null });
  expect(f.decisions.size).toBe(1);
});
it.each([false, true])('author withdrawal uses the exact v3 original on a successor sign-in; lost=%s', async (lost) => {
  f.release();
  f.port.reset();
  f = await ordinaryBookingWebsiteFixture('author', true);
  f.state.sid = crypto.randomUUID();
  f.state.loseCancel = lost;
  const s = await f.port.open(f.native),
    q = s.initial.proposals[0];
  if (lost) await expect(s.withdraw(s.initial, q.id)).rejects.toThrow();
  expect((await s.withdraw(s.initial, q.id)).status).toBe('withdrawn');
  expect(parseBookingUnitRow((await journal()).entries[0].row).command).toEqual(q.own_original);
  expect(f.writes()).toHaveLength(0);
});
it('v3 review refuses a current timing state from another booking', () => {
  const v = structuredClone(f.review());
  if (v.format !== 'family.booking-unit-review-view.v3') throw Error();
  v.current[0].state.legacy_original_retained = true;
  expect(bookingReviewWorkspaceView.safeParse(v).success).toBe(false);
});
it('timing form admission requires the complete timed read and review candidate', () => {
  expect(() => createFamilyPlannerCohort(f.repo, { timedBookings: true, reportError: vi.fn() })).toThrow(
    'complete timed'
  );
});

function Desktop() {
  const [shown, show] = useState(true),
    [r] = useState(useTripStore.getState().reservations[0]);
  return (
    <ReservationModal
      isOpen={shown}
      onClose={() => {
        closed();
        show(false);
      }}
      onSave={legacy}
      reservation={r}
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
    [r] = useState(useTripStore.getState().reservations[0]);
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

it.each(['desktop', 'phone'])('%s shared form saves explicit microsecond clocks through v3', async (shell) => {
  render(shell === 'desktop' ? <Desktop /> : <Phone />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'common.update' })).not.toBeDisabled());
  fireEvent.click(screen.getByLabelText('Change timing'));
  fireEvent.change(screen.getByLabelText('Booking time zone'), { target: { value: 'UTC' } });
  const start = within(screen.getByRole('group', { name: 'Booking start' }));
  fireEvent.change(start.getByLabelText('Date basis'), { target: { value: 'civil' } });
  fireEvent.change(start.getByLabelText('Calendar date'), { target: { value: '2027-04-01' } });
  fireEvent.change(start.getByLabelText('Local time'), { target: { value: '09:00:00.123456' } });
  fireEvent.change(start.getByLabelText('UTC offset'), { target: { value: '+00:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.update' }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(legacy).not.toHaveBeenCalled();
  expect(f.row().record.starts_at).toBe('2027-04-01T09:00:00.123456Z');
});

it('an unchosen date with a local clock remains unconfirmed after saving', async () => {
  const d = draft();
  d.enabled = true;
  d.time_zone = 'America/New_York';
  d.start.local_time = '00:00:00.000001';
  const form = await f.open();
  await form.unit.save(data(d), [], f.selected());
  expect(f.row().record.starts_at).toBeNull();
  expect(ctx().state.timing.intent.start.local_time).toBe('00:00:00.000001');
});
it.each([8, 10])('a schema12 review cannot be mislabeled as historical schema%s', async (version) => {
  const s = await f.port.open(f.native),
    form = s.review(s.initial, s.initial.proposals[0].id);
  f.state.loseReview = true;
  await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
  const row = (await rows())[0];
  expect(() => parseBookingUnitReviewRow({ ...row, schemaVersion: version })).toThrow();
});
it.each(['source', 'disposed', 'actor', 'signout'] as const)(
  'the original v3 opening refuses %s changes and retains its exact pending request',
  async (kind) => {
    f.state.loseSave = true;
    const form = await f.open(),
      payload = data(precise()),
      selected = f.selected();
    await expect(form.unit.save(payload, [], selected)).rejects.toThrow();
    const before = JSON.stringify(await rows());
    const count = f.writes().length;
    if (kind === 'source') f.state.source = 'https://other.fixture.invalid';
    if (kind === 'disposed') f.state.disposed = true;
    if (kind === 'actor') f.setActor({ ...f.actor(), personId: crypto.randomUUID() });
    if (kind === 'signout') setAuthed(false);
    await expect(form.unit.save(payload, [], selected)).rejects.toThrow();
    expect(f.writes()).toHaveLength(count);
    if (kind === 'signout') setAuthed(true);
    expect(JSON.stringify(await rows())).toBe(before);
  }
);
