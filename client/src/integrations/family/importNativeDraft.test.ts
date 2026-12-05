import { extractBookingFiles } from '@family/backend/booking-import';
import { fireEvent, render, screen } from '@testing-library/react';
import type { BookingImportPreviewItem } from '@trek/shared';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importDocument, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { transportFixture } from '../../../tests/helpers/familyTransportDocuments';
import hotelWire from '../../../tests/helpers/fixtures/hotelBookingForms.json';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { installReadOnlySession } from '../../db/readOnlySession';
import { useTripStore } from '../../store/tripStore';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { checkedImportBookingBinding, retainImportedBookingUnit } from './bookingImportSaveBinding';
import { importSourceFields, type ImportSourceCheck } from './bookingImportSourceReview';
import { checkedImportTransportBinding, retainImportedTransportDocument } from './bookingImportTransportBinding';
import { bookingUnitOriginal } from './bookingUnitVersions';
import { FamilyImportSourceReview } from './FamilyImportSourceReview';
import {
  checkedNativeContext,
  type ImportNativeContext,
  type ImportNativeDraft,
  type ImportNativePayload,
} from './importNativeDraftContract';
import { createImportSourceReviewPort } from './importSourceReviewPort';
import { transportDocumentIntent } from './transportDocumentOperations';

const id = (n: number) => `e1200000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let f: Awaited<ReturnType<typeof familyImportFixture>>, native: number, sid: string;
const scope = () => ({
  version: 1,
  layer: 'published',
  trip_id: importTrip,
  user_id: importOwner.user_id,
  family_id: importOwner.family_id,
  person_id: importOwner.person_id,
  session_id: sid,
});
const days = () => [1, 2, 3].map((n) => ({ id: id(n), day_index: n, civil_day: null, trip_id: importTrip }));
function context(kind: ImportNativeContext['kind'] = 'ordinary'): ImportNativeContext {
  if (kind === 'transport')
    return checkedNativeContext({
      kind,
      context: {
        format: 'family.transport-document-context.v1',
        scope: scope(),
        mode: 'create',
        reservation_id: null,
        state: null,
        observation: { trip_revision: 1, state_sha256: null },
        admission: { save: true },
        native_controls: false,
      },
      days: days().map(({ trip_id: _trip, ...d }) => d),
    });
  if (kind === 'hotel') {
    const c = JSON.parse(
      JSON.stringify(hotelWire.new_context).split(hotelWire.new_context.scope.trip_id).join(importTrip)
    );
    return checkedNativeContext({
      kind,
      context: {
        ...c,
        scope: scope(),
        reservation_id: crypto.randomUUID(),
        roster: [importOwner.person_id],
        days: days(),
        native_controls: true,
        admission: { direct: true, propose: true },
        stay_admission: { direct: true, propose: true },
        location_admission: { direct: true, propose: true },
      },
    });
  }
  return checkedNativeContext({
    kind,
    context: {
      format: 'family.booking-unit-context.v3',
      scope: scope(),
      reservation_id: crypto.randomUUID(),
      action: 'create',
      state: null,
      roster: [importOwner.person_id],
      days: days(),
      native_controls: true,
      references: { locations: [], visits: [] },
      admission: { direct: true, propose: true },
      observation: {
        trip_revision: 1,
        state_sha256: 'a'.repeat(64),
        roster_sha256: 'b'.repeat(64),
        references_sha256: 'c'.repeat(64),
        days_sha256: 'd'.repeat(64),
      },
    },
  });
}
beforeEach(async () => {
  f = await familyImportFixture();
  sid = crypto.randomUUID();
  native = (await f.repo.views()).ids.register('trip', importTrip);
  useTripStore.setState({ trip: { id: native } as never });
});
afterEach(async () => {
  await f.close();
  vi.restoreAllMocks();
  useTripStore.setState({ trip: null });
});
async function retained(
  type = 'event',
  extra: Partial<BookingImportPreviewItem> = {},
  decisions: Record<string, { decision: ImportSourceCheck['decision']; note: string }> = {},
  stay = false,
  second = false
) {
  const store = await openFamilyImportStore(f.repo, importTrip),
    jobId = `family-local-${crypto.randomUUID()}`,
    files = [importDocument()];
  await store.create(jobId, files);
  const parsed = await extractBookingFiles(files),
    preview = { ...familyImportPreview(parsed.items[0], 0), type, ...extra };
  const snapshot = await store.complete(jobId, {
      items: second
        ? [preview, { ...preview, title: 'Second item', source: { ...preview.source, index: 1 } }]
        : [preview],
      warnings: [],
    }),
    row = snapshot.items[0];
  const checks = importSourceFields(row.original).map((field) => ({
    path: field.path,
    decision: 'use' as const,
    note: '',
    ...decisions[field.path],
  }));
  await store.reviewSource(jobId, row.id, 0, checks, { attachDocumentIds: [], createExpense: false, createStay: stay });
  const secondRef = second ? { jobId, itemId: snapshot.items[1].id, revision: 1 } : undefined;
  if (secondRef)
    await store.reviewSource(jobId, secondRef.itemId, 0, checks, {
      attachDocumentIds: [],
      createExpense: false,
      createStay: stay,
    });
  return { store, ref: { jobId, itemId: row.id, revision: 1 }, secondRef, row: (await store.read(jobId)).items[0] };
}
const ordinary = (d: ImportNativeDraft) => {
  if (d.payload.kind !== 'ordinary') throw Error('Expected ordinary draft');
  return d.payload;
};
const hotel = (d: ImportNativeDraft) => {
  if (d.payload.kind !== 'hotel') throw Error('Expected hotel draft');
  return d.payload;
};
const transport = (d: ImportNativeDraft) => {
  if (d.payload.kind !== 'transport') throw Error('Expected transport draft');
  return d.payload;
};
const part = (p: string[]) => JSON.stringify(p);

it('coordinate text preserves negative zero and small decimal values without scientific notation or rounding', async () => {
  const points = endpoints();
  points[0].lat = -0;
  points[0].lng = 1e-7;
  const { store, ref } = await retained('flight', { endpoints: points }),
    d = (await store.nativeDraft.open(ref, context('transport'))).draft;
  expect(transport(d).document.route.endpoints[0]).toMatchObject({ latitude: '-0', longitude: '0.0000001' });
});

it('hotel draft retention keeps an incomplete reversed range instead of treating it as a valid save', async () => {
  const { store, ref } = await retained('hotel'),
    c = context('hotel'),
    d = (await store.nativeDraft.open(ref, c)).draft,
    p = hotel(d);
  p.hotel.dates = { start_date: '2026-12-30', end_date: '2026-12-01' };
  p.hotel.check_in_time = '15:';
  const kept = await store.nativeDraft.keep(ref, 1, p, c);
  expect(hotel(kept).hotel.dates).toEqual(p.hotel.dates);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each(['hotel', 'transport'] as const)('cannot replace allocated %s identities through draft edits', async (kind) => {
  const { store, ref } = await retained(kind === 'hotel' ? 'hotel' : 'flight'),
    c = context(kind),
    d = (await store.nativeDraft.open(ref, c)).draft;
  if (d.payload.kind === 'hotel') d.payload.hotel.new_stay_id = crypto.randomUUID();
  if (d.payload.kind === 'transport') d.payload.document.reservation_id = crypto.randomUUID();
  await expect(store.nativeDraft.keep(ref, 1, d.payload, c)).rejects.toThrow('identit');
  expect((await store.nativeDraft.open(ref, c)).draft.revision).toBe(1);
});
it('unknown draft fields are refused rather than stripped or promoted into a companion save', async () => {
  const { store, ref } = await retained(),
    c = context(),
    d = (await store.nativeDraft.open(ref, c)).draft;
  await expect(store.nativeDraft.keep(ref, 1, { ...d.payload, expense: { amount: '12.50' } }, c)).rejects.toThrow();
  expect((await store.nativeDraft.open(ref, c)).draft).toEqual(d);
});
it('native preparation requires a complete source receipt and does not upgrade an unchecked job', async () => {
  const { store, ref, row } = await retained();
  await store.review(ref.jobId, ref.itemId, 1, {
    kind: 'reviewed',
    item: row.original,
    followups: { attachDocumentIds: [], createExpense: false, createStay: false },
  });
  await expect(store.nativeDraft.open({ ...ref, revision: 2 }, context())).rejects.toThrow('source review');
  expect((await store.read(ref.jobId)).job.format).toBe('family.import-review.v1');
});
it.each(['actor', 'trip', 'admission'] as const)(
  'an incompatible native %s context cannot allocate a draft',
  async (reason) => {
    const { store, ref } = await retained(),
      c = context();
    if (c.kind !== 'ordinary') throw Error('Ordinary expected');
    if (reason === 'actor') c.context.scope.user_id = crypto.randomUUID();
    if (reason === 'trip') c.context.scope.trip_id = crypto.randomUUID();
    if (reason === 'admission') c.context.admission = { direct: false, propose: false };
    await expect(store.nativeDraft.open(ref, c)).rejects.toThrow();
    expect((await store.read(ref.jobId)).items[0].nativeDraft).toBeUndefined();
  }
);
it('an over-limit source route is refused intact instead of becoming a partial two-stop draft', async () => {
  const point = endpoints()[0],
    points = Array.from({ length: 65 }, (_, i) => ({
      ...point,
      sequence: i,
      role: i === 0 ? ('from' as const) : i === 64 ? ('to' as const) : ('stop' as const),
    }));
  const { store, ref } = await retained('flight', { endpoints: points });
  await expect(store.nativeDraft.open(ref, context('transport'))).rejects.toThrow('No partial route');
  expect((await store.read(ref.jobId)).items[0].original.endpoints).toHaveLength(65);
});
it('the source screen freezes source choices and offers draft resume without claiming a saved booking', async () => {
  const { store, ref } = await retained();
  await store.nativeDraft.open(ref, context());
  const port = createImportSourceReviewPort(f.repo, {
    qualified: true,
    source: () => importOwner.source,
    disposed: () => false,
  });
  render(createElement(FamilyImportSourceReview, { port, tripId: importTrip, onContinue: async () => {} }));
  fireEvent.click(await screen.findByRole('button', { name: /Open import/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Original event/ }));
  expect(await screen.findByRole('button', { name: 'Resume native booking details' })).toBeEnabled();
  expect(screen.getByRole('group', { name: 'Check each extracted field' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Skip this item…' })).not.toBeInTheDocument();
  expect(screen.queryByText(/original save operation/)).not.toBeInTheDocument();
});

it('maps ordinary midnight/seconds and explicit offset while leaving named zone and missing end unset', async () => {
  const { store, ref, row } = await retained(),
    c = context(),
    result = await store.nativeDraft.open(ref, c),
    p = ordinary(result.draft);
  expect(p.header.title).toBe('Original event');
  expect(p.timing).toMatchObject({
    time_zone: null,
    start: { date: { kind: 'civil', value: '2026-12-20' }, local_time: '00:00:30', utc_offset: '+01:00' },
    end: { date: { kind: 'unspecified' }, local_time: null, utc_offset: null },
  });
  expect(p.travelers).toEqual([]);
  expect(p.venue).toEqual({ location_id: null, address: null, visit_id: null });
  const saved = await store.read(ref.jobId);
  expect(saved.job).toMatchObject({ format: 'family.import-review.v3', draftItemIds: [ref.itemId], boundItemIds: [] });
  expect(saved.items[0].original).toEqual(row.original);
  expect(saved.items[0].followups?.createExpense).toBe(false);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it.each([null, '2026-12-20', '2026-12-20T00:00', '2026-12-20T00:00:30.123456Z', '2026-12-20T00:00:30.123456789-00:00'])(
  'keeps %s source precision and absence without inventing an instant',
  async (value) => {
    const { store, ref } = await retained('event', { reservation_time: value });
    const p = ordinary((await store.nativeDraft.open(ref, context())).draft);
    expect(p.timing.time_zone).toBeNull();
    if (value === null) expect(p.timing.start.date.kind).toBe('unspecified');
    if (value === '2026-12-20') expect(p.timing.start.local_time).toBeNull();
    if (value?.includes('123456789')) {
      expect(p.timing.start.local_time).toBe('00:00:30.123456789');
      expect(p.timing.start.utc_offset).toBeNull();
    }
    if (value?.endsWith('Z')) expect(p.timing.start.utc_offset).toBe('+00:00');
  }
);
it('keeps end-only dates independent and does not manufacture a starting date', async () => {
  const { store, ref } = await retained('event', {
    reservation_time: null,
    reservation_end_time: '2026-12-23T01:02:03-0500',
  });
  const p = ordinary((await store.nativeDraft.open(ref, context())).draft);
  expect(p.timing.start.date.kind).toBe('unspecified');
  expect(p.timing.end).toMatchObject({
    date: { kind: 'civil', value: '2026-12-23' },
    local_time: '01:02:03',
    utc_offset: '-05:00',
  });
});
it('correction notes are not parsed as replacement fields and omissions cannot be reintroduced by aliases', async () => {
  const { store, ref } = await retained(
    'hotel',
    {
      location: 'Hotel address',
      confirmation_number: 'ABC',
      _accommodation: { check_in: '2026-12-20', confirmation: 'ABC' },
    },
    {
      [part(['title'])]: { decision: 'correct', note: 'Use a new title after discussion' },
      [part(['confirmation_number'])]: { decision: 'leave_unset', note: 'Do not store this code' },
    }
  );
  const d = (await store.nativeDraft.open(ref, context('hotel'))).draft,
    p = hotel(d);
  expect(p.header.title).toBe('');
  expect(p.header.confirmation_number).toBeNull();
  expect(p.hotel.venue_address).toBe('Hotel address');
  expect(d.projection.issues.some((i) => i.message === 'Use a new title after discussion')).toBe(true);
});
it('retains conflicting aliases without choosing an address or calendar date silently', async () => {
  const { store, ref } = await retained('hotel', {
    reservation_time: '2026-12-20',
    location: 'First address',
    _venue: { name: 'Hotel name', address: 'Second address' },
    _accommodation: { check_in: '2026-12-21' },
  });
  const d = (await store.nativeDraft.open(ref, context('hotel'))).draft;
  expect(hotel(d).hotel.venue_address).toBe('');
  expect(hotel(d).hotel.dates.start_date).toBeNull();
  expect(d.projection.issues.filter((i) => i.message.includes('aliases disagree')).length).toBeGreaterThanOrEqual(2);
});
it('keeps hotel fractional guidance exact as an unresolved choice and never guesses a location or named zone', async () => {
  const { store, ref } = await retained(
    'hotel',
    {
      reservation_time: '2026-12-20T15:30:01.123456+01:00',
      reservation_end_time: '2026-12-23T11:00:03',
      _venue: { name: 'Hotel', address: 'Address' },
    },
    {},
    true
  );
  const d = (await store.nativeDraft.open(ref, context('hotel'))).draft,
    p = hotel(d);
  expect(p.hotel).toMatchObject({
    stay_action: 'create',
    date_kind: 'civil',
    arrival_date: '2026-12-20',
    departure_date: '2026-12-23',
    check_in_time: '15:30:01.123456',
    check_out_time: '11:00:03',
    time_zone: '',
    venue_location_id: '',
    location_action: 'retain',
  });
  expect(d.projection.issues.some((i) => i.message.includes('no rounding'))).toBe(true);
});
it('earlier reviewed edits stay retained and require a native choice rather than being overwritten', async () => {
  const { store, ref, row } = await retained();
  await store.review(ref.jobId, ref.itemId, 1, {
    kind: 'reviewed',
    item: { ...row.original, title: 'Earlier correction' },
    followups: { attachDocumentIds: [], createExpense: false, createStay: false },
  });
  const checks = importSourceFields(row.original).map((v) => ({ path: v.path, decision: 'use' as const, note: '' }));
  await store.reviewSource(ref.jobId, ref.itemId, 2, checks, {
    attachDocumentIds: [],
    createExpense: false,
    createStay: false,
  });
  const r = { ...ref, revision: 3 },
    d = (await store.nativeDraft.open(r, context())).draft;
  expect(ordinary(d).header.title).toBe('');
  expect(d.projection.issues.some((i) => i.message.includes('Earlier reviewed'))).toBe(true);
  expect((await store.read(ref.jobId)).items[0].reviewed?.title).toBe('Earlier correction');
});
const endpoints = () => [
  {
    role: 'from' as const,
    sequence: 0,
    name: 'Departure',
    code: 'AAA',
    lat: 1.25,
    lng: -2.75,
    timezone: null,
    local_time: '00:00:30.123456',
    local_date: '2026-12-20',
  },
  {
    role: 'to' as const,
    sequence: 1,
    name: 'Arrival',
    code: 'BBB',
    lat: null,
    lng: null,
    timezone: null,
    local_time: '08:09',
    local_date: null,
  },
];
it('maps routes with stable native child IDs, local arrival intent and source coordinates without airport matching', async () => {
  const { store, ref } = await retained('flight', {
    reservation_time: '2026-12-20T00:00:30.123456+01:00',
    reservation_end_time: null,
    endpoints: endpoints(),
  });
  const d = (await store.nativeDraft.open(ref, context('transport'))).draft,
    p = transport(d);
  expect(p.document.route.endpoints[0]).toMatchObject({
    name: 'Departure',
    code: 'AAA',
    latitude: '1.25',
    longitude: '-2.75',
    source: { kind: 'manual' },
  });
  expect(p.document.schedule.legs[0].arrival).toEqual({
    date: { kind: 'unspecified' },
    local_time: '08:09',
    time_zone: null,
    utc_offset: null,
  });
  expect(p.document.route.legs[0].carrier).toEqual({ kind: 'manual' });
  expect(p.document.schedule.legs[0].departure.utc_offset).toBe('+01:00');
  const again = (await store.nativeDraft.open(ref, context('transport'))).draft;
  expect(again).toEqual(d);
});
it('intermediate stop clocks are not invented as both arrival and departure', async () => {
  const points = endpoints(),
    end = { ...points[1], sequence: 2 };
  points[1] = { ...points[1], role: 'stop' as never, local_date: '2026-12-21' };
  points.push(end);
  const { store, ref } = await retained('train', { reservation_time: null, endpoints: points }),
    d = (await store.nativeDraft.open(ref, context('transport'))).draft,
    p = transport(d);
  expect(p.document.schedule.legs).toHaveLength(2);
  expect(p.document.schedule.legs[0].arrival.local_time).toBeNull();
  expect(p.document.schedule.legs[1].departure.local_time).toBeNull();
  expect(d.projection.issues.some((i) => i.message.includes('intermediate stop'))).toBe(true);
});
it('incomplete edits survive cold reopen with source, provenance and all allocated IDs unchanged', async () => {
  const { store, ref } = await retained('flight', { endpoints: endpoints() }),
    c = context('transport'),
    opened = await store.nativeDraft.open(ref, c),
    payload = structuredClone(opened.draft.payload),
    p = payload as Extract<ImportNativePayload, { kind: 'transport' }>;
  p.document.header.title = '';
  p.document.route.endpoints[0].latitude = '-';
  p.document.route.endpoints[0].longitude = null;
  p.document.schedule.legs[0].departure.local_time = '09:';
  p.document.schedule.legs[0].departure.utc_offset = '+';
  const kept = await store.nativeDraft.keep(ref, 1, payload, c);
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  const restored = (await (await openFamilyImportStore(f.repo, importTrip)).nativeDraft.open(ref, c)).draft;
  expect(restored).toEqual(kept);
  expect(restored.projection).toEqual(opened.draft.projection);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('two draft editors cannot overwrite newer fields even when their source revision is identical', async () => {
  const { store, ref } = await retained(),
    c = context(),
    d = (await store.nativeDraft.open(ref, c)).draft;
  const a = structuredClone(d.payload),
    b = structuredClone(d.payload);
  ordinary({ ...d, payload: a }).header.title = 'First';
  ordinary({ ...d, payload: b }).header.title = 'Second';
  const result = await Promise.allSettled([store.nativeDraft.keep(ref, 1, a, c), store.nativeDraft.keep(ref, 1, b, c)]);
  expect(result.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect((await store.nativeDraft.open(ref, c)).draft.revision).toBe(2);
});
it('source decisions cannot overwrite or skip a retained native draft', async () => {
  const { store, ref } = await retained();
  await store.nativeDraft.open(ref, context());
  await expect(store.review(ref.jobId, ref.itemId, 1, { kind: 'skipped' })).rejects.toThrow('review changed');
  expect((await store.read(ref.jobId)).items[0].nativeDraft).toBeDefined();
});
it('new context observations preserve the draft but require explicit revalidation before further edits', async () => {
  const { store, ref } = await retained(),
    c = context(),
    before = await store.nativeDraft.open(ref, c),
    newContext = structuredClone(c);
  newContext.context.observation.trip_revision++;
  const resumed = await store.nativeDraft.open(ref, newContext);
  expect(resumed.contextMatches).toBe(false);
  expect(resumed.draft).toEqual(before.draft);
  await expect(store.nativeDraft.keep(ref, 1, before.draft.payload, newContext)).rejects.toThrow(
    'explicitly revalidate'
  );
  const next = await store.nativeDraft.revalidate(ref, 1, before.draft.payload, newContext, {
    confirmContext: true,
    acknowledgedDayChanges: [],
  });
  expect(next.payload).toEqual(before.draft.payload);
  expect((await store.nativeDraft.open(ref, newContext)).contextMatches).toBe(true);
});
it('different form allocation IDs do not reseed a retained creation draft', async () => {
  const { store, ref } = await retained(),
    a = await store.nativeDraft.open(ref, context()),
    b = await store.nativeDraft.open(ref, context());
  expect(b.contextMatches).toBe(true);
  expect(b.draft).toEqual(a.draft);
});
it('a new sign-in context requires revalidation and cannot discard or replace the editable draft', async () => {
  const { store, ref } = await retained(),
    c = context(),
    d = (await store.nativeDraft.open(ref, c)).draft;
  invalidateOfflineSession();
  const fresh = await openFamilyImportStore(f.repo, importTrip),
    next = structuredClone(c);
  next.context.scope.session_id = crypto.randomUUID();
  const resumed = await fresh.nativeDraft.open(ref, next);
  expect(resumed.contextMatches).toBe(false);
  expect(resumed.draft).toEqual(d);
  await expect(store.nativeDraft.keep(ref, 1, d.payload, c)).rejects.toThrow();
});
it.each(['traveler', 'location', 'visit', 'day'] as const)(
  'refuses an unobserved %s identity while retaining the last draft',
  async (kind) => {
    const { store, ref } = await retained(),
      c = context(),
      d = (await store.nativeDraft.open(ref, c)).draft,
      p = ordinary(d);
    if (kind === 'traveler') p.travelers = [crypto.randomUUID()];
    if (kind === 'location') p.venue.location_id = crypto.randomUUID();
    if (kind === 'visit') p.venue.visit_id = crypto.randomUUID();
    if (kind === 'day') p.timing.start.date = { kind: 'day', day_id: crypto.randomUUID(), observed_civil_day: null };
    await expect(store.nativeDraft.keep(ref, 1, p, c)).rejects.toThrow();
    expect((await store.nativeDraft.open(ref, c)).draft.revision).toBe(1);
  }
);
it('hotel numbered-day revalidation requires exact acknowledgement if chosen dates changed', async () => {
  const { store, ref } = await retained('hotel', { reservation_time: null }, {}, true),
    c = context('hotel'),
    d = (await store.nativeDraft.open(ref, c)).draft,
    p = hotel(d);
  p.hotel.date_kind = 'trip_days';
  p.hotel.arrival_day_id = id(1);
  p.hotel.departure_day_id = id(3);
  const kept = await store.nativeDraft.keep(ref, 1, p, c),
    next = structuredClone(c);
  if (next.kind !== 'hotel') throw Error('Hotel expected');
  next.context.days[0].civil_day = '2026-12-20';
  next.context.observation.trip_revision++;
  await expect(
    store.nativeDraft.revalidate(ref, 2, kept.payload, next, { confirmContext: true, acknowledgedDayChanges: [] })
  ).rejects.toThrow('acknowledge');
  const result = await store.nativeDraft.revalidate(ref, 2, kept.payload, next, {
    confirmContext: true,
    acknowledgedDayChanges: [id(1)],
  });
  expect(result.payload).toEqual(kept.payload);
  expect(result.calendar[0].civil_day).toBe('2026-12-20');
});
it('ordinary day observations are never rewritten silently during context revalidation', async () => {
  const { store, ref } = await retained(),
    c = context(),
    d = (await store.nativeDraft.open(ref, c)).draft,
    p = ordinary(d);
  p.timing.start.date = { kind: 'day', day_id: id(1), observed_civil_day: null };
  await store.nativeDraft.keep(ref, 1, p, c);
  const next = structuredClone(c);
  if (next.kind !== 'ordinary') throw Error('Ordinary expected');
  next.context.days[0].civil_day = '2026-12-20';
  await expect(
    store.nativeDraft.revalidate(ref, 2, p, next, { confirmContext: true, acknowledgedDayChanges: [] })
  ).rejects.toThrow('Trip day changed');
  p.timing.start.date.observed_civil_day = '2026-12-20';
  expect(
    (await store.nativeDraft.revalidate(ref, 2, p, next, { confirmContext: true, acknowledgedDayChanges: [] })).revision
  ).toBe(3);
});
it.each(['item', 'job'] as const)(
  'an initial %s write failure rolls back the draft and v3 index together',
  async (table) => {
    const { store, ref } = await retained();
    vi.spyOn(
      table === 'item' ? offlineDb.familyImportItems : offlineDb.familyImportJobs,
      'update'
    ).mockRejectedValueOnce(Error('Local quota'));
    await expect(store.nativeDraft.open(ref, context())).rejects.toThrow('Local quota');
    const saved = await store.read(ref.jobId);
    expect(saved.job.format).toBe('family.import-review.v1');
    expect(saved.items[0].nativeDraft).toBeUndefined();
  }
);
it.each(['missing', 'future', 'revision', 'scope', 'index'] as const)(
  'keeps but refuses a %s native draft or link without reseeding',
  async (kind) => {
    const { store, ref } = await retained(),
      c = context();
    const { draft } = await store.nativeDraft.open(ref, c);
    if (kind === 'missing') await offlineDb.familyImportItems.update(ref.itemId, { nativeDraft: undefined });
    else if (kind === 'index') await offlineDb.familyImportJobs.update(ref.jobId, { draftItemIds: [] });
    else {
      const d = structuredClone(draft) as Record<string, unknown>;
      if (kind === 'future') d.format = 'future';
      if (kind === 'revision') d.review_revision = 999;
      if (kind === 'scope') d.trip_id = crypto.randomUUID();
      await offlineDb.familyImportItems.update(ref.itemId, { nativeDraft: d });
    }
    await expect(store.nativeDraft.open(ref, c)).rejects.toThrow();
    expect(await offlineDb.familyImportDocuments.count()).toBe(1);
  }
);
it('draft update failure preserves the previous exact data and revision', async () => {
  const { store, ref } = await retained(),
    c = context(),
    d = (await store.nativeDraft.open(ref, c)).draft;
  vi.spyOn(offlineDb.familyImportItems, 'update').mockRejectedValueOnce(Error('Local quota'));
  await expect(store.nativeDraft.keep(ref, 1, d.payload, c)).rejects.toThrow('Local quota');
  expect((await store.nativeDraft.open(ref, c)).draft).toEqual(d);
});
it('lossless export retains partial native fields, source review, links and binary inputs with no replay', async () => {
  const { store, ref } = await retained(),
    c = context(),
    d = (await store.nativeDraft.open(ref, c)).draft;
  ordinary(d).timing.start.local_time = '07:';
  await store.nativeDraft.keep(ref, 1, d.payload, c);
  const output = await prepareOriginalWorkExport();
  try {
    const e = JSON.parse(await output.blob.text()),
      p = JSON.parse(e.payload);
    expect(p.automatic_replay).toBe(false);
    expect(e.payload).toContain('family.import-native-draft.v1');
    expect(e.payload).toContain('07:');
    expect(e.payload).toContain('draftItemIds');
  } finally {
    output.dispose();
  }
});
it.each(['trip', 'source', 'readonly'] as const)(
  'draft editing ends after a %s change without dropping original data',
  async (reason) => {
    const { store, ref } = await retained(),
      c = context(),
      d = (await store.nativeDraft.open(ref, c)).draft;
    let release = () => {};
    if (reason === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
    if (reason === 'source') await f.switchTo({ ...importOwner, source: 'http://localhost:55331' });
    if (reason === 'readonly') release = installReadOnlySession();
    try {
      await expect(store.nativeDraft.keep(ref, 1, d.payload, c)).rejects.toThrow();
    } finally {
      release();
    }
  }
);
it.each(['ordinary', 'hotel', 'transport'] as const)(
  'v3 %s binding blocks bypass of a retained draft and preserves its index when saving another item',
  async (kind) => {
    const { store, ref, secondRef } = await retained(
        kind === 'hotel' ? 'hotel' : kind === 'transport' ? 'flight' : 'event',
        { reservation_time: null },
        {},
        false,
        true
      ),
      c = context(kind),
      d = (await store.nativeDraft.open(ref, c)).draft;
    if (!secondRef) throw Error('Second item fixture missing');
    if (kind === 'transport') {
      const doc = transportFixture();
      doc.header.type = 'flight';
      const original = transportDocumentIntent.parse({
        format: 'family.transport-document-intent.v1',
        source_url: importOwner.source,
        command: {
          format: 'family.transport-document-command.v1',
          operation_id: crypto.randomUUID(),
          mode: 'create',
          scope: scope(),
          observation: c.context.observation,
          document: doc,
        },
      });
      await expect(
        retainImportedTransportDocument(f.repo, captureWriteSession(), original, native, ref)
      ).rejects.toThrow('draft-confirmation writer');
      await retainImportedTransportDocument(f.repo, captureWriteSession(), original, native, secondRef);
      const saved = await store.read(ref.jobId);
      expect(checkedImportTransportBinding(saved, saved.items[1], native).original.body).toEqual(original);
    } else {
      const base =
        kind === 'hotel'
          ? structuredClone(hotelWire.new_command)
          : {
              format: 'family.booking-unit.v3',
              publication: 'direct',
              booking: {
                type: 'event',
                status: 'pending',
                title: 'Event',
                confirmation_code: null,
                notes: null,
                url: null,
                dates: { start_date: null, end_date: null },
                venue: { location_id: null, address_text: null },
                visit_id: null,
                timing: {
                  intent: {
                    format: 'family.ordinary-booking-timing.v1',
                    time_zone: null,
                    start: { date: { kind: 'unspecified' }, local_time: null, utc_offset_seconds: null },
                    end: { date: { kind: 'unspecified' }, local_time: null, utc_offset_seconds: null },
                  },
                  legacy_replacement_reason: null,
                },
              },
              travelers: [],
            };
      if (kind === 'hotel')
        Object.assign(base, {
          hotel: { format: 'family.hotel-booking-companion.v1', kind: 'retain' },
          location: { format: 'family.hotel-location-companion.v1', kind: 'retain' },
        });
      const original = bookingUnitOriginal.parse({
        format: kind === 'hotel' ? 'family.booking-unit-intent.v5' : 'family.booking-unit-intent.v3',
        source_url: importOwner.source,
        command: {
          ...base,
          operation_id: crypto.randomUUID(),
          reservation_id: crypto.randomUUID(),
          scope: scope(),
          action: 'create',
          observation: c.context.observation,
        },
      });
      await expect(retainImportedBookingUnit(f.repo, captureWriteSession(), original, native, ref)).rejects.toThrow(
        'draft-confirmation writer'
      );
      await retainImportedBookingUnit(f.repo, captureWriteSession(), original, native, secondRef);
      const saved = await store.read(ref.jobId);
      expect(checkedImportBookingBinding(saved, saved.items[1], native).original.body).toEqual(original);
    }
    const saved = await store.read(ref.jobId);
    expect(saved.job).toMatchObject({
      format: 'family.import-review.v3',
      draftItemIds: [ref.itemId],
      boundItemIds: [secondRef.itemId],
    });
    expect(saved.items[0].nativeDraft).toEqual(d);
    await expect(store.nativeDraft.open(secondRef, c)).rejects.toThrow('Bound originals');
    expect((await store.nativeDraft.keep(ref, 1, d.payload, c)).revision).toBe(2);
  }
);
