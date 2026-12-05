import { extractBookingFiles } from '@family/backend/booking-import';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { largeTransportProposalDocument } from '../../../tests/helpers/largeTransportProposal';
import { familyImportPreview } from './bookingImportPreview';
import { openFamilyImportStore } from './bookingImportRetention';
import { importSourceFields } from './bookingImportSourceReview';
import { nativeImportCommandParts } from './importNativeCommand';
import { makeNativeImportConfirmation } from './importNativeConfirmation';
import { checkedNativeContext } from './importNativeDraftContract';
import { openNativeImportRecovery } from './importNativeRecovery';
import { checkedNativeImportBinding, createNativeImportWriter } from './importNativeSaveBinding';
import { createTransportProposalPort } from './transportProposalPort';
/** Optional owned-local HTTP qualification; never points at a hosted Supabase. */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import wire from '../../../tests/helpers/fixtures/transportProposalUnits.json';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { offlineDb } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitArchiveSnapshot } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { createBookingUnitReviewHandler } from './bookingUnitReviewHandler';
import { bookingUnitReviewArchiveSnapshot } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { familyBookingUnitRepo } from './bookingUnitTransport';
import { NOT_HANDLED } from './listHandler';
import { openObservedTransportProposal } from './observedTransportProposal';
import { openObservedTransportProposalReview } from './observedTransportProposalReview';
import { FamilyFrontendRepository } from './repository';
import { createFamilyAxiosAdapter } from './transport';

const filename = process.env.FAMILY_TRANSPORT_LOCAL_FIXTURE;
const input = filename
  ? (JSON.parse(readFileSync(filename, 'utf8')) as {
      api: string;
      rest_api: string;
      anon: string;
      token: string;
      family: string;
      user: string;
      person: string;
      session: string;
      trip: string;
    })
  : undefined;
const originalAdapter = api.defaults.adapter;
let repo: FamilyFrontendRepository, native: number, stop: () => void, loseSave: boolean, loseReview: boolean;
const tracked = new Map<string, { reservation: string; command: unknown }>();
const calls: string[] = [];
const auth = async () => ({ user_id: input.user, session_id: input.session });
const rpc = async (name: string, args: Record<string, unknown>) => {
  if (!input || new URL(input.api).hostname !== '127.0.0.1' || new URL(input.rest_api).hostname !== '127.0.0.1')
    throw new Error('Owned loopback fixture required');
  const response = await fetch(input.rest_api + '/rpc/' + name, {
    method: 'POST',
    headers: { apikey: input.anon, Authorization: 'Bearer ' + input.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  calls.push(name);
  const value = await response.json();
  if (!response.ok)
    throw new Error('Owned local RPC refused: ' + name + ' ' + response.status + ' ' + String(value.code));
  if (name === 'save_family_booking_unit_v7') {
    const c = args.p_command as typeof wire.create_command;
    tracked.set(c.operation_id, { reservation: c.reservation_id, command: c });
    if (loseSave) {
      loseSave = false;
      throw new Error('Synthetic lost reply after real commit');
    }
  }
  if (name === 'review_family_booking_unit_v7' && loseReview) {
    loseReview = false;
    throw new Error('Synthetic lost review reply after real commit');
  }
  return value;
};
const lifetime = () => ({
  qualified: true,
  requireNativeControls: false,
  source: () => input.api,
  disposed: () => false,
  auth,
});
async function hydrate() {
  const reservations = [];
  for (const entry of tracked.values()) {
    const outcome = await rpc('get_family_booking_unit_outcome_v7', { p_command: entry.command, p_cancel: false });
    if (outcome.status !== 'committed') continue;
    const c = await rpc('get_family_transport_document_context_v1', {
      p_trip_id: input.trip,
      p_reservation_id: entry.reservation,
    });
    reservations.push({
      id: repo.knownViews().ids.register('reservation', entry.reservation),
      family_transport_document: c.state,
    });
  }
  useTripStore.setState({ reservations: reservations as never });
}
const open = () => openObservedTransportProposal(repo, { tripId: native }, hydrate, lifetime());
function desired(f: Awaited<ReturnType<typeof open>>, publication: 'direct' | 'propose' = 'direct') {
  const document = structuredClone(wire.create_command.document);
  document.reservation_id = f.initial.reservation_id;
  // Every creation has independent normalized child identities.
  const map = new Map(document.route.endpoints.map((e) => [e.id, crypto.randomUUID()]));
  document.route.endpoints.forEach((e) => {
    e.id = map.get(e.id);
  });
  document.route.legs.forEach((l, i) => {
    l.id = crypto.randomUUID();
    l.from_endpoint_id = map.get(l.from_endpoint_id);
    l.to_endpoint_id = map.get(l.to_endpoint_id);
    document.schedule.legs[i].leg_id = l.id;
  });
  return { publication, document, travelers: [input.person] };
}

describe.skipIf(!input)('owned local real SQL/Auth/PostgREST and retained client engines', () => {
  beforeEach(async () => {
    resetAllStores();
    await resetOfflineTestDatabase();
    installTestLocks();
    _resetNetworkMode();
    setAuthed(true);
    localStorage.clear();
    Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
    loseSave = loseReview = false;
    tracked.clear();
    calls.length = 0;
    const actor = {
      userId: input.user,
      familyId: input.family,
      personId: input.person,
      user: {
        username: 'Synthetic HTTP actor',
        email: 'http@fixture.invalid',
        avatar_url: null,
        created_at: '2026-01-01',
      },
    };
    repo = new FamilyFrontendRepository(
      async () => actor,
      undefined,
      () => ({ userId: input.user, familyId: input.family, personId: input.person, source: input.api })
    );
    await repo.session();
    native = (await repo.views()).ids.register('trip', input.trip);
    useTripStore.setState({ trip: { id: native, title: 'Owned HTTP Trip' } as never, reservations: [] });
    const unit = createBookingUnitHandler(repo, { source: () => input.api, rpc, auth }),
      review = createBookingUnitReviewHandler(repo, { source: () => input.api, rpc, auth });
    api.defaults.adapter = createFamilyAxiosAdapter(async (r) => {
      const result = await unit(r);
      return result === NOT_HANDLED ? review(r) : result;
    });
    stop = installFamilyCommandRetention();
  });
  afterEach(async () => {
    stop();
    api.defaults.adapter = originalAdapter;
    setAuthed(false);
    _resetNetworkMode();
    await resetOfflineTestDatabase();
    vi.restoreAllMocks();
  });
  it('saves a complete Direct document and allocations with a single real command', async () => {
    const f = await open(),
      d = desired(f);
    const result = await f.save(d);
    expect(result.status).toBe('committed');
    expect(calls.filter((n) => n === 'save_family_booking_unit_v7')).toHaveLength(1);
    const c = await familyBookingUnitRepo.transportContext(input.trip, d.document.reservation_id, 'update');
    expect(c.state).toEqual({ document: d.document, travelers: d.travelers });
    expect((await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row.schemaVersion).toBe(21);
  });
  it('updates the complete transport under its current observed context', async () => {
    const f = await open(),
      d = desired(f);
    await f.save(d);
    const edit = await openObservedTransportProposal(
      repo,
      { tripId: native, reservationId: repo.knownViews().ids.register('reservation', d.document.reservation_id) },
      hydrate,
      lifetime()
    );
    d.document.header.notes = 'Complete observed edit';
    expect((await edit.save(d)).status).toBe('committed');
    expect(
      (await familyBookingUnitRepo.transportContext(input.trip, d.document.reservation_id, 'update')).state.document
        .header.notes
    ).toBe('Complete observed edit');
  });
  it('recovers the actual committed result after a dropped reply and a closed form', async () => {
    const f = await open(),
      d = desired(f);
    loseSave = true;
    await expect(f.save(d)).rejects.toThrow();
    f.close();
    const row = (await offlineDb.mutationQueue.toArray())[0];
    const recovery = await createBookingUnitRecovery(repo, row, { source: () => input.api, auth });
    expect((await recovery.retry()).status).toBe('committed');
    expect(calls.filter((n) => n === 'save_family_booking_unit_v7')).toHaveLength(1);
  });
  it('proposes the complete document without publication, then approves it through the real review ledger', async () => {
    const f = await open(),
      d = desired(f, 'propose');
    expect((await f.save(d)).status).toBe('proposed');
    expect(useTripStore.getState().reservations).toEqual([]);
    const review = await openObservedTransportProposalReview(repo, native, hydrate, lifetime());
    const q = review.view.proposals.find((p) => p.intent.reservation_id === d.document.reservation_id);
    expect(q.intent.document).toEqual(d.document);
    expect(review.view.current.find((c) => c.reservation_id === q.intent.reservation_id).state).toBeNull();
    expect((await review.decide(q.id, true, 'Review complete route and travelers')).status).toBe('committed');
    expect(
      (await familyBookingUnitRepo.transportContext(input.trip, d.document.reservation_id, 'update')).state
    ).toEqual({ document: d.document, travelers: d.travelers });
  });
  it('withdraws a real archived proposal without discarding its transport original', async () => {
    const f = await open(),
      d = desired(f, 'propose');
    await f.save(d);
    const before = (await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row;
    const recovery = await createBookingUnitRecovery(repo, before, { source: () => input.api, auth });
    expect((await recovery.cancel()).status).toBe('cancelled');
    expect((await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row).toEqual(before);
  });
  it('recovers a real completed review after losing its reply without reviewing twice', async () => {
    const f = await open(),
      d = desired(f, 'propose');
    await f.save(d);
    const review = await openObservedTransportProposalReview(repo, native, hydrate, lifetime()),
      q = review.view.proposals.find((p) => p.intent.reservation_id === d.document.reservation_id);
    loseReview = true;
    await expect(review.decide(q.id, false, 'Keep proposed plan for another date')).rejects.toThrow();
    review.close();
    const r = (await offlineDb.mutationQueue.toArray())[0],
      recovery = await createBookingUnitReviewRecovery(repo, r, { source: () => input.api, auth });
    const result = await recovery.retry();
    expect(result.acknowledgement.status).toBe('rejected');
    expect(calls.filter((n) => n === 'review_family_booking_unit_v7')).toHaveLength(1);
    expect((await bookingUnitReviewArchiveSnapshot(captureWriteSession())).entries[0].row.schemaVersion).toBe(22);
  });
  it('saves a large complete route through the same real retained handler path', async () => {
    const f = await open(),
      d = desired(f);
    d.document = largeTransportProposalDocument(f.initial.reservation_id) as typeof d.document;
    expect(new TextEncoder().encode(JSON.stringify(d.document)).length).toBeGreaterThan(262144);
    expect((await f.save(d)).status).toBe('committed');
    const current = await familyBookingUnitRepo.transportContext(input.trip, d.document.reservation_id, 'update');
    expect(current.state.document).toEqual(d.document);
  });
  it('opens coherent real workspace labels, proposes and approves through the UI port', async () => {
    const port = createTransportProposalPort(repo, hydrate, lifetime()),
      f = await port.open({ tripId: native }),
      d = desired(f, 'propose');
    expect(f.workspace.people.some((p) => p.person_id === input.person && p.available && p.active && p.on_trip)).toBe(
      true
    );
    expect(f.days).toHaveLength(f.context.days.length);
    expect((await f.save(d)).status).toBe('proposed');
    const r = await port.openReview(native),
      q = r.workspace.view.proposals.find((p) => p.intent.reservation_id === d.document.reservation_id);
    expect(q.intent.document).toEqual(d.document);
    expect(r.workspace.own_originals.find((o) => o.proposal_id === q.id).command.operation_id).toBe(q.operation_id);
    expect((await r.decide(q.id, true, 'Complete workspace review')).status).toBe('committed');
    port.reset();
  });
  it('restores a missing local author original for withdrawal without replay or rewriting', async () => {
    const port = createTransportProposalPort(repo, hydrate, lifetime()),
      f = await port.open({ tripId: native }),
      d = desired(f, 'propose');
    await f.save(d);
    const original = (await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row;
    const before = calls.filter((n) => n === 'save_family_booking_unit_v7').length;
    await resetOfflineTestDatabase();
    const r = await port.openReview(native),
      q = r.workspace.view.proposals.find((p) => p.intent.reservation_id === d.document.reservation_id);
    // Mutating the display copy cannot change the author original retained by the port.
    r.workspace.own_originals.find((o) => o.proposal_id === q.id).command.document.header.title =
      'Display-only mutation';
    expect((await r.withdraw(q.id)).status).toBe('cancelled');
    const restored = (await bookingUnitArchiveSnapshot(captureWriteSession())).entries[0].row;
    expect(restored.body).toEqual(original.body);
    expect(calls.filter((n) => n === 'save_family_booking_unit_v7')).toHaveLength(before);
    expect((await port.openReview(native)).view.proposals.some((p) => p.id === q.id)).toBe(false);
    expect(useTripStore.getState().reservations).toEqual([]);
    port.reset();
  });
  it.each(['direct', 'propose'] as const)(
    'confirms and atomically binds a real complete %s transport import before dispatch',
    async (publication) => {
      const base = await familyImportFixture({
        format: 'family.native-owner.v1',
        source: input.api,
        native_user: 171818,
        user_id: input.user,
        family_id: input.family,
        person_id: input.person,
      });
      try {
        repo = base.repo;
        await repo.session();
        native = (await repo.views()).ids.register('trip', input.trip);
        useTripStore.setState({ trip: { id: native, title: 'Real imported Trip' } as never, reservations: [] });
        const unit = createBookingUnitHandler(repo, { source: () => input.api, rpc, auth }),
          review = createBookingUnitReviewHandler(repo, { source: () => input.api, rpc, auth });
        api.defaults.adapter = createFamilyAxiosAdapter(async (r) => {
          const out = await unit(r);
          return out === NOT_HANDLED ? review(r) : out;
        });
        const file = new File(
            [
              '<script type="application/ld+json">' +
                JSON.stringify({
                  '@type': 'FlightReservation',
                  reservationNumber: 'REAL-IMPORT',
                  reservationFor: {
                    '@type': 'Flight',
                    name: 'Real retained transport',
                    departureAirport: { name: 'Origin', iataCode: 'AAA' },
                    arrivalAirport: { name: 'Destination', iataCode: 'BBB' },
                  },
                }) +
                '</script>',
            ],
            'transport.html',
            { type: 'text/html' }
          ),
          store = await openFamilyImportStore(repo, input.trip),
          jobId = 'family-local-' + crypto.randomUUID();
        await store.create(jobId, [file]);
        const parsed = await extractBookingFiles([file]),
          snap = await store.complete(jobId, { items: parsed.items.map(familyImportPreview), warnings: [] }),
          item = snap.items[0];
        await store.reviewSource(
          jobId,
          item.id,
          0,
          importSourceFields(item.original).map((x) => ({ path: x.path, decision: 'use', note: '' })),
          { attachDocumentIds: [], createExpense: false, createStay: false }
        );
        const ref = { jobId, itemId: item.id, revision: 1 };
        const writer = createNativeImportWriter(repo, input.trip, ref, { confirmation: () => ticket });
        const form = await openObservedTransportProposal(repo, { tripId: native }, hydrate, {
          ...lifetime(),
          workspace: true,
          nativeImport: writer,
        });
        const context = checkedNativeContext({ kind: 'transport_proposal', context: form.context }),
          opening = await store.nativeDraft.open(ref, context),
          payload = structuredClone(opening.draft.payload);
        if (payload.kind !== 'transport_proposal') throw new Error('Wrong domain');
        payload.publication = publication;
        payload.travelers = [input.person];
        const kept = await store.nativeDraft.keep(ref, opening.draft.revision, payload, context);
        const ticket = await makeNativeImportConfirmation(kept, {
          details_confirmed: true,
          followups_confirmed: true,
          fields: kept.projection.fields.map((x) => ({
            path: x.path,
            action: x.targets.length ? 'verified' : 'source_only',
            targets: x.targets,
            note: x.targets.length ? '' : 'Retained source only.',
          })),
          issues: kept.projection.issues.map((x) => ({ ...x, note: 'Reviewed source issue.' })),
        });
        const parts = nativeImportCommandParts(context, kept.payload, (await repo.views()).ids);
        expect((await form.save(parts as Parameters<typeof form.save>[0])).status).toBe(
          publication === 'direct' ? 'committed' : 'proposed'
        );
        const bound = await store.read(jobId),
          binding = await checkedNativeImportBinding(repo, bound, bound.items[0], native);
        expect(binding.format).toBe('family.import-native-save.v2');
        expect(binding.original.schemaVersion).toBe(21);
        expect(binding.original.body).toHaveProperty('command.travelers', [input.person]);
        form.close();
        const recovery = await openNativeImportRecovery(repo, input.trip, ref, { ...lifetime(), hydrate });
        expect((await recovery.recovery.check()).status).toBe(publication === 'direct' ? 'committed' : 'proposed');
        if (publication === 'propose') {
          expect((await recovery.recovery.cancel()).status).toBe('cancelled');
          const next = await store.continuation.afterOriginal(ref, 'cancelled');
          expect(next.reference.itemId).not.toBe(ref.itemId);
          expect((await store.read(jobId)).items[0]).toEqual(bound.items[0]);
        }
        expect(calls.filter((n) => n === 'save_family_booking_unit_v7')).toHaveLength(1);
        recovery.close();
      } finally {
        await base.close();
      }
    }
  );
});
