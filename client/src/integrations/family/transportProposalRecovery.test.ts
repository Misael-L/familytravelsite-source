import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import legacyWire from '../../../tests/helpers/fixtures/bookingUnits.json';
import wire from '../../../tests/helpers/fixtures/transportProposalUnits.json';
import { largeTransportProposalDocument } from '../../../tests/helpers/largeTransportProposal';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { act, cleanup, fireEvent, render, screen, within } from '../../../tests/helpers/render';
import { resetAllStores } from '../../../tests/helpers/store';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import api from '../../api/client';
import { offlineDb } from '../../db/offlineDb';
import { notifyPrivateSessionEnd } from '../../db/privateSessionEvents';
import { isSupportedMutationFormat } from '../../db/queueFormat';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { installFamilyCommandRetention } from '../../sync/retainedCommand';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitOriginal } from './bookingUnitDispatch';
import { createBookingUnitHandler } from './bookingUnitHandler';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { createBookingUnitReviewHandler } from './bookingUnitReviewHandler';
import { bookingUnitReviewArchiveSnapshot, parseBookingUnitReviewRow } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { familyBookingUnitReviewRepo } from './bookingUnitReviewTransport';
import { familyBookingUnitRepo } from './bookingUnitTransport';
import { FamilyTransportProposalEditor } from './FamilyTransportProposalEditor';
import { FamilyTransportProposalReview } from './FamilyTransportProposalReview';
import { NOT_HANDLED } from './listHandler';
import { openObservedTransportProposal } from './observedTransportProposal';
import { openObservedTransportProposalReview } from './observedTransportProposalReview';
import { createPlannerBookingUnitRecovery } from './plannerBookingUnitRecovery';
import { createPlannerBookingUnitReviewRecovery } from './plannerBookingUnitReviewRecovery';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createFamilyAxiosAdapter } from './transport';
import { transportProposalCommand, transportProposalIntent } from './transportProposalContract';
import { createTransportProposalPort } from './transportProposalPort';

vi.mock('@family/backend/supabase/stayRpc', async (original) => ({
  ...(await original<typeof import('@family/backend/supabase/stayRpc')>()),
  stayAuthIdentity: () => auth(),
}));
const adapter = api.defaults.adapter,
  rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const originalScope = wire.create_command.scope,
  trip = originalScope.trip_id;
let repo: FamilyFrontendRepository, actor: FamilySession, source: string, sid: string, native: number;
let disposed: boolean, loseSave: boolean, loseCancel: boolean, loseReview: boolean, loseReviewCancel: boolean;
let failOutcome: boolean, failRefresh: boolean, direct: boolean, canReview: boolean;
let stop: () => void;
let actualPending = false;
const statuses = new Map<string, string>(),
  reviewStatuses = new Map<string, string>();
const saved = new Map<string, ReturnType<typeof transportProposalIntent.parse>['command']>();
const reviewAcks = new Map<string, unknown>();
const auth = async () => ({ user_id: actor.userId, session_id: sid });
const scope = () => ({ ...originalScope, session_id: sid });
const commands = () => rpc.mock.calls.filter(([n]) => n === 'save_family_booking_unit_v7');
const reviews = () => rpc.mock.calls.filter(([n]) => n === 'review_family_booking_unit_v7');
const owner = () => captureWriteSession();
const journal = () => bookingUnitArchiveSnapshot(owner());
const reviewJournal = () => bookingUnitReviewArchiveSnapshot(owner());
const row = async () => (await offlineDb.mutationQueue.toArray())[0];
function intent(publication: 'direct' | 'propose' = 'direct') {
  return transportProposalIntent.parse({
    format: 'family.booking-unit-intent.v7',
    source_url: source,
    command: { ...wire.create_command, operation_id: crypto.randomUUID(), scope: scope(), publication },
  });
}
function receipt(c: typeof wire.create_command, status: string) {
  return {
    format: 'family.booking-unit-receipt.v1',
    operation_id: c.operation_id,
    trip_id: trip,
    reservation_id: c.reservation_id,
    action: c.action,
    status,
    changed: status === 'committed',
    read_current_required: true,
  };
}
function outcome(c: typeof wire.create_command) {
  const status = statuses.get(c.operation_id) ?? 'unknown';
  return {
    format: 'family.booking-unit-outcome.v7',
    current_scope: scope(),
    trip_id: trip,
    reservation_id: c.reservation_id,
    operation_id: c.operation_id,
    status,
    acknowledgement: ['unknown', 'cancelled'].includes(status) ? null : receipt(c, status),
  };
}
function pending() {
  if (!actualPending)
    return {
      ...structuredClone(wire.review_view),
      scope: scope(),
      proposals: wire.review_view.proposals.map((q) => ({ ...structuredClone(q), can_review: canReview })),
    };
  const proposals = [...saved.values()]
    .filter((c) => statuses.get(c.operation_id) === 'proposed')
    .map((c) => ({
      id: c.reservation_id,
      protocol: 'family.booking-unit.v7',
      command_sha256: 'f'.repeat(64),
      operation_id: c.operation_id,
      author_person_id: c.scope.person_id,
      can_review: canReview,
      intent: {
        action: c.action,
        publication: c.publication,
        reservation_id: c.reservation_id,
        document: c.document,
        travelers: c.travelers,
      },
    }));
  return {
    format: 'family.booking-unit-review-view.v7',
    scope: scope(),
    proposals,
    current: proposals.map((p) => ({ reservation_id: p.intent.reservation_id, state: null })),
    native_controls: false,
  };
}
function mockContext(args: Record<string, unknown>) {
  return {
    ...structuredClone(wire.create_context),
    scope: scope(),
    reservation_id: args.p_reservation_id,
    admission: { direct, propose: true },
  };
}
function labels(people: readonly string[]) {
  return {
    days: wire.create_context.days.map((d) => ({ ...d, title: null })),
    people: [...new Set(people)]
      .sort()
      .map((person_id) => ({
        person_id,
        display_name: person_id === originalScope.person_id ? 'Trip owner' : 'Family traveler',
        available: true,
        is_guest: false,
        active: true,
        on_trip: true,
      })),
  };
}

const hydrate = vi.fn(async () => {
  if (failRefresh) throw new Error('Current Trip read interrupted');
  useTripStore.setState({
    reservations: [...saved.values()]
      .filter((c) => statuses.get(c.operation_id) === 'committed')
      .map((c) => ({
        id: repo.knownViews().ids.register('reservation', c.reservation_id),
        title: c.document.header.title,
        family_transport_document: {
          format: 'family.transport-document-state.v1',
          trip_id: trip,
          trip_revision: 2,
          schedule_revision: 1,
          document: structuredClone(c.document),
        },
      })) as never,
  });
});
const lifetime = () => ({
  qualified: true,
  requireNativeControls: false,
  source: () => source,
  disposed: () => disposed,
  auth,
});
const open = () => openObservedTransportProposal(repo, { tripId: native }, hydrate, lifetime());
const openReview = () => openObservedTransportProposalReview(repo, native, hydrate, lifetime());
function desired(
  f: Awaited<ReturnType<typeof open>>,
  publication: 'direct' | 'propose' = direct ? 'direct' : 'propose'
) {
  const document = structuredClone(wire.create_command.document);
  document.reservation_id = f.initial.reservation_id;
  return { publication, document, travelers: [...f.context.roster] };
}
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  installTestLocks();
  _resetNetworkMode();
  setAuthed(true);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  cleanup();
  actualPending = false;
  statuses.clear();
  reviewStatuses.clear();
  saved.clear();
  reviewAcks.clear();
  hydrate.mockClear();
  source = 'https://source.example.test';
  sid = originalScope.session_id;
  direct = canReview = true;
  disposed = loseSave = loseCancel = loseReview = loseReviewCancel = failOutcome = failRefresh = false;
  actor = {
    userId: originalScope.user_id,
    personId: originalScope.person_id,
    familyId: originalScope.family_id,
    user: {
      username: 'Synthetic transport actor',
      email: 'transport@fixture.invalid',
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
  native = (await repo.views()).ids.register('trip', trip);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic transport Trip' } as never, reservations: [] });
  rpc.mockReset().mockImplementation(async (name, args) => {
    if (name === 'get_family_booking_unit_context_v7') return mockContext(args);
    if (name === 'get_family_transport_form_workspace_v1') {
      const context = mockContext(args);
      return {
        format: 'family.transport-form-workspace.v1',
        scope: scope(),
        revision: context.observation.trip_revision,
        context,
        native_controls: false,
        ...labels(context.roster),
      };
    }
    if (name === 'get_family_booking_unit_review_view_v7') return pending();
    if (name === 'get_family_transport_review_workspace_v1') {
      const view = pending(),
        required = view.proposals.flatMap((p) => [p.author_person_id, ...p.intent.travelers]);
      return {
        format: 'family.transport-review-workspace.v1',
        scope: scope(),
        revision: wire.create_context.observation.trip_revision,
        view,
        native_controls: false,
        ...labels([...wire.create_context.roster, ...required]),
        own_originals: actualPending
          ? [...saved.values()]
              .filter((c) => statuses.get(c.operation_id) === 'proposed')
              .map((command) => ({ proposal_id: command.reservation_id, command }))
          : [],
      };
    }
    if (name.includes('review')) {
      const c = args.p_command as typeof wire.review_command;
      const status = reviewStatuses.get(c.operation_id) ?? 'unknown';
      if (name === 'get_family_booking_unit_review_outcome_v7') {
        if (failOutcome) throw new Error('Review outcome unavailable');
        if (args.p_cancel && status === 'unknown') {
          reviewStatuses.set(c.operation_id, 'cancelled');
          if (loseReviewCancel) {
            loseReviewCancel = false;
            throw new Error('Review cancellation reply lost');
          }
        }
        const final = reviewStatuses.get(c.operation_id) ?? 'unknown';
        return {
          format: 'family.booking-unit-review-outcome.v2',
          current_scope: scope(),
          operation_id: c.operation_id,
          proposal_id: c.proposal_id,
          status: final,
          acknowledgement: final === 'committed' ? reviewAcks.get(c.operation_id) : null,
        };
      }
      if (name !== 'review_family_booking_unit_v7') throw new Error('Wrong review protocol: ' + name);
      if (!canReview) throw new Error('Direct review permission ended');
      if (status !== 'unknown') throw new Error('Resolve the original review outcome');
      const q = pending().proposals.find((q) => q.id === c.proposal_id);
      expect(q).toBeDefined();
      expect(c.command_sha256).toBe(q.command_sha256);
      const ack = {
        ...wire.review_receipt,
        trip_id: trip,
        operation_id: q.operation_id,
        reservation_id: q.intent.reservation_id,
        action: q.intent.action,
        status: c.accept ? 'committed' : 'rejected',
        changed: c.accept,
      };
      if (actualPending) statuses.set(q.operation_id, c.accept ? 'committed' : 'rejected');
      reviewStatuses.set(c.operation_id, 'committed');
      reviewAcks.set(c.operation_id, ack);
      if (loseReview) {
        loseReview = false;
        throw new Error('Review reply lost');
      }
      return ack;
    }
    const c = args.p_command as typeof wire.create_command;
    if (name === 'get_family_booking_unit_outcome_v7') {
      if (failOutcome) throw new Error('Outcome unavailable');
      if (args.p_cancel && ['unknown', 'proposed'].includes(statuses.get(c.operation_id) ?? 'unknown')) {
        statuses.set(c.operation_id, 'cancelled');
        if (loseCancel) {
          loseCancel = false;
          throw new Error('Cancellation reply lost');
        }
      }
      return outcome(c);
    }
    if (name !== 'save_family_booking_unit_v7') throw new Error('Wrong transport protocol: ' + name);
    if (!direct && c.publication === 'direct') throw new Error('Direct permission ended');
    expect(await row()).toMatchObject({ id: c.operation_id, schemaVersion: 21 });
    if (statuses.has(c.operation_id)) throw new Error('Do not redispatch a known transport original');
    statuses.set(c.operation_id, c.publication === 'direct' ? 'committed' : 'proposed');
    saved.set(c.operation_id, transportProposalCommand.parse(c));
    if (loseSave) {
      loseSave = false;
      throw new Error('Save reply lost');
    }
    return receipt(c, statuses.get(c.operation_id));
  });
  const unit = createBookingUnitHandler(repo, { source: () => source, rpc, auth });
  const review = createBookingUnitReviewHandler(repo, { source: () => source, rpc, auth });
  api.defaults.adapter = createFamilyAxiosAdapter(async (r) => {
    const result = await unit(r);
    return result === NOT_HANDLED ? review(r) : result;
  });
  stop = installFamilyCommandRetention();
});
afterEach(async () => {
  cleanup();
  disposed = true;
  stop();
  api.defaults.adapter = adapter;
  setAuthed(false);
  _resetNetworkMode();
  vi.restoreAllMocks();
  await resetOfflineTestDatabase();
});

it('routes the complete context and review view through actor-bound v7 handlers', async () => {
  const id = crypto.randomUUID();
  expect((await familyBookingUnitRepo.transportContext(trip, id, 'create')).reservation_id).toBe(id);
  const v = await familyBookingUnitReviewRepo.transportView(trip);
  expect(v.proposals[0].intent.document).toEqual(wire.proposal_command.document);
  expect(v.current[0].state).toBeNull();
});
it('retains and sends one exact Direct original, then reads the complete current transport', async () => {
  const f = await open(),
    d = desired(f);
  const [a, b] = await Promise.all([f.save(d), f.save(d)]);
  expect(a).toEqual(b);
  expect(a.status).toBe('committed');
  expect(commands()).toHaveLength(1);
  expect(await offlineDb.mutationQueue.toArray()).toEqual([]);
  const j = await journal();
  expect(j.entries).toHaveLength(1);
  expect(j.entries[0].row.schemaVersion).toBe(21);
  expect(parseBookingUnitRow(j.entries[0].row).command).toMatchObject({
    document: d.document,
    travelers: d.travelers,
    publication: 'direct',
  });
  expect(useTripStore.getState().reservations[0]).toHaveProperty('family_transport_document');
});
it('returns Propose without requiring a nonexistent published booking', async () => {
  direct = false;
  const f = await open(),
    result = await f.save(desired(f));
  expect(result.status).toBe('proposed');
  expect(useTripStore.getState().reservations).toEqual([]);
  expect((await journal()).entries[0].proof).toHaveProperty('status', 'proposed');
});
it('recovers a lost save reply without redispatch or changing its original', async () => {
  const f = await open(),
    d = desired(f);
  loseSave = true;
  await expect(f.save(d)).rejects.toThrow();
  const before = structuredClone(await row());
  expect(before.schemaVersion).toBe(21);
  f.close();
  const engine = await createBookingUnitRecovery(repo, before, { source: () => source, auth });
  expect((await engine.retry()).status).toBe('committed');
  expect(commands()).toHaveLength(1);
  expect((await journal()).entries[0].row).toEqual(before);
});
it.each(['publication', 'document', 'travelers'] as const)(
  'never changes the frozen %s after a lost reply',
  async (key) => {
    const f = await open(),
      d = desired(f);
    loseSave = true;
    await expect(f.save(d)).rejects.toThrow();
    if (key === 'publication') d.publication = 'propose';
    if (key === 'document') d.document.header.notes = 'Changed after dispatch';
    if (key === 'travelers') d.travelers = [];
    await expect(f.save(d)).rejects.toThrow();
    expect(commands()).toHaveLength(1);
    expect(await row()).toBeDefined();
  }
);
it('retries refresh after a retained successful decision without resubmitting', async () => {
  const f = await open(),
    d = desired(f);
  failRefresh = true;
  await expect(f.save(d)).rejects.toThrow(/refresh/);
  expect((await journal()).entries[0].proof).toHaveProperty('status', 'committed');
  failRefresh = false;
  expect((await f.save(d)).status).toBe('committed');
  expect(commands()).toHaveLength(1);
});
it('withdraws an archived transport proposal and keeps the original row and proof', async () => {
  direct = false;
  const f = await open();
  await f.save(desired(f));
  const before = (await journal()).entries[0].row;
  const engine = await createBookingUnitRecovery(repo, before, { source: () => source, auth });
  expect((await engine.cancel()).status).toBe('cancelled');
  const j = await journal();
  expect(j.entries[0].row).toEqual(before);
  expect(j.entries[0].state).toBe('cancelled');
  expect(commands()).toHaveLength(1);
});
it('durably arms unknown cancellation before a lost reply and retries cancellation only', async () => {
  const p = intent(),
    r = await retainBookingUnit(owner(), p, native);
  const engine = await createBookingUnitRecovery(repo, r, { source: () => source, auth });
  loseCancel = true;
  await expect(engine.cancel()).rejects.toThrow();
  expect((await journal()).entries[0].state).toBe('pending');
  expect((await engine.retry()).status).toBe('cancelled');
  expect(commands()).toHaveLength(0);
});
it('cold planner recovery presents the transport title and same original', async () => {
  const p = intent();
  await retainBookingUnit(owner(), p, native);
  const recovery = createPlannerBookingUnitRecovery(repo, trip, { source: () => source, current: () => true });
  const task = await recovery.inspect();
  expect(task?.name).toBe(p.command.document.header.title);
  expect(await task?.retry()).toBe('committed');
  expect(commands()).toHaveLength(1);
});
it('an earlier sign-in may inspect and cancel, but cannot redispatch an unknown original', async () => {
  const p = intent(),
    r = await retainBookingUnit(owner(), p, native);
  sid = crypto.randomUUID();
  const recovery = await createBookingUnitRecovery(repo, r, { source: () => source, auth });
  expect((await recovery.check()).status).toBe('unknown');
  await expect(recovery.retry()).rejects.toThrow();
  expect((await recovery.cancel()).status).toBe('cancelled');
  expect(commands()).toHaveLength(0);
});
it.each(['account', 'source', 'offline', 'closed', 'sign-in'] as const)(
  'refuses a new transport dispatch after %s changes',
  async (kind) => {
    const f = await open(),
      d = desired(f);
    if (kind === 'account') actor = { ...actor, familyId: crypto.randomUUID() };
    if (kind === 'source') source = 'https://other.example.test';
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'closed') f.close();
    if (kind === 'sign-in') sid = crypto.randomUUID();
    await expect(f.save(d)).rejects.toThrow();
    expect(commands()).toHaveLength(0);
    expect(await offlineDb.mutationQueue.toArray()).toEqual([]);
  }
);
it('refuses default native admission, denied publication, and an unknown traveler before retention', async () => {
  await expect(
    openObservedTransportProposal(repo, { tripId: native }, hydrate, { ...lifetime(), requireNativeControls: true })
  ).rejects.toThrow(/admitted/);
  direct = false;
  const f = await open(),
    d = desired(f, 'direct');
  await expect(f.save(d)).rejects.toThrow();
  d.publication = 'propose';
  d.travelers = [crypto.randomUUID()];
  await expect(f.save(d)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.toArray()).toEqual([]);
  expect(commands()).toHaveLength(0);
});
it('uses review schema22 and the proposal author operation in its durable acknowledgement', async () => {
  const f = await openReview(),
    q = f.view.proposals[0];
  const result = await f.decide(q.id, true, 'Reviewed complete route');
  expect(result.status).toBe('committed');
  expect(result.acknowledgement.operation_id).toBe(q.operation_id);
  expect(reviews()).toHaveLength(1);
  const j = await reviewJournal();
  expect(j.entries[0].row.schemaVersion).toBe(22);
  expect(parseBookingUnitReviewRow(j.entries[0].row).booking.operation_id).toBe(q.operation_id);
});
it('preserves a rejection as a completed review without claiming publication', async () => {
  const f = await openReview();
  const result = await f.decide(f.view.proposals[0].id, false, null);
  expect(result.acknowledgement.status).toBe('rejected');
  expect(result.acknowledgement.changed).toBe(false);
});
it('recovers a lost review reply from a cold planner view without replaying the decision', async () => {
  const f = await openReview();
  loseReview = true;
  await expect(f.decide(f.view.proposals[0].id, true, null)).rejects.toThrow();
  const before = structuredClone(await row());
  f.close();
  const recovery = createPlannerBookingUnitReviewRecovery(repo, trip, { source: () => source, current: () => true });
  expect(await (await recovery.inspect())?.retry()).toBe('committed');
  expect(reviews()).toHaveLength(1);
  expect((await reviewJournal()).entries[0].row).toEqual(before);
});
it('unknown review cancellation leaves the proposal unreviewed and prevents later redispatch', async () => {
  const f = await openReview();
  failOutcome = true;
  await expect(f.decide(f.view.proposals[0].id, true, null)).rejects.toThrow();
  failOutcome = false;
  const r = await row(),
    engine = await createBookingUnitReviewRecovery(repo, r, { source: () => source, auth });
  loseReviewCancel = true;
  await expect(engine.cancel()).rejects.toThrow();
  expect((await reviewJournal()).entries[0].state).toBe('pending');
  expect((await engine.retry()).status).toBe('cancelled');
  expect(reviews()).toHaveLength(0);
  expect(pending().proposals).toHaveLength(1);
});
it('binds review decisions to the internally retained complete view, ignoring a mutated display clone', async () => {
  const f = await openReview(),
    q = f.view.proposals[0],
    originalId = q.id;
  q.command_sha256 = 'f'.repeat(64);
  q.operation_id = crypto.randomUUID();
  q.intent.document.header.title = 'Mutated display';
  const result = await f.decide(originalId, true, null);
  expect(result.acknowledgement.operation_id).toBe(wire.review_view.proposals[0].operation_id);
});
it('never changes the decision after retaining a review original', async () => {
  const f = await openReview(),
    id = f.view.proposals[0].id;
  loseReview = true;
  await expect(f.decide(id, true, null)).rejects.toThrow();
  await expect(f.decide(id, false, null)).rejects.toThrow();
  expect(reviews()).toHaveLength(1);
  expect(await row()).toBeDefined();
});
it('keeps all historical booking grammars unchanged and refuses v7 in older queue stamps', async () => {
  const p = intent(),
    r = await retainBookingUnit(owner(), p, native);
  expect(isSupportedMutationFormat(r)).toBe(false);
  for (const schemaVersion of [7, 9, 11, 13, 15, 17, 19])
    expect(() => parseBookingUnitRow({ ...r, schemaVersion })).toThrow();
  expect(
    bookingUnitOriginal.parse({
      format: 'family.booking-unit-intent.v1',
      source_url: source,
      command: legacyWire.command,
    }).command
  ).toEqual(legacyWire.command);
});
it('leaves a malformed original opaque without making an authenticated RPC call', async () => {
  const p = intent();
  await expect(
    familyBookingUnitRepo.execute({
      ...p,
      command: { ...p.command, document: { ...p.command.document, attachments: [] } },
    } as never)
  ).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
it('keeps an unavailable outcome and a tampered queued row intact', async () => {
  const p = intent(),
    r = await retainBookingUnit(owner(), p, native),
    engine = await createBookingUnitRecovery(repo, r, { source: () => source, auth });
  failOutcome = true;
  await expect(engine.retry()).rejects.toThrow();
  expect(await row()).toEqual(r);
  expect(commands()).toHaveLength(0);
  await offlineDb.mutationQueue.update(r.id, { body: { ...p, command: { ...p.command, publication: 'propose' } } });
  failOutcome = false;
  await expect(engine.retry()).rejects.toThrow();
  expect(await row()).toBeDefined();
  expect(commands()).toHaveLength(0);
});

it('sends and retains a complete transport larger than the ordinary request bound', async () => {
  const f = await open(),
    d = desired(f);
  d.document = largeTransportProposalDocument(f.initial.reservation_id) as typeof d.document;
  expect(new TextEncoder().encode(JSON.stringify(d.document)).length).toBeGreaterThan(262144);
  expect((await f.save(d)).status).toBe('committed');
  expect((await journal()).entries[0].row.body).toHaveProperty('command.document.route.legs.length', 31);
});

it('refuses v7 review originals in historical or wrong domain stamps', async () => {
  const f = await openReview();
  await f.decide(f.view.proposals[0].id, true, null);
  const r = (await reviewJournal()).entries[0].row;
  for (const schemaVersion of [8, 10, 12, 14, 16, 18, 19, 20, 21])
    expect(() => parseBookingUnitReviewRow({ ...r, schemaVersion })).toThrow();
});

it('keeps malformed asynchronous context failures in the existing request error boundary', async () => {
  await expect(
    api.post(`/trips/${trip}/family/booking-unit/context`, {
      protocol: 'family.booking-unit.v7',
      reservation_id: crypto.randomUUID(),
      action: 'create',
      omitted_companion: true,
    })
  ).rejects.toMatchObject({ response: { status: 400 } });
  expect(rpc).not.toHaveBeenCalled();
});

const proposalPort = () => createTransportProposalPort(repo, hydrate, lifetime());
async function fillVisibleTransport(title = 'Train proposal') {
  await screen.findByLabelText('Transport title');
  fireEvent.change(screen.getByLabelText('Transport title'), { target: { value: title } });
  screen
    .getAllByLabelText('Stop name')
    .forEach((el, i) => fireEvent.change(el, { target: { value: i ? 'Harbor arrival' : 'Central departure' } }));
}
it.each([false, true])(
  'shared %s shell submits a Propose choice and named traveler without publication',
  async (phone) => {
    direct = false;
    actualPending = true;
    const onClose = vi.fn(),
      port = proposalPort();
    render(createElement(FamilyTransportProposalEditor, { port, request: { tripId: native }, phone, onClose }));
    await fillVisibleTransport();
    expect(screen.queryByRole('radio', { name: 'Save directly' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Family traveler' }));
    fireEvent.click(screen.getByRole('button', { name: 'Propose transport' }));
    await screen.findByText('Your transport proposal was sent for Family review. It is not published yet.');
    expect(commands()).toHaveLength(1);
    expect(useTripStore.getState().reservations).toEqual([]);
    expect((await journal()).entries[0].row.body).toHaveProperty('command.travelers', [
      wire.create_command.travelers[0],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledOnce();
    port.reset();
  }
);
it('visible direct/propose controls preserve the chosen original through a lost reply', async () => {
  const port = proposalPort();
  render(createElement(FamilyTransportProposalEditor, { port, request: { tripId: native }, onClose: vi.fn() }));
  await fillVisibleTransport('Chosen route');
  fireEvent.click(screen.getByRole('radio', { name: 'Propose for Family review' }));
  loseSave = true;
  fireEvent.click(screen.getByRole('button', { name: 'Propose transport' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Transport title')).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'Save directly' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry original save' }));
  await screen.findByText('Your transport proposal was sent for Family review. It is not published yet.');
  expect(commands()).toHaveLength(1);
  port.reset();
});
it('keeps invalid visible transport fields editable and sends nothing', async () => {
  const port = proposalPort();
  render(createElement(FamilyTransportProposalEditor, { port, request: { tripId: native }, onClose: vi.fn() }));
  await screen.findByLabelText('Transport title');
  fireEvent.click(screen.getByRole('button', { name: 'Save transport' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Transport title')).toBeEnabled();
  expect(commands()).toHaveLength(0);
  port.reset();
});
it('clears visible private transport fields synchronously at private session end', async () => {
  const port = proposalPort();
  render(createElement(FamilyTransportProposalEditor, { port, request: { tripId: native }, onClose: vi.fn() }));
  await fillVisibleTransport();
  act(() => notifyPrivateSessionEnd());
  expect(screen.queryByLabelText('Transport title')).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('session ended');
  expect(commands()).toHaveLength(0);
  port.reset();
});
async function seedVisibleProposal() {
  actualPending = true;
  const port = proposalPort(),
    f = await port.open({ tripId: native }),
    d = desired(f);
  d.publication = 'propose';
  d.document.header.title = 'Full reviewed route';
  d.document.schedule.legs[0].departure = {
    date: { kind: 'day', day_id: f.context.days[0].id, observed_civil_day: null },
    local_time: '09:15:22.123456',
    time_zone: 'America/New_York',
    utc_offset_seconds: null,
  } as never;
  await f.save(d);
  f.close();
  render(createElement(FamilyTransportProposalReview, { port, tripId: native }));
  fireEvent.click(screen.getByRole('button', { name: 'Transport proposals' }));
  await screen.findByRole('button', { name: 'View full transport proposal' });
  return { port, d };
}
it.each([true, false])(
  'visible complete review records accept=%s and shows full route/clocks and named people',
  async (accept) => {
    const { port, d } = await seedVisibleProposal();
    fireEvent.click(screen.getByRole('button', { name: 'View full transport proposal' }));
    const proposed = screen.getByRole('region', { name: 'Proposed transport' });
    expect(within(proposed).getByText(/09:15:22.123456/)).toHaveTextContent('Day 1');
    expect(within(proposed).getByText(/09:15:22.123456/)).toHaveTextContent('America/New_York');
    expect(proposed.textContent).toContain('Family traveler');
    expect(document.body.textContent).not.toContain(d.document.reservation_id);
    expect(screen.getByRole('region', { name: 'Current published transport' })).toHaveTextContent(
      'No published transport.'
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: accept ? 'Approve full transport proposal' : 'Reject full transport proposal',
      })
    );
    await screen.findByText(
      accept ? 'The full transport proposal was approved.' : 'The full transport proposal was rejected.'
    );
    expect(reviews()).toHaveLength(1);
    expect((await reviewJournal()).entries[0].proof).toHaveProperty(
      'acknowledgement.status',
      accept ? 'committed' : 'rejected'
    );
    port.reset();
  }
);
it('visible author withdrawal confirms and keeps the immutable original', async () => {
  const { port } = await seedVisibleProposal();
  const original = (await journal()).entries[0].row;
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw my transport proposal…' }));
  expect(reviews()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm transport withdrawal' }));
  await screen.findByText('Your transport proposal was withdrawn.');
  expect((await journal()).entries[0].row).toEqual(original);
  expect((await journal()).entries[0].proof).toHaveProperty('status', 'cancelled');
  port.reset();
});
it('visible review retires private details at session end', async () => {
  const { port } = await seedVisibleProposal();
  fireEvent.click(screen.getByRole('button', { name: 'View full transport proposal' }));
  act(() => notifyPrivateSessionEnd());
  expect(screen.queryByRole('region', { name: 'Proposed transport' })).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('session ended');
  port.reset();
});

it('leaves an invalid UTF-8 review note editable without retaining an attempt', async () => {
  const { port } = await seedVisibleProposal();
  fireEvent.click(screen.getByRole('button', { name: 'View full transport proposal' }));
  const note = screen.getByLabelText('Family review note');
  fireEvent.change(note, { target: { value: '😀'.repeat(6000) } });
  fireEvent.click(screen.getByRole('button', { name: 'Approve full transport proposal' }));
  await screen.findByRole('alert');
  expect(note).toBeEnabled();
  expect(reviews()).toHaveLength(0);
  expect((await offlineDb.mutationQueue.toArray()).filter((r) => r.schemaVersion === 22)).toEqual([]);
  fireEvent.change(note, { target: { value: 'Reviewed full transport.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Approve full transport proposal' }));
  await screen.findByText('The full transport proposal was approved.');
  port.reset();
});
