import { vi } from 'vitest';
import api from '../../src/api/client';
import {
  bookingReviewWorkspaceView,
  type BookingReviewProposal,
  type BookingReviewWorkspaceView,
} from '../../src/integrations/family/bookingReviewWorkspaceContract';
import { createBookingReviewWorkspacePort } from '../../src/integrations/family/bookingReviewWorkspacePort';
import { createBookingUnitHandler } from '../../src/integrations/family/bookingUnitHandler';
import { bookingUnitReviewCommand } from '../../src/integrations/family/bookingUnitReviewContract';
import { createBookingUnitReviewHandler } from '../../src/integrations/family/bookingUnitReviewHandler';
import { bookingUnitOriginal, type BookingUnitOriginal } from '../../src/integrations/family/bookingUnitVersions';
import { checkedCompletePlannerView } from '../../src/integrations/family/completePlannerContract';
import { projectCompleteReservations } from '../../src/integrations/family/completePlannerProjection';
import { NOT_HANDLED } from '../../src/integrations/family/listHandler';
import { nativeBookingBaseline } from '../../src/integrations/family/nativeBookingDetails';
import { openObservedBookingUnit } from '../../src/integrations/family/observedBookingUnit';
import { ordinaryBookingCommand, ordinaryBookingContext } from '../../src/integrations/family/ordinaryBookingContract';
import { FamilyFrontendRepository, type FamilySession } from '../../src/integrations/family/repository';
import { timedBookingCommand } from '../../src/integrations/family/timedBookingUnitContract';
import { createFamilyAxiosAdapter } from '../../src/integrations/family/transport';
import { installPlannerBookingPort, type PlannerBookingRequest } from '../../src/repo/plannerBookingPort';
import { useTripStore } from '../../src/store/tripStore';
import wire from './fixtures/ordinaryBookingWebsite.json';
import { timedBookingSimulation } from './timedBookingSimulation';

export async function ordinaryBookingWebsiteFixture(role: 'reviewer' | 'author' = 'reviewer', timed = false) {
  const view = structuredClone(wire.complete),
    initial = ordinaryBookingContext.parse(wire.context);
  const parsed = bookingReviewWorkspaceView.parse(structuredClone(wire[role]));
  if (parsed.format !== 'family.booking-unit-review-view.v2') throw new Error('Expected v2 wire');
  const timing = timedBookingSimulation(view);
  const version = timed ? 3 : 2;
  let review: BookingReviewWorkspaceView = timed ? timing.review(parsed) : parsed;
  const proposals = new Map<string, BookingReviewProposal>(review.proposals.map((q) => [q.id, q] as const));
  const state = {
    source: 'https://ordinary-booking.example.test',
    sid: review.scope.session_id,
    disposed: false,
    direct: role === 'reviewer',
    loseSave: false,
    loseReview: false,
    loseCancel: false,
    failRefresh: false,
    failOutcome: false,
  };
  let actor: FamilySession = {
    userId: review.scope.user_id,
    familyId: review.scope.family_id,
    personId: review.scope.person_id,
    user: {
      username: 'Synthetic actor',
      email: 'ordinary@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  const repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source: state.source })
  );
  await repo.session();
  const ids = (await repo.views()).ids,
    native = ids.register('trip', review.scope.trip_id);
  const scope = () => ({
    ...initial.scope,
    family_id: actor.familyId,
    user_id: actor.userId,
    person_id: actor.personId,
    session_id: state.sid,
  });
  const row = () => view.transport.booking_view.bookings[0];
  const baseRecord = () => {
    const { conversion_original_sha256: _a, copy_origin_retained: _b, ...record } = row().record;
    return record;
  };
  const bookState = () => ({
    booking: { record: baseRecord(), dates: row().dates },
    travelers: view.booking_allocations[0].person_ids,
    venue: view.booking_venues[0].venue,
  });
  const baseContext = (action = 'update', bid = row().record.id) => ({
    ...structuredClone(action === 'create' ? wire.creation_context : wire.context),
    scope: scope(),
    reservation_id: bid,
    action,
    state: action === 'create' ? null : structuredClone(bookState()),
    references: structuredClone(view.booking_references),
    observation: { ...initial.observation, trip_revision: view.revision },
    admission: { direct: state.direct, propose: true },
  });
  const context = (action = 'update', bid = row().record.id) => {
    const c = ordinaryBookingContext.parse(baseContext(action, bid));
    return timed ? timing.context(c) : c;
  };
  const freshReview = () => ({ ...structuredClone(review), scope: scope(), revision: view.revision });
  const originals = new Map<string, BookingUnitOriginal>(),
    statuses = new Map<string, string>(),
    decisions = new Map<
      string,
      { command: ReturnType<typeof bookingUnitReviewCommand.parse>; receipt: ReturnType<typeof ack> }
    >(),
    cancelled = new Map<string, unknown>();
  function ack(p: BookingUnitOriginal, status: string) {
    return {
      format: 'family.booking-unit-receipt.v1',
      operation_id: p.command.operation_id,
      trip_id: p.command.scope.trip_id,
      reservation_id: p.command.reservation_id,
      action: p.command.action,
      status,
      changed: status === 'committed',
      read_current_required: true,
    };
  }
  const apply = (p: BookingUnitOriginal) => {
    if (p.format === 'family.booking-unit-intent.v6')
      throw new Error(
        'This ordinary-booking fixture cannot simulate a conversion. Use the real conversion API packets.'
      );
    const b = p.command.booking;
    if (p.command.action === 'create')
      row().record.id =
        row().dates.reservation_id =
        view.booking_allocations[0].reservation_id =
        view.booking_venues[0].reservation_id =
          p.command.reservation_id;
    for (const k of ['title', 'type', 'status', 'notes', 'url', 'confirmation_code'] as const)
      if (k in b) Object.assign(row().record, { [k]: b[k] });
    if ('venue' in b)
      view.booking_venues[0].venue = {
        location_id: b.venue.location_id ?? null,
        address_text: b.venue.address_text ?? null,
      };
    if ('visit_id' in b) {
      row().record.schedule_item_id = b.visit_id;
      row().visit_state = b.visit_id ? 'active' : 'none';
    }
    if (b.dates) Object.assign(row().dates, b.dates);
    if ('timing' in b && b.timing) timing.apply(p.command.reservation_id, b.timing);
    view.booking_allocations[0].person_ids = [...p.command.travelers];
    view.revision++;
    view.planner.state.trip_revision =
      view.transport.booking_view.trip_revision =
      view.lodgings.revision =
        view.revision;
  };
  const remove = (q: BookingReviewProposal) => {
    review = bookingReviewWorkspaceView.parse({
      ...review,
      proposals: review.proposals.filter((r) => r.id !== q.id),
      current: review.current.filter((r) => r.reservation_id !== q.intent.reservation_id),
    });
  };
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (name === `get_family_booking_unit_context_v${version}`)
      return context(String(args.p_action), String(args.p_reservation_id));
    if (name === `get_family_booking_unit_review_view_v${version}`) return freshReview();
    if (name === `save_family_booking_unit_v${version}` || name === `get_family_booking_unit_outcome_v${version}`) {
      const command = (timed ? timedBookingCommand : ordinaryBookingCommand).parse(args.p_command),
        p = bookingUnitOriginal.parse({
          format: `family.booking-unit-intent.v${version}`,
          source_url: state.source,
          command,
        }),
        id = command.operation_id;
      if (name.startsWith('get_')) {
        if (state.failOutcome) throw new Error('Outcome unavailable');
        const q = [...proposals.values()].find((q) => q.operation_id === id);
        if (!statuses.has(id) && q) statuses.set(id, 'proposed');
        if (args.p_cancel && ['unknown', 'proposed'].includes(statuses.get(id) ?? 'unknown')) {
          statuses.set(id, 'cancelled');
          if (q) remove(q);
        }
        if (state.loseCancel) {
          state.loseCancel = false;
          throw new Error('Cancel response lost');
        }
        const status = statuses.get(id) ?? 'unknown';
        return {
          format: `family.booking-unit-outcome.v${version}`,
          current_scope: scope(),
          operation_id: id,
          trip_id: command.scope.trip_id,
          reservation_id: command.reservation_id,
          status,
          acknowledgement: status === 'unknown' ? null : ack(p, status),
        };
      }
      if (!originals.has(id)) {
        originals.set(id, p);
        statuses.set(id, command.publication === 'direct' ? 'committed' : 'proposed');
        if (command.publication === 'direct') apply(p);
      }
      if (state.loseSave) {
        state.loseSave = false;
        throw new Error('Save response lost');
      }
      return ack(p, statuses.get(id));
    }
    const c = bookingUnitReviewCommand.parse(args.p_command),
      q = proposals.get(c.proposal_id);
    if (!q) throw new Error('Unknown submitted proposal');
    const p = bookingUnitOriginal.parse({
      format: `family.booking-unit-intent.v${version}`,
      source_url: state.source,
      command: timed ? timing.command(wire.proposal) : wire.proposal,
    });
    if (name === 'get_family_booking_unit_review_outcome_v2') {
      const prior = decisions.get(c.operation_id);
      if (args.p_cancel && !prior && !cancelled.has(c.operation_id)) cancelled.set(c.operation_id, c);
      return {
        format: 'family.booking-unit-review-outcome.v2',
        current_scope: scope(),
        operation_id: c.operation_id,
        proposal_id: c.proposal_id,
        status: prior ? 'committed' : cancelled.has(c.operation_id) ? 'cancelled' : 'unknown',
        acknowledgement: prior?.receipt ?? null,
      };
    }
    if (name !== `review_family_booking_unit_v${version}`) throw new Error('Wrong original protocol: ' + name);
    if (cancelled.has(c.operation_id)) throw new Error('Original review cancelled');
    if (!decisions.has(c.operation_id)) {
      const receipt = ack(p, c.accept ? 'committed' : 'rejected');
      decisions.set(c.operation_id, { command: c, receipt });
      statuses.set(p.command.operation_id, c.accept ? 'committed' : 'rejected');
      if (c.accept) apply(p);
      remove(q);
    }
    if (state.loseReview) {
      state.loseReview = false;
      throw new Error('Review response lost');
    }
    return decisions.get(c.operation_id).receipt;
  });
  const auth = async () => ({ user_id: actor.userId, session_id: state.sid });
  const handler = createBookingUnitHandler(repo, { source: () => state.source, rpc, auth }),
    reviewHandler = createBookingUnitReviewHandler(repo, { source: () => state.source, rpc, auth });
  api.defaults.adapter = createFamilyAxiosAdapter(async (request) => {
    const result = await reviewHandler(request);
    return result === NOT_HANDLED ? handler(request) : result;
  });
  const hydrate = vi.fn(async () => {
    if (state.failRefresh) throw new Error('Complete read unavailable');
    const current = { ...(timed ? timing.complete() : view), scope: scope() };
    current.transport.booking_view.user_id = current.lodgings.scope.user_id = actor.userId;
    current.transport.booking_view.person_id = current.lodgings.scope.person_id = actor.personId;
    current.lodgings.scope.session_id = state.sid;
    // These form cases use the owner's read; author-only review cases do not reproject another actor's planner packet.
    if (actor.userId !== initial.scope.user_id) return;
    const checked = await checkedCompletePlannerView(current, {
      trip_id: scope().trip_id,
      family_id: actor.familyId,
      user_id: actor.userId,
      person_id: actor.personId,
      layer: 'published',
    });
    useTripStore.setState({ reservations: projectCompleteReservations(checked, await repo.views()) });
  });
  useTripStore.setState({
    trip: { id: native, title: 'Synthetic ordinary Trip' } as never,
    days: [],
    places: [],
    assignments: {},
    files: [],
    budgetItems: [],
  });
  if (role === 'reviewer') await hydrate();
  const request = (): PlannerBookingRequest => ({
    tripId: native,
    original: useTripStore.getState().reservations[0] ?? null,
    places: [],
    accommodations: [],
    withCheckInEnd: true,
  });
  const open = (r = request()) =>
    openObservedBookingUnit(repo, r, hydrate, {
      qualified: true,
      ordinary: true,
      timed,
      source: () => state.source,
      disposed: () => state.disposed,
      auth,
    });
  const release = installPlannerBookingPort({ unitMode: true, open });
  const port = createBookingReviewWorkspacePort(repo, hydrate, {
    qualified: true,
    ordinary: true,
    timed,
    source: () => state.source,
    disposed: () => state.disposed,
    auth,
  });
  return {
    state,
    repo,
    ids,
    native,
    context,
    timing,
    view,
    review: () => review,
    port,
    open,
    request,
    auth,
    rpc,
    hydrate,
    release,
    originals,
    decisions,
    statuses,
    row,
    fields: () => nativeBookingBaseline(request().original, request()),
    actor: () => actor,
    setActor: (a: FamilySession) => {
      actor = a;
    },
    selected: () => initial.state.travelers.map((id) => ids.register('person', id)),
    writes: () => rpc.mock.calls.filter(([name]) => name === `save_family_booking_unit_v${version}`),
  };
}
export type OrdinaryBookingFixture = Awaited<ReturnType<typeof ordinaryBookingWebsiteFixture>>;
