import { extractBookingFiles } from '@family/backend/booking-import';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import wire from '../../../tests/helpers/fixtures/hotelBookingForms.json';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { openRetainedImportBookingSave } from './bookingImportNativeSave';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitArchiveSnapshot } from './bookingUnitQueue';
import { hotelBookingHeaderData, openingHotelBooking } from './hotelBookingDraft';
import { hotelLocationContext, hotelLocationIntent, type HotelLocationIntent } from './hotelLocationUnitContract';
import { createFamilyAxiosAdapter } from './transport';

let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
const adapter = api.defaults.adapter;
let sid: string,
  direct: boolean,
  childDirect: boolean,
  loseSave: boolean,
  loseCancel: boolean,
  failRefresh: boolean,
  native: number;
const originals = new Map<string, HotelLocationIntent>(),
  states = new Map<string, 'committed' | 'proposed' | 'cancelled'>();
const stays = new Set<string>(),
  arrivals = new Set<string>(),
  locations = new Set<string>();
const source = () => importOwner.source;
const scope = () => ({
  version: 1 as const,
  layer: 'published' as const,
  trip_id: importTrip,
  user_id: importOwner.user_id,
  family_id: importOwner.family_id,
  person_id: importOwner.person_id,
  session_id: sid,
});
const auth = async () => ({ user_id: importOwner.user_id, session_id: sid });
function context(reservation: unknown) {
  const base = JSON.parse(JSON.stringify(wire.saved_context).split(wire.saved_context.scope.trip_id).join(importTrip));
  return hotelLocationContext.parse({
    ...base,
    scope: scope(),
    action: 'create',
    reservation_id: reservation,
    state: null,
    linked_stay: null,
    hotel_venue: null,
    roster: [importOwner.person_id],
    stays: base.stays.map((s: object) => ({ ...s, booking: null })),
    native_controls: true,
    admission: { direct, propose: true },
    stay_admission: { direct: childDirect, propose: true },
    location_admission: { direct: childDirect, propose: true },
  });
}
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
function receipt(p: HotelLocationIntent, status: string) {
  return {
    format: 'family.booking-unit-receipt.v1',
    operation_id: p.command.operation_id,
    trip_id: importTrip,
    reservation_id: p.command.reservation_id,
    action: 'create',
    status,
    changed: status === 'committed',
    read_current_required: true,
  };
}
function outcome(p: HotelLocationIntent) {
  const status = states.get(p.command.operation_id) ?? 'unknown';
  return {
    format: 'family.booking-unit-outcome.v5',
    current_scope: scope(),
    operation_id: p.command.operation_id,
    trip_id: importTrip,
    reservation_id: p.command.reservation_id,
    status,
    acknowledgement: status === 'unknown' || status === 'cancelled' ? null : receipt(p, status),
  };
}
const hydrate = vi.fn(async () => {
  if (failRefresh) throw Error('Hotel refresh interrupted');
  const ids = (await fixture.repo.views()).ids;
  useTripStore.setState({
    reservations: [...originals.values()]
      .filter((p) => states.get(p.command.operation_id) === 'committed')
      .map(
        (p) =>
          ({
            id: ids.register('reservation', p.command.reservation_id),
            trip_id: native,
            type: 'hotel',
            title: p.command.booking.title,
            family_hotel_booking: { venue: p.command.booking.venue, companion: p.command.hotel },
            family_booking_allocation: { person_ids: p.command.travelers },
          }) as never
      ),
  });
});
beforeEach(async () => {
  _resetNetworkMode();
  setForcedOffline(false);
  installTestLocks();
  fixture = await familyImportFixture();
  sid = crypto.randomUUID();
  direct = true;
  childDirect = true;
  loseSave = false;
  loseCancel = false;
  failRefresh = false;
  originals.clear();
  states.clear();
  stays.clear();
  arrivals.clear();
  locations.clear();
  rpc.mockReset();
  hydrate.mockClear();
  native = (await fixture.repo.views()).ids.register('trip', importTrip);
  useTripStore.setState({ trip: { id: native } as never, reservations: [] });
  rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v5') return context(args.p_reservation_id);
    if (name === 'save_family_booking_unit_v5') {
      const p = hotelLocationIntent.parse({
        format: 'family.booking-unit-intent.v5',
        source_url: source(),
        command: args.p_command,
      });
      const row = await offlineDb.mutationQueue.get(p.command.operation_id),
        items = await offlineDb.familyImportItems.toArray();
      expect(row?.body).toEqual(p);
      expect(
        items.some(
          (i) =>
            (i.save as { format?: string; original?: { id: string } })?.format === 'family.import-booking-save.v2' &&
            (i.save as { original: { id: string } }).original.id === row?.id
        )
      ).toBe(true);
      originals.set(p.command.operation_id, p);
      const status = p.command.publication === 'direct' ? 'committed' : 'proposed';
      states.set(p.command.operation_id, status);
      if (status === 'committed') {
        if (p.command.hotel.kind === 'create') {
          stays.add(p.command.hotel.target.id);
          if (p.command.hotel.arrival.policy === 'ensure') arrivals.add(p.command.hotel.arrival.visit_id);
        }
        if (p.command.location.kind === 'create_manual') locations.add(p.command.location.location_id);
      }
      if (loseSave) {
        loseSave = false;
        throw Error('Hotel committed reply lost');
      }
      return receipt(p, status);
    }
    if (name === 'get_family_booking_unit_outcome_v5') {
      const p = hotelLocationIntent.parse({
        format: 'family.booking-unit-intent.v5',
        source_url: source(),
        command: args.p_command,
      });
      if (args.p_cancel) {
        states.set(p.command.operation_id, 'cancelled');
        if (loseCancel) {
          loseCancel = false;
          throw Error('Hotel withdrawal reply lost');
        }
      }
      return outcome(p);
    }
    throw Error('Unexpected hotel-import RPC ' + name);
  });
  api.defaults.adapter = createFamilyAxiosAdapter(createBookingUnitHandler(fixture.repo, { source, auth, rpc }));
});
afterEach(async () => {
  api.defaults.adapter = adapter;
  await fixture.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
  useTripStore.setState({ trip: null, reservations: [] });
});
async function review(options: { stay?: boolean; file?: boolean; expense?: boolean } = { stay: true }) {
  const node = {
    '@type': 'LodgingReservation',
    reservationNumber: 'HOTEL123',
    checkinTime: '2026-12-20',
    checkoutTime: '2026-12-23',
    totalPrice: '341.5000',
    priceCurrency: 'EUR',
    reservationFor: { name: 'Source hotel', address: 'Source hotel address' },
  };
  const files = [
    new File([`<script type="application/ld+json">${JSON.stringify(node)}</script>`], 'hotel.html', {
      type: 'text/html',
    }),
  ];
  const store = await openFamilyImportStore(fixture.repo, importTrip),
    jobId = `family-local-${crypto.randomUUID()}`;
  await store.create(jobId, files);
  const parsed = await extractBookingFiles(files),
    snapshot = await store.complete(jobId, { items: parsed.items.map(familyImportPreview), warnings: parsed.warnings }),
    row = snapshot.items[0];
  await store.review(jobId, row.id, 0, {
    kind: 'reviewed',
    item: row.original,
    followups: {
      attachDocumentIds: options.file ? [row.documentId] : [],
      createExpense: !!options.expense,
      createStay: !!options.stay,
    },
  });
  return { store, ref: { jobId, itemId: row.id, revision: 1 } };
}
const open = (ref: Parameters<typeof openRetainedImportBookingSave>[2]) =>
  openRetainedImportBookingSave(fixture.repo, importTrip, ref, { source, auth, hydrate, disposed: () => false });
async function form(ref: Parameters<typeof open>[0]) {
  const r = await open(ref);
  if (r.kind !== 'form' || !r.form.unit?.hotel) throw Error('Expected hotel form');
  return { ...r, unit: r.form.unit, hotel: r.form.unit.hotel };
}
function fields(editor: Awaited<ReturnType<typeof form>>, createStay = true) {
  const draft = openingHotelBooking(editor.hotel);
  Object.assign(draft, {
    dates: { start_date: '2026-12-20', end_date: '2026-12-23' },
    venue_address: 'Source hotel address',
    location_action: 'create_manual',
    location_label: 'Reviewed hotel',
    location_address: 'Reviewed hotel address',
    latitude: '40.12345678',
    longitude: '-73.12345678',
  });
  draft.venue_location_id = draft.new_location_id;
  if (createStay)
    Object.assign(draft, {
      stay_action: 'create',
      stay_location_id: draft.new_location_id,
      date_kind: 'civil',
      arrival_date: '2026-12-20',
      departure_date: '2026-12-23',
      check_in_time: '15:30:01',
      check_in_window_end: '01:30:09',
      check_out_time: '11:00:13',
      window_next_day: true,
      time_zone: 'America/New_York',
      stay_notes: 'Reviewed stay notes',
      arrival_policy: 'ensure',
    });
  return {
    ...hotelBookingHeaderData({
      type: 'hotel',
      title: editor.reviewed.title,
      status: 'pending',
      confirmation_number: editor.reviewed.confirmation_number,
    }),
    family_hotel: draft,
  };
}
const saves = () => rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v5');
const onlyOriginal = () => {
  const value = [...originals.values()][0];
  if (!value) throw Error('Missing committed fixture original');
  return value;
};

it('retains and dispatches the hotel, civil stay, arrival, place and travelers in one complete v5 operation', async () => {
  const { store, ref } = await review(),
    editor = await form(ref),
    data = fields(editor);
  const person = (await fixture.repo.views()).ids.register('person', importOwner.person_id);
  expect((await editor.unit.save(data, [], [person])).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(stays.size).toBe(1);
  expect(arrivals.size).toBe(1);
  expect(locations.size).toBe(1);
  const p = onlyOriginal();
  expect(p.command).toMatchObject({
    travelers: [importOwner.person_id],
    booking: {
      type: 'hotel',
      confirmation_code: 'HOTEL123',
      dates: { start_date: '2026-12-20', end_date: '2026-12-23' },
    },
    hotel: {
      kind: 'create',
      target: {
        dates: { kind: 'civil', arrival_date: '2026-12-20', departure_date: '2026-12-23' },
        check_in_time: '15:30:01',
        check_in_window_end: '01:30:09',
        check_in_window_end_day_offset: 1,
        check_out_time: '11:00:13',
      },
    },
    location: { kind: 'create_manual', coordinates: { latitude: '40.12345678', longitude: '-73.12345678' } },
  });
  const retained = await store.read(ref.jobId);
  expect(retained.items[0].save).toMatchObject({
    format: 'family.import-booking-save.v2',
    original: { schemaVersion: 15 },
  });
  expect(retained.items[0].original.metadata).toMatchObject({ price: '341.5000', priceCurrency: 'EUR' });
  expect((await bookingUnitArchiveSnapshot(captureWriteSession())).entries).toHaveLength(1);
  editor.close();
});
it('lost committed replies recover the identical hotel and all child identities after a database reopen', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  loseSave = true;
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('Hotel committed reply lost');
  editor.close();
  const p = structuredClone(onlyOriginal());
  const contexts = rpc.mock.calls.filter(([n]) => n.includes('context')).length;
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  const recovered = await open(ref);
  if (recovered.kind !== 'recovery') throw Error('Expected recovery');
  expect(recovered.original.body).toEqual(p);
  expect((await recovered.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(rpc.mock.calls.filter(([n]) => n.includes('context'))).toHaveLength(contexts);
  expect(stays.size).toBe(1);
  expect(arrivals.size).toBe(1);
  expect(locations.size).toBe(1);
  recovered.close();
});
it.each(['missing', 'unrequested'] as const)(
  'the %s new-stay choice refuses before queuing or dispatch',
  async (kind) => {
    const { store, ref } = await review({ stay: kind === 'missing' }),
      editor = await form(ref),
      data = fields(editor, kind !== 'missing');
    await expect(editor.unit.save(data, [], [])).rejects.toThrow('new-stay choice');
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
    editor.close();
  }
);
it('can save an explicitly independent hotel without inventing a stay', async () => {
  const { ref } = await review({ stay: false }),
    editor = await form(ref);
  await editor.unit.save(fields(editor, false), [], []);
  expect(onlyOriginal().command.hotel.kind).toBe('retain');
  expect(stays.size).toBe(0);
  editor.close();
});
it('links an available existing stay without treating it as a request to create another stay', async () => {
  const { ref } = await review({ stay: false }),
    editor = await form(ref),
    data = fields(editor, false),
    stay = editor.hotel.stays[0];
  if (!stay) throw Error('Missing source-owned stay choice');
  Object.assign(data.family_hotel, {
    stay_action: 'link',
    stay_id: stay.calendar.stay_id,
    location_action: 'retain',
    venue_location_id: stay.location.id,
  });
  await editor.unit.save(data, [], []);
  expect(onlyOriginal().command.hotel).toMatchObject({ kind: 'link', stay_id: stay.calendar.stay_id });
  expect(stays.size).toBe(0);
  expect(locations.size).toBe(0);
  editor.close();
});
it('a failed local binding write rolls back the entire queued hotel original before any child dispatch', async () => {
  const { store, ref } = await review(),
    editor = await form(ref),
    data = fields(editor);
  vi.spyOn(offlineDb.familyImportItems, 'update').mockRejectedValueOnce(Error('Hotel binding quota'));
  await expect(editor.unit.save(data, [], [])).rejects.toThrow('Hotel binding quota');
  expect(saves()).toHaveLength(0);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await store.read(ref.jobId)).job.format).toBe('family.import-review.v1');
  await editor.unit.save(data, [], []);
  expect(saves()).toHaveLength(1);
  expect(stays.size).toBe(1);
  editor.close();
});
it('two hotel import forms cannot allocate duplicate bookings, stays, arrivals or places', async () => {
  const { ref } = await review(),
    one = await form(ref),
    two = await form(ref);
  const results = await Promise.allSettled([one.unit.save(fields(one), [], []), two.unit.save(fields(two), [], [])]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(saves()).toHaveLength(1);
  expect(stays.size).toBe(1);
  expect(arrivals.size).toBe(1);
  expect(locations.size).toBe(1);
  one.close();
  two.close();
});
it('mixed child permissions require one explicit permitted proposal for the whole imported hotel', async () => {
  childDirect = false;
  const { ref } = await review(),
    editor = await form(ref),
    data = fields(editor);
  await expect(editor.unit.save(data, [], [])).rejects.toThrow('permissions');
  expect(saves()).toHaveLength(0);
  data.family_hotel.publication = 'propose';
  expect((await editor.unit.save(data, [], [])).status).toBe('proposed');
  expect(stays.size + arrivals.size + locations.size).toBe(0);
  expect(onlyOriginal().command.publication).toBe('propose');
  editor.close();
});
it('a proposed hotel withdrawal with a lost reply recovers without any child publication', async () => {
  direct = false;
  childDirect = false;
  const { ref } = await review(),
    editor = await form(ref),
    data = fields(editor);
  await editor.unit.save(data, [], []);
  editor.close();
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw Error('Expected recovery');
  loseCancel = true;
  await expect(resumed.recovery.cancel()).rejects.toThrow('Hotel withdrawal reply lost');
  resumed.close();
  const again = await open(ref);
  if (again.kind !== 'recovery') throw Error('Expected recovery');
  expect((await again.recovery.retry()).status).toBe('cancelled');
  expect(saves()).toHaveLength(1);
  expect(stays.size + arrivals.size + locations.size).toBe(0);
  again.close();
});
it('later sign-ins can check or cancel but cannot submit an unknown hotel original', async () => {
  const { ref } = await review(),
    editor = await form(ref),
    implementation = rpc.getMockImplementation();
  if (!implementation) throw Error('Missing RPC fixture');
  rpc.mockImplementation(async (name, args) =>
    name === 'save_family_booking_unit_v5'
      ? Promise.reject(Error('Hotel request interrupted'))
      : implementation(name, args)
  );
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('Hotel request interrupted');
  editor.close();
  sid = crypto.randomUUID();
  invalidateOfflineSession();
  rpc.mockImplementation(implementation);
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw Error('Expected recovery');
  expect((await resumed.recovery.check()).status).toBe('unknown');
  await expect(resumed.recovery.retry()).rejects.toThrow('earlier sign-in');
  expect((await resumed.recovery.cancel()).status).toBe('cancelled');
  expect(originals.size).toBe(0);
  expect(stays.size + arrivals.size + locations.size).toBe(0);
  resumed.close();
});
it('a failed confirmed Trip refresh preserves all child identities for recovery', async () => {
  const { ref } = await review(),
    editor = await form(ref);
  failRefresh = true;
  await expect(editor.unit.save(fields(editor), [], [])).rejects.toThrow('confirmed');
  editor.close();
  failRefresh = false;
  const resumed = await open(ref);
  if (resumed.kind !== 'recovery') throw Error('Expected recovery');
  expect((await resumed.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(stays.size).toBe(1);
  resumed.close();
});
it.each([{ file: true }, { expense: true }])(
  'a requested %j companion refuses the whole imported hotel before booking protocol calls',
  async (option) => {
    const { store, ref } = await review({ ...option, stay: true });
    await expect(open(ref)).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
    expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
  }
);
it('hotel stay fractions refuse instead of being rounded by the time(0) schema', async () => {
  const { ref, store } = await review(),
    editor = await form(ref),
    data = fields(editor);
  data.family_hotel.check_in_time = '15:30:01.123456';
  await expect(editor.unit.save(data, [], [])).rejects.toThrow();
  expect(saves()).toHaveLength(0);
  expect((await store.read(ref.jobId)).items[0].original.confirmation_number).toBe('HOTEL123');
  editor.close();
});
it('numbered stays preserve undated Trip days and keep independent booking dates blank', async () => {
  const { ref } = await review(),
    editor = await form(ref),
    data = fields(editor),
    days = editor.hotel.days;
  Object.assign(data.family_hotel, {
    dates: { start_date: null, end_date: null },
    date_kind: 'trip_days',
    arrival_day_id: days[0].id,
    departure_day_id: days[2].id,
  });
  await editor.unit.save(data, [], []);
  expect(onlyOriginal().command).toMatchObject({
    booking: { dates: { start_date: null, end_date: null } },
    hotel: {
      kind: 'create',
      target: {
        dates: {
          kind: 'trip_days',
          arrival: { id: days[0].id, civil_day: null },
          departure: { id: days[2].id, civil_day: null },
        },
      },
    },
  });
  editor.close();
});
it('a hotel binding cannot be relabeled as the older ordinary-only import format', async () => {
  const { ref, store } = await review(),
    editor = await form(ref);
  await editor.unit.save(fields(editor), [], []);
  editor.close();
  const item = (await store.read(ref.jobId)).items[0];
  await offlineDb.familyImportItems.update(ref.itemId, {
    save: { ...(item.save as object), format: 'family.import-booking-save.v1' },
  });
  const before = rpc.mock.calls.length;
  await expect(open(ref)).rejects.toThrow('protocol');
  expect(rpc.mock.calls).toHaveLength(before);
  expect(saves()).toHaveLength(1);
});
it.each(['source', 'closed', 'view'] as const)(
  'a retired hotel import form after %s cannot begin a booking or child save',
  async (action) => {
    const { ref } = await review(),
      editor = await form(ref),
      data = fields(editor);
    if (action === 'source') await fixture.switchTo({ ...importOwner, source: 'http://localhost:55331' });
    if (action === 'closed') editor.close();
    if (action === 'view') useTripStore.setState({ trip: { id: native + 1 } as never });
    await expect(editor.unit.save(data, [], [])).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    editor.close();
  }
);

it('a missing stay choice can be corrected in the same form before any original is frozen', async () => {
  const { ref, store } = await review(),
    editor = await form(ref);
  await expect(editor.unit.save(fields(editor, false), [], [])).rejects.toThrow('new-stay choice');
  expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
  expect((await editor.unit.save(fields(editor, true), [], [])).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  expect(stays.size).toBe(1);
  editor.close();
});
