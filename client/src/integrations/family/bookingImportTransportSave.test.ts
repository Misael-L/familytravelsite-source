import { extractBookingFiles } from '@family/backend/booking-import';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { transportFixture } from '../../../tests/helpers/familyTransportDocuments';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { currentOfflineDatabase, invalidateOfflineSession, offlineDb, reopenForUser } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { openRetainedImportTransportSave } from './bookingImportTransportSave';
import { createFamilyAxiosAdapter } from './transport';
import { manualTransportTypes, type TransportDocument } from './transportDocumentContract';
import { handleFamilyTransportDocument } from './transportDocumentHandler';
import { transportDocumentCommand, type TransportDocumentCommand } from './transportDocumentOperations';
import { transportDocumentArchiveSnapshot } from './transportDocumentQueue';

const boundary = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => boundary }));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'http://127.0.0.1:55331' }));
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
const adapter = api.defaults.adapter;
let sid: string, native: number, revision: number;
let loseSave: boolean, loseCancel: boolean, failCheck: boolean, failRefresh: boolean, denied: boolean;
const decisions = new Map<string, { command: TransportDocumentCommand; status: 'committed' | 'cancelled' }>();
const source = () => importOwner.source;
const scope = () => ({
  version: 1,
  layer: 'published',
  trip_id: importTrip,
  user_id: importOwner.user_id,
  family_id: importOwner.family_id,
  person_id: importOwner.person_id,
  session_id: sid,
});
const ack = (c: TransportDocumentCommand) => ({
  format: 'family.transport-document-receipt.v1',
  state: 'published',
  mode: c.mode,
  operation_id: c.operation_id,
  trip_id: importTrip,
  reservation_id: c.document.reservation_id,
  changed: true,
  read_current_required: true,
});
const outcome = (c: TransportDocumentCommand) => {
  const d = decisions.get(c.operation_id);
  return {
    format: 'family.transport-document-outcome.v1',
    mode: c.mode,
    operation_id: c.operation_id,
    trip_id: importTrip,
    reservation_id: c.document.reservation_id,
    current_scope: scope(),
    status: d?.status ?? 'unknown',
    acknowledgement: d?.status === 'committed' ? ack(d.command) : null,
  };
};
const hydrate = vi.fn(async () => {
  if (failRefresh) throw Error('Transport refresh interrupted');
  const ids = (await fixture.repo.views()).ids;
  useTripStore.setState({
    reservations: [...decisions.values()]
      .filter((d) => d.status === 'committed')
      .map(
        ({ command: c }) =>
          ({
            id: ids.register('reservation', c.document.reservation_id),
            trip_id: native,
            type: c.document.header.type,
            title: c.document.header.title,
            family_transport_document: {
              format: 'family.transport-document-state.v1',
              trip_id: importTrip,
              trip_revision: revision,
              schedule_revision: 1,
              document: structuredClone(c.document),
            },
          }) as never
      ),
  });
});
const calls = (name: string) => boundary.rpc.mock.calls.filter(([n]) => n === name);
const saves = () => calls('save_family_transport_document_v1');
const original = () => {
  const d = [...decisions.values()][0];
  if (!d) throw Error('Missing fixture decision');
  return d.command;
};
beforeEach(async () => {
  _resetNetworkMode();
  setForcedOffline(false);
  installTestLocks();
  fixture = await familyImportFixture();
  sid = crypto.randomUUID();
  revision = 1;
  loseSave = loseCancel = failCheck = failRefresh = denied = false;
  decisions.clear();
  boundary.rpc.mockReset();
  hydrate.mockClear();
  native = (await fixture.repo.views()).ids.register('trip', importTrip);
  useTripStore.setState({ trip: { id: native } as never, reservations: [] });
  api.defaults.adapter = createFamilyAxiosAdapter((r) => handleFamilyTransportDocument(fixture.repo, r));
  boundary.rpc.mockImplementation(async (name, args) => {
    if (name === 'get_family_transport_document_context_v1')
      return {
        error: null,
        data: {
          format: 'family.transport-document-context.v1',
          mode: 'create',
          reservation_id: null,
          scope: scope(),
          observation: { trip_revision: revision, state_sha256: null },
          state: null,
          admission: { save: !denied },
          native_controls: false,
        },
      };
    const c = transportDocumentCommand.parse(args.p_command),
      d = decisions.get(c.operation_id);
    if (d && JSON.stringify(d.command) !== JSON.stringify(c)) throw Error('Changed original');
    if (name === 'get_family_transport_document_outcome_v1') {
      if (failCheck) throw Error('Outcome unavailable');
      if (args.p_cancel && !d) decisions.set(c.operation_id, { command: structuredClone(c), status: 'cancelled' });
      if (args.p_cancel && loseCancel) {
        loseCancel = false;
        throw Error('Cancellation reply lost');
      }
      return { error: null, data: outcome(c) };
    }
    if (name !== 'save_family_transport_document_v1') throw Error('Unexpected RPC ' + name);
    const queued = await offlineDb.mutationQueue.get(c.operation_id),
      items = await offlineDb.familyImportItems.toArray();
    expect(queued?.body).toMatchObject({ command: c });
    expect(items.some((i) => (i.save as { original?: { id: string } })?.original?.id === c.operation_id)).toBe(true);
    if (denied || c.scope.session_id !== sid || d?.status === 'cancelled') throw Error('Transport refused');
    if (!d) {
      decisions.set(c.operation_id, { command: structuredClone(c), status: 'committed' });
      revision++;
    }
    if (loseSave) {
      loseSave = false;
      throw Error('Committed reply lost');
    }
    return { error: null, data: ack(c) };
  });
});
afterEach(async () => {
  api.defaults.adapter = adapter;
  await fixture.close();
  vi.restoreAllMocks();
  _resetNetworkMode();
  useTripStore.setState({ trip: null, reservations: [] });
});
async function review(options: { file?: boolean; expense?: boolean; stay?: boolean; type?: string } = {}) {
  const node = {
    '@type': 'FlightReservation',
    reservationNumber: 'FLIGHT123',
    totalPrice: '93.2500',
    priceCurrency: 'EUR',
    reservationFor: {
      '@type': 'Flight',
      flightNumber: 'F123',
      name: 'Source flight',
      departureTime: '2026-12-20T00:00:30.123456+01:00',
      departureAirport: { name: 'Source departure', iataCode: 'AAA' },
      arrivalAirport: { name: 'Source arrival', iataCode: 'BBB' },
    },
  };
  const files = [
    new File([`<script type="application/ld+json">${JSON.stringify(node)}</script>`], 'flight.html', {
      type: 'text/html',
      lastModified: 123,
    }),
  ];
  const store = await openFamilyImportStore(fixture.repo, importTrip),
    jobId = `family-local-${crypto.randomUUID()}`;
  await store.create(jobId, files);
  const parsed = await extractBookingFiles(files),
    snapshot = await store.complete(jobId, { items: parsed.items.map(familyImportPreview), warnings: parsed.warnings }),
    row = snapshot.items[0];
  expect(row.original.type).toBe('flight');
  await store.review(jobId, row.id, 0, {
    kind: 'reviewed',
    item: { ...row.original, ...(options.type ? { type: options.type } : {}) } as typeof row.original,
    followups: {
      attachDocumentIds: options.file ? [row.documentId] : [],
      createExpense: !!options.expense,
      createStay: !!options.stay,
    },
  });
  return { store, ref: { jobId, itemId: row.id, revision: 1 } };
}
const open = (ref: Parameters<typeof openRetainedImportTransportSave>[2]) =>
  openRetainedImportTransportSave(fixture.repo, importTrip, ref, { source, hydrate, disposed: () => false });
async function form(ref: Parameters<typeof open>[0]) {
  const r = await open(ref);
  if (r.kind !== 'form') throw Error('Expected transport form');
  return r;
}
async function recovery(ref: Parameters<typeof open>[0]) {
  const r = await open(ref);
  if (r.kind !== 'recovery') throw Error('Expected original recovery');
  return r;
}
function document(editor: Awaited<ReturnType<typeof form>>): TransportDocument {
  const d = transportFixture();
  d.reservation_id = editor.initial.reservation_id;
  d.header.type = editor.reviewed.type as TransportDocument['header']['type'];
  return d;
}
async function pending() {
  const { ref, store } = await review(),
    editor = await form(ref),
    d = document(editor);
  failCheck = true;
  await expect(editor.save(d)).rejects.toThrow('Outcome unavailable');
  editor.close();
  failCheck = false;
  return { ref, store, d };
}

it('atomically binds the complete multileg document, catalog observations and clocks without changing source facts', async () => {
  const { ref, store } = await review(),
    editor = await form(ref),
    d = document(editor);
  d.route.endpoints[0].source = { kind: 'airport', id: crypto.randomUUID(), observed_sha256: 'a'.repeat(64) };
  d.route.endpoints[1].source = { kind: 'place', id: crypto.randomUUID(), observed_sha256: 'b'.repeat(64) };
  const stop = {
    ...structuredClone(d.route.endpoints[1]),
    id: crypto.randomUUID(),
    sequence: 2,
    source: { kind: 'manual' as const },
  };
  d.route.endpoints[1].role = 'stop';
  d.route.endpoints.push(stop);
  d.route.legs[0].carrier = { kind: 'airline', id: crypto.randomUUID(), observed_sha256: 'c'.repeat(64) };
  const leg = {
    ...structuredClone(d.route.legs[0]),
    id: crypto.randomUUID(),
    sequence: 1,
    from_endpoint_id: d.route.endpoints[1].id,
    to_endpoint_id: stop.id,
  };
  d.route.legs.push(leg);
  d.schedule.legs[0].departure = {
    date: { kind: 'civil', value: '2026-12-20' },
    local_time: '00:00:30.123456',
    time_zone: 'Europe/Paris',
    utc_offset_seconds: 3600,
  };
  d.schedule.legs[0].arrival = {
    date: { kind: 'unspecified' },
    local_time: '03:20:04.987654',
    time_zone: null,
    utc_offset_seconds: null,
  };
  d.schedule.legs.push({
    leg_id: leg.id,
    departure: {
      date: { kind: 'day', day_id: crypto.randomUUID(), observed_civil_day: null },
      local_time: '00:00',
      time_zone: null,
      utc_offset_seconds: null,
    },
    arrival: structuredClone(d.schedule.legs[0].arrival),
  });
  const before = (await store.read(ref.jobId)).items[0].original;
  expect((await editor.save(d)).document).toEqual(d);
  expect(original().document).toEqual(d);
  expect(saves()).toHaveLength(1);
  const saved = await store.read(ref.jobId);
  expect(saved.job).toMatchObject({ format: 'family.import-review.v2', boundItemIds: [ref.itemId] });
  expect(saved.items[0].save).toMatchObject({ format: 'family.import-transport-save.v1', review_revision: 1 });
  expect(saved.items[0].original).toEqual(before);
  expect(saved.items[0].original.metadata).toMatchObject({ price: '93.2500', priceCurrency: 'EUR' });
  expect((await store.files(ref.jobId))[0].name).toBe('flight.html');
  expect((await transportDocumentArchiveSnapshot(captureWriteSession())).entries).toHaveLength(1);
  editor.close();
});
it.each(manualTransportTypes)(
  'dispatches the complete reviewed %s type without a legacy booking writer',
  async (type) => {
    const { ref } = await review({ type }),
      editor = await form(ref),
      d = document(editor);
    await editor.save(d);
    expect(original().document).toEqual(d);
    expect(saves()).toHaveLength(1);
    editor.close();
  }
);
it.each([{ file: true }, { expense: true }, { stay: true }, { type: 'transit' }])(
  'refuses unsupported %j before protocol reads',
  async (choice) => {
    const { ref, store } = await review(choice);
    await expect(open(ref)).rejects.toThrow();
    expect(boundary.rpc).not.toHaveBeenCalled();
    expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
  }
);
it.each(['type', 'identity', 'extra', 'clock'] as const)(
  'corrects invalid %s in the same form before freezing any original',
  async (kind) => {
    const { ref, store } = await review(),
      editor = await form(ref),
      d = document(editor),
      bad = structuredClone(d);
    if (kind === 'type') bad.header.type = 'train';
    if (kind === 'identity') bad.reservation_id = crypto.randomUUID();
    if (kind === 'extra') Object.assign(bad, { expense: { amount: 12 } });
    if (kind === 'clock') bad.schedule.legs[0].departure.utc_offset_seconds = 3600;
    await expect(editor.save(bad)).rejects.toThrow();
    expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    await editor.save(d);
    expect(saves()).toHaveLength(1);
    editor.close();
  }
);
it('recovers a lost commit reply after cold reopen without a new context or child identities', async () => {
  const { ref } = await review(),
    editor = await form(ref),
    d = document(editor);
  loseSave = true;
  await expect(editor.save(d)).rejects.toThrow('Committed reply lost');
  editor.close();
  const c = structuredClone(original()),
    contexts = calls('get_family_transport_document_context_v1').length;
  currentOfflineDatabase().close();
  await reopenForUser(importOwner.native_user);
  const r = await recovery(ref);
  expect(r.original.body).toMatchObject({ command: c });
  expect((await r.recovery.retry()).status).toBe('committed');
  expect(calls('get_family_transport_document_context_v1')).toHaveLength(contexts);
  expect(saves()).toHaveLength(1);
  expect(original()).toEqual(c);
  r.close();
});
it('resumes an unknown original with the same operation and complete route exactly once', async () => {
  const { ref, d } = await pending(),
    r = await recovery(ref),
    row = structuredClone(r.original);
  expect((await r.recovery.check()).status).toBe('unknown');
  expect((await r.recovery.retry()).status).toBe('committed');
  expect(original().operation_id).toBe(row.id);
  expect(original().document).toEqual(d);
  expect((await r.recovery.retry()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  r.close();
});
it('two open import forms cannot create two operations for one review', async () => {
  const { ref } = await review(),
    a = await form(ref),
    b = await form(ref);
  const result = await Promise.allSettled([a.save(document(a)), b.save(document(b))]);
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(saves()).toHaveLength(1);
  expect(decisions.size).toBe(1);
  a.close();
  b.close();
});
it('a storage failure rolls back both queue and association before dispatch, allowing unchanged retry', async () => {
  const { ref, store } = await review(),
    editor = await form(ref),
    d = document(editor);
  vi.spyOn(offlineDb.familyImportItems, 'update').mockRejectedValueOnce(Error('Binding storage full'));
  await expect(editor.save(d)).rejects.toThrow('Binding storage full');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
  expect(saves()).toHaveLength(0);
  await editor.save(d);
  expect(saves()).toHaveLength(1);
  editor.close();
});
it('rejects a stale review and prevents edits or skipping once bound', async () => {
  const { ref, store } = await review(),
    editor = await form(ref),
    d = document(editor);
  const item = (await store.read(ref.jobId)).items[0];
  if (!item.reviewed || !item.followups) throw Error('Missing reviewed fixture');
  await store.review(ref.jobId, ref.itemId, 1, { kind: 'reviewed', item: item.reviewed, followups: item.followups });
  await expect(editor.save(d)).rejects.toThrow('current review');
  editor.close();
  const ref2 = { ...ref, revision: 2 },
    e = await form(ref2);
  await e.save(document(e));
  await expect(store.review(ref.jobId, ref.itemId, 2, { kind: 'skipped' })).rejects.toThrow();
  expect(saves()).toHaveLength(1);
  e.close();
});
it.each(['missing', 'ordinary', 'future', 'revision'] as const)(
  'preserves but refuses a %s transport binding',
  async (kind) => {
    const { ref, store } = await pending(),
      item = (await store.read(ref.jobId)).items[0];
    const binding = structuredClone(item.save) as Record<string, unknown>;
    if (kind === 'missing') await offlineDb.familyImportItems.update(ref.itemId, { save: undefined });
    else {
      if (kind === 'ordinary') binding.format = 'family.import-booking-save.v1';
      if (kind === 'future') binding.format = 'family.import-transport-save.v99';
      if (kind === 'revision') binding.review_revision = 999;
      await offlineDb.familyImportItems.update(ref.itemId, { save: binding });
    }
    const before = boundary.rpc.mock.calls.length;
    await expect(open(ref)).rejects.toThrow();
    expect(boundary.rpc.mock.calls).toHaveLength(before);
    expect(await offlineDb.mutationQueue.count()).toBe(1);
  }
);
it('a later sign-in can inspect or cancel an unknown original but cannot submit it', async () => {
  const { ref } = await pending();
  sid = crypto.randomUUID();
  invalidateOfflineSession();
  const r = await recovery(ref);
  expect((await r.recovery.check()).status).toBe('unknown');
  await expect(r.recovery.retry()).rejects.toThrow('earlier sign-in');
  expect((await r.recovery.cancel()).status).toBe('cancelled');
  expect(saves()).toHaveLength(0);
  r.close();
});
it('a lost cancellation reply cannot be retried as a new save or review', async () => {
  const { ref, store } = await pending(),
    r = await recovery(ref);
  loseCancel = true;
  await expect(r.recovery.cancel()).rejects.toThrow('Cancellation reply lost');
  r.close();
  const again = await recovery(ref);
  expect((await again.recovery.retry()).status).toBe('cancelled');
  await expect(store.review(ref.jobId, ref.itemId, 1, { kind: 'skipped' })).rejects.toThrow();
  expect(saves()).toHaveLength(0);
  expect(decisions.size).toBe(1);
  again.close();
});
it('a failed refresh leaves the committed original recoverable without resending', async () => {
  const { ref } = await review(),
    e = await form(ref);
  failRefresh = true;
  await expect(e.save(document(e))).rejects.toThrow('saved');
  e.close();
  const r = await recovery(ref);
  await expect(r.recovery.check()).rejects.toThrow('confirmed');
  failRefresh = false;
  expect((await r.recovery.check()).status).toBe('committed');
  expect(saves()).toHaveLength(1);
  r.close();
});
it.each(['source', 'closed', 'trip', 'offline', 'session'] as const)(
  'a form retired by %s cannot retain or dispatch a save',
  async (reason) => {
    const { ref } = await review(),
      editor = await form(ref),
      d = document(editor);
    if (reason === 'source') await fixture.switchTo({ ...importOwner, source: 'http://localhost:55331' });
    if (reason === 'closed') editor.close();
    if (reason === 'trip') useTripStore.setState({ trip: { id: native + 1 } as never });
    if (reason === 'offline') setForcedOffline(true);
    if (reason === 'session') invalidateOfflineSession();
    await expect(editor.save(d)).rejects.toThrow();
    expect(saves()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    editor.close();
  }
);
it('refuses context save denial before any local original is bound', async () => {
  const { ref, store } = await review();
  denied = true;
  await expect(open(ref)).rejects.toThrow('cannot be edited');
  expect((await store.read(ref.jobId)).items[0].save).toBeUndefined();
  expect(saves()).toHaveLength(0);
});
it('coalesces repeated saves from the same open form and refuses changing its frozen document', async () => {
  const { ref } = await review(),
    e = await form(ref),
    d = document(e);
  loseSave = true;
  await expect(e.save(d)).rejects.toThrow('Committed reply lost');
  await expect(e.save({ ...d, header: { ...d.header, title: 'Changed' } })).rejects.toThrow('original transport save');
  const result = await Promise.all([e.save(d), e.save(d)]);
  expect(result[0]).toEqual(result[1]);
  expect(saves()).toHaveLength(1);
  e.close();
});
it('never rebuilds or dispatches when a bound original is missing from both queue and archive', async () => {
  const { ref } = await pending();
  await offlineDb.mutationQueue.clear();
  const r = await recovery(ref),
    before = boundary.rpc.mock.calls.length;
  await expect(r.recovery.retry()).rejects.toThrow('original transport work changed');
  expect(boundary.rpc.mock.calls).toHaveLength(before);
  expect(saves()).toHaveLength(0);
  r.close();
});
it('an already open form rechecks an unsupported binding before retry dispatch', async () => {
  const { ref, store } = await review(),
    e = await form(ref),
    d = document(e);
  failCheck = true;
  await expect(e.save(d)).rejects.toThrow('Outcome unavailable');
  failCheck = false;
  const item = (await store.read(ref.jobId)).items[0];
  await offlineDb.familyImportItems.update(ref.itemId, { save: { ...(item.save as object), format: 'future' } });
  const before = boundary.rpc.mock.calls.length;
  await expect(e.save(d)).rejects.toThrow('unsupported');
  expect(boundary.rpc.mock.calls).toHaveLength(before);
  expect(await offlineDb.mutationQueue.count()).toBe(1);
  e.close();
});
it.each(['source', 'trip', 'actor', 'native'] as const)(
  'refuses a %s mismatch in a bound original before RPC',
  async (field) => {
    const { ref, store } = await pending(),
      item = (await store.read(ref.jobId)).items[0];
    const binding = structuredClone(item.save) as {
      original: {
        tripId: number;
        body: { source_url: string; command: { scope: { trip_id: string; user_id: string } } };
      };
    };
    if (field === 'source') binding.original.body.source_url = 'https://another.invalid';
    if (field === 'trip') binding.original.body.command.scope.trip_id = crypto.randomUUID();
    if (field === 'actor') binding.original.body.command.scope.user_id = crypto.randomUUID();
    if (field === 'native') binding.original.tripId++;
    await offlineDb.familyImportItems.update(ref.itemId, { save: binding });
    const before = boundary.rpc.mock.calls.length;
    await expect(open(ref)).rejects.toThrow();
    expect(boundary.rpc.mock.calls).toHaveLength(before);
    expect(await offlineDb.mutationQueue.count()).toBe(1);
  }
);
it('lossless v4 export keeps the transport association, exact original and source document for non-replay recovery', async () => {
  const { ref, store } = await pending(),
    item = (await store.read(ref.jobId)).items[0],
    prepared = await prepareOriginalWorkExport();
  try {
    const envelope = JSON.parse(await prepared.blob.text()),
      payload = JSON.parse(envelope.payload);
    expect(envelope.format).toBe('family.original-work.v4');
    expect(payload.automatic_replay).toBe(false);
    expect(envelope.payload).toContain('family.import-transport-save.v1');
    expect(envelope.payload).toContain((item.save as { original: { id: string } }).original.id);
    expect(payload.graph.nodes.some((n: { kind: string }) => n.kind === 'blob')).toBe(true);
    expect(payload.counts.booking_import_reviews.familyImportItems).toBe(1);
  } finally {
    prepared.dispose();
  }
});
