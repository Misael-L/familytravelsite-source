import { extractBookingFiles } from '@family/backend/booking-import';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importDocument, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import hotelWire from '../../../tests/helpers/fixtures/hotelBookingForms.json';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { importSourceFields } from './bookingImportSourceReview';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitOriginal, type BookingUnitOriginal } from './bookingUnitVersions';
import { hotelBookingHeaderData } from './hotelBookingDraft';
import { nativeImportCommandParts } from './importNativeCommand';
import {
  checkedNativeImportConfirmation,
  makeNativeImportConfirmation,
  type NativeImportChoices,
  type NativeImportConfirmation,
} from './importNativeConfirmation';
import { checkedNativeContext, type ImportNativeContext, type ImportNativeDraft } from './importNativeDraftContract';
import { openNativeImportRecovery } from './importNativeRecovery';
import { checkedNativeImportBinding, createNativeImportWriter } from './importNativeSaveBinding';
import { NOT_HANDLED } from './listHandler';
import { openObservedBookingUnit } from './observedBookingUnit';
import { openObservedHotelBookingUnit } from './observedHotelBookingUnit';
import { openObservedTransportDocument } from './observedTransportDocument';
import { createFamilyAxiosAdapter } from './transport';
import { handleFamilyTransportDocument } from './transportDocumentHandler';
import { transportDocumentIntent, type TransportDocumentIntent } from './transportDocumentOperations';
import { transportFormDocument, type TransportFormDraft } from './transportFormDraft';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Missing test fixture value');
  return value;
}
const boundary = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:55331' }));
type Kind = Exclude<ImportNativeContext['kind'], 'transport_proposal'>;
type Original = BookingUnitOriginal | TransportDocumentIntent;
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, sid: string, native: number, kind: Kind;
let failCheck: boolean, loseSave: boolean, failRefresh: boolean, direct: boolean;
const adapter = api.defaults.adapter;
const originals = new Map<string, Original>(),
  states = new Map<string, 'committed' | 'proposed' | 'cancelled'>();
const source = () => importOwner.source,
  auth = async () => ({ user_id: importOwner.user_id, session_id: sid });
const scope = () => ({
  version: 1,
  layer: 'published',
  trip_id: importTrip,
  user_id: importOwner.user_id,
  family_id: importOwner.family_id,
  person_id: importOwner.person_id,
  session_id: sid,
});
const days = () =>
  [1, 2, 3].map((n) => ({
    id: `e1200000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    day_index: n,
    civil_day: null,
  }));
function context(reservation: string = crypto.randomUUID()): ImportNativeContext {
  if (kind === 'transport')
    return checkedNativeContext({
      kind,
      days: days(),
      context: {
        format: 'family.transport-document-context.v1',
        mode: 'create',
        reservation_id: null,
        state: null,
        scope: scope(),
        observation: { trip_revision: 1, state_sha256: null },
        admission: { save: true },
        native_controls: false,
      },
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
        reservation_id: reservation,
        roster: [importOwner.person_id],
        days: days().map((d) => ({ ...d, trip_id: importTrip })),
        native_controls: true,
        admission: { direct, propose: true },
        stay_admission: { direct, propose: true },
        location_admission: { direct, propose: true },
      },
    });
  }
  return checkedNativeContext({
    kind,
    context: {
      format: 'family.booking-unit-context.v3',
      action: 'create',
      reservation_id: reservation,
      state: null,
      scope: scope(),
      roster: [importOwner.person_id],
      days: days().map((d) => ({ ...d, trip_id: importTrip })),
      references: { locations: [], visits: [] },
      native_controls: true,
      admission: { direct, propose: true },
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
const reservation = (p: Original) =>
  'reservation_id' in p.command ? p.command.reservation_id : p.command.document.reservation_id;
const hydrate = vi.fn(async () => {
  if (failRefresh) throw Error('Refresh interrupted');
  const ids = (await fixture.repo.views()).ids;
  useTripStore.setState({
    reservations: [...originals.values()]
      .filter((p) => states.get(p.command.operation_id) === 'committed')
      .map(
        (p) =>
          ({
            id: ids.register('reservation', reservation(p)),
            trip_id: native,
            type: kind === 'hotel' ? 'hotel' : kind === 'transport' ? 'flight' : 'event',
            family_booking_allocation: { person_ids: [importOwner.person_id] },
            family_booking_timing: {},
            family_hotel_booking: {},
            ...('document' in p.command
              ? {
                  family_transport_document: {
                    format: 'family.transport-document-state.v1',
                    trip_id: importTrip,
                    trip_revision: 2,
                    schedule_revision: 1,
                    document: p.command.document,
                  },
                }
              : {}),
          }) as never
      ),
  });
});
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
function ack(p: Original) {
  return 'document' in p.command
    ? {
        format: 'family.transport-document-receipt.v1',
        state: 'published',
        mode: 'create',
        operation_id: p.command.operation_id,
        trip_id: importTrip,
        reservation_id: reservation(p),
        changed: true,
        read_current_required: true,
      }
    : {
        format: 'family.booking-unit-receipt.v1',
        operation_id: p.command.operation_id,
        trip_id: importTrip,
        reservation_id: reservation(p),
        action: 'create',
        status: states.get(p.command.operation_id),
        changed: states.get(p.command.operation_id) === 'committed',
        read_current_required: true,
      };
}
function outcome(p: Original) {
  const status = states.get(p.command.operation_id) ?? 'unknown';
  return {
    format:
      'document' in p.command
        ? 'family.transport-document-outcome.v1'
        : kind === 'hotel'
          ? 'family.booking-unit-outcome.v5'
          : 'family.booking-unit-outcome.v3',
    ...('document' in p.command ? { mode: 'create' } : {}),
    operation_id: p.command.operation_id,
    trip_id: importTrip,
    reservation_id: reservation(p),
    current_scope: scope(),
    status,
    acknowledgement: status === 'committed' || status === 'proposed' ? ack(p) : null,
  };
}
beforeEach(async () => {
  _resetNetworkMode();
  setForcedOffline(false);
  installTestLocks();
  fixture = await familyImportFixture();
  sid = crypto.randomUUID();
  kind = 'ordinary';
  failCheck = loseSave = failRefresh = false;
  direct = true;
  originals.clear();
  states.clear();
  rpc.mockReset();
  hydrate.mockClear();
  native = (await fixture.repo.views()).ids.register('trip', importTrip);
  useTripStore.setState({ trip: { id: native } as never, reservations: [] });
  rpc.mockImplementation(async (name, args) => {
    if (name.startsWith('get_family_booking_unit_context')) return context(args.p_reservation_id as string).context;
    if (name === 'get_family_transport_document_context_v1') return context().context;
    const p =
      'mode' in (args.p_command as object)
        ? transportDocumentIntent.parse({
            format: 'family.transport-document-intent.v1',
            source_url: source(),
            command: args.p_command,
          })
        : bookingUnitOriginal.parse({
            format: kind === 'hotel' ? 'family.booking-unit-intent.v5' : 'family.booking-unit-intent.v3',
            source_url: source(),
            command: args.p_command,
          });
    if (name.includes('outcome')) {
      if (failCheck) throw Error('Outcome unavailable');
      if (args.p_cancel && !states.has(p.command.operation_id)) states.set(p.command.operation_id, 'cancelled');
      return outcome(p);
    }
    if (!name.startsWith('save_family_')) throw Error('Unexpected RPC ' + name);
    const row = await offlineDb.mutationQueue.get(p.command.operation_id),
      items = await offlineDb.familyImportItems.toArray(),
      item = items.find((i) => (i.save as { original?: { id: string } })?.original?.id === p.command.operation_id);
    expect(row?.body).toEqual(p);
    expect(item).toBeDefined();
    const snapshot = await (await openFamilyImportStore(fixture.repo, importTrip)).read(required(item).jobId);
    expect((await checkedNativeImportBinding(fixture.repo, snapshot, required(item), native)).original.body).toEqual(p);
    originals.set(p.command.operation_id, p);
    states.set(
      p.command.operation_id,
      'publication' in p.command && p.command.publication === 'propose' ? 'proposed' : 'committed'
    );
    if (loseSave) {
      loseSave = false;
      throw Error('Committed reply lost');
    }
    return ack(p);
  });
  boundary.rpc.mockImplementation(async (name, args) => ({ data: await rpc(name, args), error: null }));
  const handler = createBookingUnitHandler(fixture.repo, { source, auth, rpc });
  api.defaults.adapter = createFamilyAxiosAdapter(async (r) => {
    const handled = await handler(r);
    return handled === NOT_HANDLED ? handleFamilyTransportDocument(fixture.repo, r) : handled;
  });
});
afterEach(async () => {
  api.defaults.adapter = adapter;
  await fixture.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
  useTripStore.setState({ trip: null, reservations: [] });
});
const calls = (part: string) => rpc.mock.calls.filter(([n]) => n.includes(part));
function choices(d: ImportNativeDraft): NativeImportChoices {
  return {
    details_confirmed: true,
    followups_confirmed: true,
    issues: d.projection.issues.map((q) => ({ ...q, note: 'Reviewed the exact source issue.' })),
    fields: d.projection.fields.map((f) => {
      const inactive =
        d.payload.kind === 'hotel' && f.path === '["_venue","name"]' && d.payload.hotel.location_action === 'retain';
      return {
        path: f.path,
        action: inactive || !f.targets.length ? 'source_only' : 'verified',
        targets: inactive ? [] : f.targets,
        note: inactive
          ? 'Keep the name as a source suggestion; no saved place is requested.'
          : f.targets.length
            ? ''
            : 'Retain this metadata in the source only.',
      };
    }),
  };
}
async function setup(k: Kind = 'ordinary', followup?: 'file' | 'expense' | 'stay') {
  kind = k;
  const c = context(),
    store = await openFamilyImportStore(fixture.repo, importTrip),
    files = [importDocument()],
    jobId = `family-local-${crypto.randomUUID()}`;
  await store.create(jobId, files);
  const parsed = await extractBookingFiles(files),
    preview = {
      ...familyImportPreview(parsed.items[0], 0),
      type: k === 'hotel' ? 'hotel' : k === 'transport' ? 'flight' : 'event',
      title: 'Source title',
      reservation_time: null,
      reservation_end_time: null,
      confirmation_number: null,
      location: null,
      metadata: {},
      endpoints: [],
    };
  const row = (await store.complete(jobId, { items: [preview], warnings: [] })).items[0];
  await store.reviewSource(
    jobId,
    row.id,
    0,
    importSourceFields(row.original).map((f) => ({ path: f.path, decision: 'use', note: '' })),
    {
      attachDocumentIds: followup === 'file' ? [row.documentId] : [],
      createExpense: followup === 'expense',
      createStay: followup === 'stay',
    }
  );
  const ref = { jobId, itemId: row.id, revision: 1 };
  let d = (await store.nativeDraft.open(ref, c)).draft;
  if (d.payload.kind === 'transport') {
    d.payload.document.route.endpoints[0].name = 'Departure';
    d.payload.document.route.endpoints[1].name = 'Arrival';
  }
  if (d.payload.kind !== 'transport') d.payload.travelers = [importOwner.person_id];
  // Hotel source date mappings include inactive empty stay guidance; all source facts remain unknown.
  d = await store.nativeDraft.keep(ref, 1, d.payload, c);
  let ticket = await makeNativeImportConfirmation(d, choices(d));
  const writer = createNativeImportWriter(fixture.repo, importTrip, ref, {
    confirmation: () => ticket,
    calendar: async (raw) => ({ kind: 'transport', context: raw, days: days() }) as ImportNativeContext,
  });
  return {
    store,
    ref,
    c,
    d,
    writer,
    ticket: () => ticket,
    setTicket: (v: NativeImportConfirmation) => {
      ticket = v;
    },
    async open() {
      if (k === 'transport') {
        const form = await openObservedTransportDocument(fixture.repo, { tripId: importTrip }, hydrate, {
          qualified: true,
          source,
          disposed: () => false,
          nativeImport: writer,
        });
        return {
          close: form.close,
          save: () =>
            form.save(
              transportFormDocument(
                (d.payload as Extract<ImportNativeDraft['payload'], { kind: 'transport' }>)
                  .document as TransportFormDraft,
                days()
              )
            ),
        };
      }
      const form = await (k === 'hotel' ? openObservedHotelBookingUnit : openObservedBookingUnit)(
        fixture.repo,
        { tripId: importTrip, original: null, kind: k, places: [], accommodations: [], withCheckInEnd: true },
        hydrate,
        {
          qualified: true,
          requireNativeControls: true,
          ordinary: true,
          timed: true,
          source,
          auth,
          disposed: () => false,
          nativeImport: writer,
        }
      );
      return {
        close: form.close,
        save: () => {
          const p = d.payload;
          if (p.kind === 'transport' || p.kind === 'transport_proposal') throw Error('Wrong test domain');
          const data =
            p.kind === 'hotel'
              ? { ...hotelBookingHeaderData(p.header), family_hotel: p.hotel }
              : {
                  ...p.header,
                  reservation_time: null,
                  reservation_end_time: null,
                  location: p.venue.address,
                  place_id: null,
                  assignment_id: null,
                  accommodation_id: null,
                  metadata: {},
                  endpoints: [],
                  needs_review: false,
                  family_timing: p.timing,
                };
          return required(form.unit).save(
            data,
            [],
            p.travelers.map((id) => required(fixture.repo.knownViews()).ids.register('person', id))
          );
        },
      };
    },
  };
}
const recover = (ref: Parameters<typeof openNativeImportRecovery>[2]) =>
  openNativeImportRecovery(fixture.repo, importTrip, ref, { source, auth, hydrate, disposed: () => false });
it.each(['ordinary', 'hotel', 'transport'] as const)(
  'atomically binds confirmed %s details before real native dispatch',
  async (k) => {
    const s = await setup(k),
      form = await s.open();
    await form.save();
    expect(calls('save_family')).toHaveLength(1);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    const snap = await s.store.read(s.ref.jobId),
      b = await checkedNativeImportBinding(fixture.repo, snap, snap.items[0], native);
    expect(b.confirmation).toEqual(s.ticket());
    expect(b.draft_revision).toBe(2);
    expect(snap.job.boundItemIds).toEqual([s.ref.itemId]);
    expect(snap.job.draftItemIds).toEqual([s.ref.itemId]);
    form.close();
  }
);
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s lost reply survives cold reopen without another context, command or save',
  async (k) => {
    const s = await setup(k),
      form = await s.open();
    loseSave = true;
    await expect(form.save()).rejects.toThrow('lost');
    form.close();
    const original = [...originals.values()][0];
    currentOfflineDatabase().close();
    await reopenForUser(importOwner.native_user);
    const contexts = calls('context').length,
      r = await recover(s.ref);
    expect((await r.recovery.check()).status).toBe('committed');
    expect(r.original.body).toEqual(original);
    expect(calls('context')).toHaveLength(contexts);
    expect(calls('save_family')).toHaveLength(1);
    r.close();
  }
);
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s pending original cannot execute under a new sign-in but can be cancelled',
  async (k) => {
    const s = await setup(k),
      form = await s.open();
    failCheck = true;
    await expect(form.save()).rejects.toThrow('Outcome unavailable');
    form.close();
    failCheck = false;
    sid = crypto.randomUUID();
    invalidateOfflineSession();
    const r = await recover(s.ref);
    expect((await r.recovery.check()).status).toBe('unknown');
    await expect(r.recovery.retry()).rejects.toThrow(/earlier sign-in|sign-in changed/);
    expect(calls('save_family')).toHaveLength(0);
    expect((await r.recovery.cancel()).status).toBe('cancelled');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    r.close();
  }
);
it.each(['ordinary', 'hotel'] as const)(
  '%s can propose the confirmed whole unit without reporting a publication',
  async (k) => {
    direct = false;
    const s = await setup(k),
      form = await s.open(),
      result = await form.save();
    expect(result).toMatchObject({ status: 'proposed' });
    form.close();
  }
);
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s confirmed refresh failure retains a recoverable original and never creates a second one',
  async (k) => {
    const s = await setup(k),
      form = await s.open();
    failRefresh = true;
    await expect(form.save()).rejects.toThrow(/confirmed|saved/);
    form.close();
    failRefresh = false;
    const r = await recover(s.ref);
    expect((await r.recovery.check()).status).toBe('committed');
    expect(calls('save_family')).toHaveLength(1);
    r.close();
  }
);
it('invalid final confirmation can be corrected before freezing any operation', async () => {
  const s = await setup(),
    form = await s.open(),
    correct = s.ticket();
  s.setTicket({ ...correct, draft_revision: 999 });
  await expect(form.save()).rejects.toThrow('another draft');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(calls('outcome')).toHaveLength(0);
  s.setTicket(correct);
  await form.save();
  expect(calls('save_family')).toHaveLength(1);
  form.close();
});
it.each(['file', 'expense', 'stay'] as const)('refuses the entire save for an unqualified %s follow-up', async (f) => {
  const s = await setup('ordinary', f),
    form = await s.open();
  await expect(form.save()).rejects.toThrow('whole native save');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(calls('outcome')).toHaveLength(0);
  form.close();
});
it.each(['item', 'index'] as const)('a failed %s binding update rolls back the queue and both links', async (table) => {
  const s = await setup(),
    form = await s.open();
  vi.spyOn(table === 'item' ? offlineDb.familyImportItems : offlineDb.familyImportJobs, 'update').mockRejectedValueOnce(
    Error('Local quota')
  );
  await expect(form.save()).rejects.toThrow('Local quota');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  const snap = await s.store.read(s.ref.jobId);
  expect(snap.items[0].save).toBeUndefined();
  expect(snap.job.boundItemIds).toEqual([]);
  expect(calls('save_family')).toHaveLength(0);
  form.close();
});
it('another editor revision cannot replace the confirmation captured by a frozen original', async () => {
  const s = await setup(),
    ids = (await fixture.repo.views()).ids,
    parts = nativeImportCommandParts(s.c, s.d.payload, ids),
    retain = await s.writer.prepare(s.c.context, parts);
  const changed = structuredClone(s.d.payload);
  if (changed.kind !== 'ordinary') throw Error('Expected ordinary');
  changed.header.title = 'Newer edit';
  await s.store.nativeDraft.keep(s.ref, 2, changed, s.c);
  const p = bookingUnitOriginal.parse({
    format: 'family.booking-unit-intent.v3',
    source_url: source(),
    command: {
      format: 'family.booking-unit.v3',
      action: 'create',
      operation_id: crypto.randomUUID(),
      reservation_id: 'reservation_id' in s.c.context ? s.c.context.reservation_id : crypto.randomUUID(),
      scope: s.c.context.scope,
      observation: s.c.context.observation,
      ...(parts as object),
    },
  });
  await expect(retain(captureWriteSession(), p, native)).rejects.toThrow('changed after confirmation');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('a later UI ticket cannot replace a frozen admission after local retention failure', async () => {
  const s = await setup(),
    form = await s.open();
  vi.spyOn(offlineDb.familyImportItems, 'update').mockRejectedValueOnce(Error('Local quota'));
  await expect(form.save()).rejects.toThrow('Local quota');
  const changed = structuredClone(s.d.payload);
  if (changed.kind !== 'ordinary') throw Error('Expected ordinary');
  changed.header.notes = 'Later notes';
  const next = await s.store.nativeDraft.keep(s.ref, 2, changed, s.c);
  s.setTicket(await makeNativeImportConfirmation(next, choices(next)));
  await expect(form.save()).rejects.toThrow('changed after confirmation');
  expect(calls('save_family')).toHaveLength(0);
  form.close();
});
it.each(['future', 'domain', 'hash', 'context', 'original', 'confirmation'] as const)(
  'cold recovery refuses a tampered %s binding without discarding its draft',
  async (field) => {
    const s = await setup(),
      form = await s.open();
    failCheck = true;
    await expect(form.save()).rejects.toThrow();
    form.close();
    failCheck = false;
    const item = (await s.store.read(s.ref.jobId)).items[0],
      binding = structuredClone(item.save) as Record<string, unknown>;
    if (field === 'future') binding.format = 'future';
    if (field === 'domain') binding.domain = 'hotel';
    if (field === 'hash') binding.draft_sha256 = 'f'.repeat(64);
    if (field === 'context') (binding.context as ImportNativeContext).context.scope.person_id = crypto.randomUUID();
    if (field === 'original')
      (binding.original as { body: BookingUnitOriginal }).body.command.operation_id = crypto.randomUUID();
    if (field === 'confirmation') (binding.confirmation as NativeImportConfirmation).draft_revision = 999;
    await offlineDb.familyImportItems.update(s.ref.itemId, { save: binding });
    await expect(recover(s.ref)).rejects.toThrow();
    expect((await s.store.read(s.ref.jobId)).items[0].nativeDraft).toEqual(s.d);
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    expect(calls('save_family')).toHaveLength(0);
  }
);
it('preflight refuses submitted fields different from the kept draft', async () => {
  const s = await setup();
  await expect(s.writer.prepare(s.c.context, {})).rejects.toThrow('differ');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('transport confirmation requires a current calendar rather than silently using retained days', async () => {
  const s = await setup('transport'),
    writer = createNativeImportWriter(fixture.repo, importTrip, s.ref, { confirmation: s.ticket });
  await expect(writer.prepare(s.c.context, {})).rejects.toThrow('current observed Trip calendar');
});
it.each(['container', 'allocation', 'silent_change', 'missing_field', 'extra_field', 'empty_note', 'issue'] as const)(
  'final confirmation rejects %s shortcuts',
  async (fault) => {
    const s = await setup(),
      ticket = structuredClone(s.ticket()),
      title = required(ticket.fields.find((f) => f.path === '["title"]'));
    if (fault === 'container') Object.assign(title, { action: 'corrected', targets: ['["header"]'], note: 'Reviewed' });
    if (fault === 'allocation')
      Object.assign(title, { action: 'corrected', targets: ['["timing","format"]'], note: 'Reviewed' });
    if (fault === 'silent_change') {
      const p = structuredClone(s.d.payload);
      if (p.kind !== 'ordinary') throw Error('Expected ordinary');
      p.header.title = 'Changed';
      s.d = await s.store.nativeDraft.keep(s.ref, 2, p, s.c);
      Object.assign(ticket, await makeNativeImportConfirmation(s.d, choices(s.d)));
    }
    if (fault === 'missing_field') ticket.fields.pop();
    if (fault === 'extra_field') ticket.fields.push(structuredClone(title));
    if (fault === 'empty_note') Object.assign(title, { action: 'source_only', targets: [], note: ' ' });
    if (fault === 'issue') ticket.issues.push({ path: 'x', message: 'invented', note: 'reviewed' });
    const snap = await s.store.read(s.ref.jobId);
    await expect(checkedNativeImportConfirmation(snap.items[0], importTrip, ticket, s.c)).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('an inactive hotel place suggestion cannot be verified as saved, but can remain source-only', async () => {
  const s = await setup('hotel'),
    ticket = structuredClone(s.ticket()),
    name = required(ticket.fields.find((f) => f.path === '["_venue","name"]'));
  Object.assign(name, { action: 'verified', targets: ['["hotel","location_label"]'], note: '' });
  const item = (await s.store.read(s.ref.jobId)).items[0];
  await expect(checkedNativeImportConfirmation(item, importTrip, ticket, s.c)).rejects.toThrow('source-only');
  expect((await checkedNativeImportConfirmation(item, importTrip, s.ticket(), s.c)).ticket).toEqual(s.ticket());
});
it('a selected correction requires a concrete active native field and retains its explanation', async () => {
  const s = await setup(),
    p = structuredClone(s.d.payload);
  if (p.kind !== 'ordinary') throw Error('Expected ordinary');
  p.header.title = 'Discussed title';
  const next = await s.store.nativeDraft.keep(s.ref, 2, p, s.c),
    c = choices(next);
  Object.assign(required(c.fields.find((f) => f.path === '["title"]')), {
    action: 'corrected',
    targets: ['["header","title"]'],
    note: 'Family chose this title.',
  });
  const ticket = await makeNativeImportConfirmation(next, c),
    item = (await s.store.read(s.ref.jobId)).items[0];
  expect((await checkedNativeImportConfirmation(item, importTrip, ticket, s.c)).draft.payload).toEqual(p);
});
it('projection metadata cannot be silently relabelled as a valid source mapping', async () => {
  const s = await setup(),
    d = structuredClone(s.d);
  required(d.projection.fields.find((f) => f.path === '["title"]')).targets = ['["header","status"]'];
  await offlineDb.familyImportItems.update(s.ref.itemId, { nativeDraft: d });
  const ticket = await makeNativeImportConfirmation(d, choices(d)),
    item = (await s.store.read(s.ref.jobId)).items[0];
  await expect(checkedNativeImportConfirmation(item, importTrip, ticket, s.c)).rejects.toThrow('projection changed');
});
it.each(['ordinary', 'hotel', 'transport'] as const)(
  'competing %s forms cannot attach two originals to the same draft',
  async (k) => {
    const s = await setup(k),
      a = await s.open(),
      b = await s.open(),
      results = await Promise.allSettled([a.save(), b.save()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(calls('save_family')).toHaveLength(1);
    const item = (await s.store.read(s.ref.jobId)).items[0];
    expect((item.save as { original: { id: string } }).original.id).toBe([...originals.keys()][0]);
    a.close();
    b.close();
  }
);
it.each(['ordinary', 'hotel', 'transport'] as const)(
  '%s confirmation fails after actual native context observations change',
  async (k) => {
    const s = await setup(k),
      now = structuredClone(s.c);
    now.context.observation.trip_revision++;
    await expect(s.writer.prepare(now.context, {})).rejects.toThrow('Revalidate');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);
it('partial native input can remain retained but cannot be confirmed into a native command', async () => {
  const s = await setup(),
    p = structuredClone(s.d.payload);
  if (p.kind !== 'ordinary') throw Error('Expected ordinary');
  p.timing.start.local_time = '09:';
  const d = await s.store.nativeDraft.keep(s.ref, 2, p, s.c);
  s.setTicket(await makeNativeImportConfirmation(d, choices(d)));
  await expect(s.writer.prepare(s.c.context, {})).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await s.store.read(s.ref.jobId)).items[0].nativeDraft).toEqual(d);
});
it('hotel new-stay choice must match the explicitly reviewed follow-up before any write', async () => {
  const s = await setup('hotel', 'stay'),
    p = structuredClone(s.d.payload);
  if (p.kind !== 'hotel') throw Error('Expected hotel');
  p.hotel.stay_action = 'retain';
  const d = await s.store.nativeDraft.keep(s.ref, 2, p, s.c);
  s.setTicket(await makeNativeImportConfirmation(d, choices(d)));
  await expect(
    s.writer.prepare(s.c.context, nativeImportCommandParts(s.c, d.payload, (await fixture.repo.views()).ids))
  ).rejects.toThrow('new-stay choice');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
});
it('native recovery keeps a confirmed decision truthful when refresh is interrupted', async () => {
  const s = await setup(),
    f = await s.open();
  await f.save();
  f.close();
  const r = await recover(s.ref);
  failRefresh = true;
  await expect(r.recovery.retry()).rejects.toThrow('decision is confirmed');
  failRefresh = false;
  expect((await r.recovery.check()).status).toBe('committed');
  expect(calls('save_family')).toHaveLength(1);
  r.close();
});
it('recovery refuses a confirmation changed after the recovery view opened', async () => {
  const s = await setup(),
    f = await s.open();
  failCheck = true;
  await expect(f.save()).rejects.toThrow();
  f.close();
  failCheck = false;
  const r = await recover(s.ref),
    item = (await s.store.read(s.ref.jobId)).items[0],
    binding = structuredClone(item.save) as { confirmation: NativeImportConfirmation };
  binding.confirmation.fields[0].note = 'Changed explanation';
  await offlineDb.familyImportItems.update(item.id, { save: binding });
  await expect(r.recovery.retry()).rejects.toThrow();
  expect(calls('save_family')).toHaveLength(0);
  r.close();
});
it('confirmed ordinary midnight, fractional seconds and chosen offset reach the actual command without inference', async () => {
  const s = await setup();
  if (s.d.payload.kind !== 'ordinary') throw Error('Expected ordinary');
  s.d.payload.timing.time_zone = 'Europe/Paris';
  s.d.payload.timing.start = {
    date: { kind: 'civil', value: '2026-12-20' },
    local_time: '00:00:30.123456',
    utc_offset: '+01:00',
  };
  const kept = await s.store.nativeDraft.keep(s.ref, 2, s.d.payload, s.c),
    c = choices(kept);
  Object.assign(required(c.fields.find((f) => f.path === '["reservation_time"]')), {
    action: 'corrected',
    targets: ['["timing","start","date"]', '["timing","start","local_time"]', '["timing","start","utc_offset"]'],
    note: 'Family explicitly chose this exact local schedule.',
  });
  s.setTicket(await makeNativeImportConfirmation(kept, c));
  const form = await s.open();
  await form.save();
  const p = [...originals.values()][0];
  if (!('booking' in p.command)) throw Error('Expected booking');
  expect(p.command.booking).toMatchObject({
    timing: {
      intent: {
        time_zone: 'Europe/Paris',
        start: {
          date: { kind: 'civil', value: '2026-12-20' },
          local_time: '00:00:30.123456',
          utc_offset_seconds: 3600,
        },
      },
    },
  });
  form.close();
});
it('a confirmed hotel, new place, civil stay and arrival stay in the same native original', async () => {
  const s = await setup('hotel', 'stay');
  if (s.d.payload.kind !== 'hotel') throw Error('Expected hotel');
  const h = s.d.payload.hotel;
  Object.assign(h, {
    location_action: 'create_manual',
    location_label: 'Chosen hotel',
    location_address: 'Chosen address',
    latitude: '40.12345678',
    longitude: '-73.12345678',
    venue_location_id: h.new_location_id,
    stay_location_id: h.new_location_id,
    date_kind: 'civil',
    arrival_date: '2026-12-20',
    departure_date: '2026-12-23',
    check_in_time: '15:30:01',
    check_out_time: '11:00:13',
    time_zone: 'America/New_York',
    arrival_policy: 'ensure',
  });
  const kept = await s.store.nativeDraft.keep(s.ref, 2, s.d.payload, s.c),
    c = choices(kept);
  Object.assign(required(c.fields.find((f) => f.path === '["_venue","name"]')), {
    action: 'corrected',
    targets: ['["hotel","location_label"]'],
    note: 'Use the family-reviewed saved place name.',
  });
  Object.assign(required(c.fields.find((f) => f.path === '["reservation_time"]')), {
    action: 'corrected',
    targets: ['["hotel","arrival_date"]', '["hotel","check_in_time"]'],
    note: 'Chosen stay arrival.',
  });
  Object.assign(required(c.fields.find((f) => f.path === '["reservation_end_time"]')), {
    action: 'corrected',
    targets: ['["hotel","departure_date"]', '["hotel","check_out_time"]'],
    note: 'Chosen stay departure.',
  });
  s.setTicket(await makeNativeImportConfirmation(kept, c));
  const f = await s.open();
  await f.save();
  const p = [...originals.values()][0];
  expect(p.command).toMatchObject({
    hotel: {
      kind: 'create',
      target: { id: h.new_stay_id, location_id: h.new_location_id, check_in_time: '15:30:01' },
      arrival: { policy: 'ensure', visit_id: h.new_arrival_id },
    },
    location: { kind: 'create_manual', location_id: h.new_location_id, label: 'Chosen hotel' },
  });
  expect(calls('save_family')).toHaveLength(1);
  f.close();
});
it('a follow-up choice changed after preflight cannot slip into a queue-only partial save', async () => {
  const s = await setup(),
    ids = (await fixture.repo.views()).ids,
    parts = nativeImportCommandParts(s.c, s.d.payload, ids),
    retain = await s.writer.prepare(s.c.context, parts);
  await offlineDb.familyImportItems.update(s.ref.itemId, {
    followups: { attachDocumentIds: [], createExpense: true, createStay: false },
  });
  const p = bookingUnitOriginal.parse({
    format: 'family.booking-unit-intent.v3',
    source_url: source(),
    command: {
      format: 'family.booking-unit.v3',
      action: 'create',
      operation_id: crypto.randomUUID(),
      reservation_id: s.c.context.reservation_id,
      scope: s.c.context.scope,
      observation: s.c.context.observation,
      ...(parts as object),
    },
  });
  await expect(retain(captureWriteSession(), p, native)).rejects.toThrow('reviewed choices changed after confirmation');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await s.store.read(s.ref.jobId)).items[0].save).toBeUndefined();
});
