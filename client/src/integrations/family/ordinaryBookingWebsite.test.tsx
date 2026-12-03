import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/ordinaryBookingWebsite.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import {
  ordinaryBookingWebsiteFixture,
  type OrdinaryBookingFixture,
} from '../../../tests/helpers/ordinaryBookingWebsite';
import { cleanup, fireEvent, render, screen, waitFor } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { ReservationModal } from '../../components/Planner/ReservationModal';
import type { TripPlanner } from '../../mobile/screens/trip/MTripShell';
import MReservationSheet from '../../mobile/screens/trip/sheets/MReservationSheet';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingUnitIntent } from './bookingUnitContract';
import {
  bookingUnitArchiveSnapshot,
  parseBookingUnitRow,
  retainBookingUnit,
  saveBookingUnitDecision,
} from './bookingUnitQueue';
import { bookingUnitReviewArchiveSnapshot, parseBookingUnitReviewRow } from './bookingUnitReviewQueue';
import { checkedCompletePlannerView } from './completePlannerContract';
import { projectCompleteReservations } from './completePlannerProjection';
import { FamilyBookingReview } from './FamilyBookingReview';
import { nativeOrdinaryBookingFields } from './nativeOrdinaryBooking';
import {
  bookingUnitOriginal,
  checkedBookingUnitOriginalOutcome,
  ordinaryBookingCommand,
  ordinaryBookingContext,
} from './ordinaryBookingContract';
import { retainedBookingChoices } from './ordinaryBookingPresentation';
import { createPlannerBookingUnitRecovery } from './plannerBookingUnitRecovery';
import { createFamilyPlannerCohort } from './plannerCohort';
let f: OrdinaryBookingFixture;
const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  closed = vi.fn(),
  legacy = vi.fn(async () => undefined);
vi.mock('../../i18n', () => ({
  useTranslation: () => ({ t: (k: string) => k, locale: 'en' }),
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
vi.mock('../../components/shared/CustomDateTimePicker', () => ({
  CustomDatePicker: ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
    <input aria-label="date picker" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../../components/shared/CustomTimePicker', () => ({
  default: ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
    <input aria-label="time picker" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
  ),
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
  f = await ordinaryBookingWebsiteFixture();
});
afterEach(async () => {
  cleanup();
  f?.release();
  f?.port.reset();
  vi.restoreAllMocks();
  _resetNetworkMode();
  await resetOfflineTestDatabase();
});
const rows = () => captureWriteSession().db.mutationQueue.toArray();
const ctx = () => ordinaryBookingContext.parse(f.context());
const selected = () => f.selected();
it('projects complete v3 Parking and canonical saved-place identity', () => {
  expect(useTripStore.getState().reservations[0].type).toBe('parking');
  expect(useTripStore.getState().reservations[0].place_id).toBe(f.ids.register('place', ctx().state.venue.location_id));
});
it.each(['missing', 'duplicate', 'foreign'])('refuses %s venue/reference facts in a complete read', async (mode) => {
  const v = structuredClone(wire.complete);
  if (mode === 'missing') v.booking_venues = [];
  if (mode === 'duplicate') v.booking_venues.push(v.booking_venues[0]);
  if (mode === 'foreign') v.booking_references.locations[0].trip_id = crypto.randomUUID();
  await expect(
    checkedCompletePlannerView(v, {
      trip_id: v.scope.trip_id,
      family_id: v.scope.family_id,
      user_id: v.scope.user_id,
      person_id: v.scope.person_id,
      layer: 'published',
    })
  ).rejects.toThrow();
});
it('retains v2 fields and keeps the original v1 parser strict', () => {
  const p = { format: 'family.booking-unit-intent.v2', source_url: f.state.source, command: wire.proposal };
  expect(bookingUnitOriginal.parse(p).command.booking).toHaveProperty('venue');
  expect(bookingUnitIntent.safeParse(p).success).toBe(false);
});
it('creation requires explicit venue/stop and refuses uncoordinated fields', () => {
  expect(
    ordinaryBookingCommand.safeParse({
      ...wire.proposal,
      action: 'create',
      booking: { type: 'parking', title: 'New', status: 'pending', dates: { start_date: null, end_date: null } },
    }).success
  ).toBe(false);
  expect(
    ordinaryBookingCommand.safeParse({ ...wire.proposal, booking: { ...wire.proposal.booking, metadata: {} } }).success
  ).toBe(false);
});
it('type, address and explicit unlinks become one canonical change', () => {
  expect(
    nativeOrdinaryBookingFields(
      ctx(),
      f.request(),
      { ...f.fields(), type: 'restaurant', location: 'New address', place_id: '', assignment_id: '' },
      [],
      f.ids
    )
  ).toEqual({ type: 'restaurant', venue: { location_id: null, address_text: 'New address' }, visit_id: null });
});
it('omitted venue/stop are preserved for a note-only edit', () => {
  expect(nativeOrdinaryBookingFields(ctx(), f.request(), { ...f.fields(), notes: 'Only notes' }, [], f.ids)).toEqual({
    notes: 'Only notes',
  });
});
it.each(['place_id', 'assignment_id'])('a Person key cannot become %s', (key) => {
  expect(() =>
    nativeOrdinaryBookingFields(ctx(), f.request(), { ...f.fields(), [key]: selected()[0] }, [], f.ids)
  ).toThrow();
});
it('does not accept canonical strings where native presentation keys are required', () => {
  expect(() =>
    nativeOrdinaryBookingFields(
      ctx(),
      f.request(),
      { ...f.fields(), place_id: ctx().state.venue.location_id },
      [],
      f.ids
    )
  ).toThrow('original');
});
it.each(['files', 'cost', 'importing'])('%s refuses the whole save before retaining it', async (effect) => {
  const form = await f.open();
  await expect(form.unit.save({ ...f.fields(), location: 'No partial save' }, [effect], selected())).rejects.toThrow();
  expect(f.writes()).toHaveLength(0);
  expect(await rows()).toHaveLength(0);
});
it('clock changes refuse the combined address edit', async () => {
  const form = await f.open();
  await expect(
    form.unit.save(
      { ...f.fields(), location: 'No partial address', reservation_time: '2027-01-02T10:00' },
      [],
      selected()
    )
  ).rejects.toThrow('clock');
  expect(await rows()).toHaveLength(0);
});
it('saves ordinary fields and an explicit empty Person selection atomically', async () => {
  const form = await f.open();
  expect(
    (
      await form.unit.save(
        { ...f.fields(), type: 'restaurant', location: 'Atomic address', place_id: '', assignment_id: '' },
        [],
        []
      )
    ).status
  ).toBe('committed');
  const p = [...f.originals.values()][0];
  expect(p.command.travelers).toEqual([]);
  expect(p.command.booking).toEqual({
    type: 'restaurant',
    venue: { location_id: null, address_text: 'Atomic address' },
    visit_id: null,
  });
  expect(f.writes()).toHaveLength(1);
  expect(useTripStore.getState().reservations[0].location).toBe('Atomic address');
});
it('creates undated Parking without inventing dates or people', async () => {
  const form = await f.open({ ...f.request(), original: null });
  await form.unit.save(
    {
      ...f.fields(),
      type: 'parking',
      title: 'New parking',
      endpoints: [],
      location: '',
      place_id: '',
      assignment_id: '',
      reservation_time: '',
      reservation_end_time: '',
    },
    [],
    []
  );
  expect([...f.originals.values()][0].command.booking).toMatchObject({
    type: 'parking',
    dates: { start_date: null, end_date: null },
    venue: { location_id: null, address_text: null },
    visit_id: null,
  });
});
it('a lost reply retains schema9 and its unchanged original without duplicate execution', async () => {
  f.state.loseSave = true;
  const form = await f.open(),
    data = { ...f.fields(), location: 'Retained address' };
  await expect(form.unit.save(data, [], selected())).rejects.toThrow();
  const row = structuredClone((await rows())[0]);
  expect(row.schemaVersion).toBe(9);
  expect(parseBookingUnitRow(row).format).toBe('family.booking-unit-intent.v2');
  await expect(form.unit.save({ ...data, location: 'Changed retry' }, [], selected())).rejects.toThrow('unchanged');
  await form.unit.save(data, [], selected());
  expect(f.writes()).toHaveLength(1);
  const journal = await bookingUnitArchiveSnapshot(captureWriteSession());
  expect(journal.entries[0].row).toEqual(row);
  expect(journal.meta.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v8');
});
it('a failed refresh retries the known decision rather than the write', async () => {
  f.state.failRefresh = true;
  const form = await f.open(),
    data = { ...f.fields(), location: 'Known address' };
  await expect(form.unit.save(data, [], selected())).rejects.toThrow('confirmed');
  f.state.failRefresh = false;
  await form.unit.save(data, [], selected());
  expect(f.writes()).toHaveLength(1);
});
it('cold recovery recognizes a retained v2 operation', async () => {
  f.state.loseSave = true;
  const form = await f.open();
  await expect(form.unit.save({ ...f.fields(), notes: 'Cold original' }, [], selected())).rejects.toThrow();
  form.close();
  const recovery = createPlannerBookingUnitRecovery(f.repo, ctx().scope.trip_id, {
    source: () => f.state.source,
    current: () => true,
  });
  const task = await recovery.inspect();
  expect(task).not.toBeNull();
  expect(await task.check()).toBe('committed');
  expect(f.writes()).toHaveLength(1);
});
it('the older outcome version cannot acknowledge a new original', () => {
  const p = bookingUnitOriginal.parse({
    format: 'family.booking-unit-intent.v2',
    source_url: f.state.source,
    command: wire.proposal,
  });
  expect(() =>
    checkedBookingUnitOriginalOutcome(p, {
      format: 'family.booking-unit-outcome.v1',
      current_scope: p.command.scope,
      operation_id: p.command.operation_id,
      trip_id: p.command.scope.trip_id,
      reservation_id: p.command.reservation_id,
      status: 'unknown',
      acknowledgement: null,
    })
  ).toThrow();
});
it.each(['closed', 'offline', 'source'])('%s openings refuse before retention', async (mode) => {
  const form = await f.open();
  if (mode === 'closed') form.close();
  if (mode === 'offline') setForcedOffline(true);
  if (mode === 'source') f.state.source = 'https://another.example.test';
  await expect(form.unit.save(f.fields(), [], selected())).rejects.toThrow();
  expect(await rows()).toHaveLength(0);
});
it('the review discriminator and author privacy are explicit', () => {
  const v = bookingReviewWorkspaceView.parse(wire.reviewer);
  expect(v.proposals[0]).toHaveProperty('protocol', 'family.booking-unit.v2');
  expect(v.proposals[0].own_original).toBeNull();
});
it('the shared review displays address and stop names without object placeholders', async () => {
  render(<FamilyBookingReview port={f.port} tripId={f.native} />);
  fireEvent.click(screen.getByRole('button', { name: 'Family booking proposals' }));
  fireEvent.click(await screen.findByRole('button', { name: 'View full proposal' }));
  expect(screen.getByLabelText('Proposed Saved place and address')).toHaveTextContent('Proposed booking address');
  expect(screen.getByLabelText('Proposed Linked stop')).toHaveTextContent('Website linked stop');
  expect(screen.queryByText('[object Object]')).toBeNull();
});
it.each([true, false])('shared decision accept=%s retains schema10 and the exact v2 routing', async (accept) => {
  const session = await f.port.open(f.native),
    form = session.review(session.initial, session.initial.proposals[0].id);
  expect((await form.submit({ accept, note: 'Whole proposal' })).status).toBe(accept ? 'approved' : 'rejected');
  const journal = await bookingUnitReviewArchiveSnapshot(captureWriteSession());
  expect(journal.entries[0].row.schemaVersion).toBe(10);
  expect(parseBookingUnitReviewRow(journal.entries[0].row).format).toBe('family.booking-unit-review-intent.v2');
  expect(f.rpc.mock.calls.filter(([n]) => n === 'review_family_booking_unit_v1')).toHaveLength(0);
});
it('lost review responses preserve their exact original and do not approve twice', async () => {
  f.state.loseReview = true;
  const session = await f.port.open(f.native),
    form = session.review(session.initial, session.initial.proposals[0].id);
  await expect(form.submit({ accept: true, note: null })).rejects.toThrow();
  await form.submit({ accept: true, note: null });
  expect(f.rpc.mock.calls.filter(([n]) => n === 'review_family_booking_unit_v2')).toHaveLength(1);
});
it('ordinary admission requires the complete coherent save/review candidate', () => {
  expect(() => createFamilyPlannerCohort(f.repo, { ordinaryBookings: true, reportError: vi.fn() })).toThrow('complete');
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
  return <MReservationSheet planner={planner} onOpenExpense={legacy} />;
}
it.each(['desktop', 'phone'])(
  '%s actual form saves the address through v2 and never calls its raw writer',
  async (shell) => {
    render(shell === 'desktop' ? <Desktop /> : <Phone />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.update' })).not.toBeDisabled());
    fireEvent.change(screen.getByPlaceholderText('reservations.locationPlaceholder'), {
      target: { value: 'Actual native address' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'common.update' }));
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(legacy).not.toHaveBeenCalled();
    expect([...f.originals.values()][0].command.booking).toEqual({
      venue: { location_id: ctx().state.venue.location_id, address_text: 'Actual native address' },
    });
  }
);
it('retained current choices remain explicitly unlinkable', () => {
  const r = useTripStore.getState().reservations[0];
  const info = (
    r as typeof r & { family_booking_venue: { location: { deleted_at: string }; visit: { deleted_at: string } } }
  ).family_booking_venue;
  info.location.deleted_at = info.visit.deleted_at = '2026-12-01';
  expect(retainedBookingChoices(r).place.label).toContain('in Trash');
  expect(retainedBookingChoices(r).visit.label).toContain('in Trash');
});

it.each([false, true])('author withdrawal on a new sign-in preserves v2 routing; lost response=%s', async (lost) => {
  f.release();
  f.port.reset();
  f = await ordinaryBookingWebsiteFixture('author');
  f.state.sid = crypto.randomUUID();
  f.state.loseCancel = lost;
  const session = await f.port.open(f.native),
    q = session.initial.proposals[0];
  if (lost) await expect(session.withdraw(session.initial, q.id)).rejects.toThrow();
  const result = await session.withdraw(session.initial, q.id);
  expect(result.status).toBe('withdrawn');
  expect(f.writes()).toHaveLength(0);
  const journal = await bookingUnitArchiveSnapshot(captureWriteSession());
  expect(journal.entries[0].row.schemaVersion).toBe(9);
  expect(parseBookingUnitRow(journal.entries[0].row).command).toEqual(q.own_original);
});

it.each(['retained_complete', 'retained_stop_complete'] as const)(
  'real-service %s projects an explicit retained native choice',
  async (kind) => {
    const v = wire[kind],
      checked = await checkedCompletePlannerView(v, {
        trip_id: v.scope.trip_id,
        family_id: v.scope.family_id,
        user_id: v.scope.user_id,
        person_id: v.scope.person_id,
        layer: 'published',
      });
    const r = projectCompleteReservations(checked, await f.repo.views())[0],
      choices = retainedBookingChoices(r);
    expect(kind === 'retained_complete' ? choices.place.label : choices.visit.label).toContain('in Trash');
  }
);

it('a v2 proposal keeps the published booking unchanged and reports proposal submission', async () => {
  f.state.direct = false;
  const before = structuredClone(f.row()),
    form = await f.open();
  const result = await form.unit.save({ ...f.fields(), location: 'Only proposed address' }, [], selected());
  expect(result.status).toBe('proposed');
  expect(f.row()).toEqual(before);
  expect([...f.originals.values()][0].command.publication).toBe('propose');
});
it('opening refuses a venue state that differs from the served booking snapshot', async () => {
  const previous = f.rpc.getMockImplementation();
  f.rpc.mockImplementation(async (name, args) => {
    const result = await previous(name, args);
    if (name === 'get_family_booking_unit_context_v2')
      return {
        ...ctx(),
        state: { ...ctx().state, venue: { ...ctx().state.venue, address_text: 'Different served address' } },
      };
    return result;
  });
  await expect(f.open()).rejects.toThrow('changed');
  expect(await rows()).toHaveLength(0);
});
it('a v2 body cannot be mislabeled as a v1 queue row', async () => {
  f.state.loseSave = true;
  const form = await f.open();
  await expect(form.unit.save({ ...f.fields(), location: 'Original body' }, [], selected())).rejects.toThrow();
  const row = (await rows())[0];
  expect(() => parseBookingUnitRow({ ...row, schemaVersion: 7 })).toThrow();
  expect(() => parseBookingUnitRow({ ...row, schemaVersion: 11 })).toThrow();
});

it('new v2 work preserves an older terminal v1 original, row hash and proof byte for byte', async () => {
  const observation = ctx().observation;
  const p = bookingUnitIntent.parse({
    format: 'family.booking-unit-intent.v1',
    source_url: f.state.source,
    command: {
      ...wire.proposal,
      format: 'family.booking-unit.v1',
      operation_id: crypto.randomUUID(),
      scope: ctx().scope,
      observation: {
        trip_revision: observation.trip_revision,
        state_sha256: observation.state_sha256,
        roster_sha256: observation.roster_sha256,
      },
      booking: { notes: 'Previously retained v1 work' },
    },
  });
  const owner = captureWriteSession(),
    row = await retainBookingUnit(owner, p, f.native);
  await saveBookingUnitDecision(owner, await bookingUnitArchiveSnapshot(owner), row, {
    format: 'family.booking-unit-outcome.v1',
    current_scope: p.command.scope,
    trip_id: p.command.scope.trip_id,
    reservation_id: p.command.reservation_id,
    operation_id: p.command.operation_id,
    status: 'cancelled',
    acknowledgement: null,
  });
  const old = JSON.stringify((await bookingUnitArchiveSnapshot(owner)).entries[0]);
  const form = await f.open();
  await form.unit.save({ ...f.fields(), location: 'Next v2 address' }, [], selected());
  const after = await bookingUnitArchiveSnapshot(owner);
  expect(after.entries).toHaveLength(2);
  expect(JSON.stringify(after.entries.find((e) => e.id === p.command.operation_id))).toBe(old);
  expect(after.meta.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v8');
});
