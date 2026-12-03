import { vi } from 'vitest';
import api from '../../src/api/client';
import { bookingReviewWorkspaceView } from '../../src/integrations/family/bookingReviewWorkspaceContract';
import { createBookingReviewWorkspacePort } from '../../src/integrations/family/bookingReviewWorkspacePort';
import { createBookingUnitHandler } from '../../src/integrations/family/bookingUnitHandler';
import { createBookingUnitReviewHandler } from '../../src/integrations/family/bookingUnitReviewHandler';
import { bookingUnitOriginal } from '../../src/integrations/family/bookingUnitVersions';
import { checkedCompletePlannerView } from '../../src/integrations/family/completePlannerContract';
import { projectCompleteReservations } from '../../src/integrations/family/completePlannerProjection';
import { hotelBookingHeaderData, openingHotelBooking } from '../../src/integrations/family/hotelBookingDraft';
import { hotelLocationContext } from '../../src/integrations/family/hotelLocationUnitContract';
import { NOT_HANDLED } from '../../src/integrations/family/listHandler';
import { openObservedHotelBookingUnit } from '../../src/integrations/family/observedHotelBookingUnit';
import { FamilyFrontendRepository, type FamilySession } from '../../src/integrations/family/repository';
import { createFamilyAxiosAdapter } from '../../src/integrations/family/transport';
import { installPlannerBookingPort, type PlannerBookingRequest } from '../../src/repo/plannerBookingPort';
import { useTripStore } from '../../src/store/tripStore';
import wire from './fixtures/hotelBookingForms.json';
/** Simulated transport uses actual synthetic API packets. SQL/API qualification is separate. */
export async function hotelBookingWebsiteFixture(review = false) {
  const c = hotelLocationContext.parse(structuredClone(wire.saved_context)),
    view = bookingReviewWorkspaceView.parse(structuredClone(wire.reviewer_view));
  const scope = review ? view.scope : c.scope;
  const state = {
    source: 'https://hotel.fixture.invalid',
    sid: scope.session_id,
    disposed: false,
    loseSave: false,
    loseReview: false,
    failRefresh: false,
    failOutcome: false,
    failBeforeSave: false,
  };
  let actor: FamilySession = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: { username: 'Synthetic hotel', email: 'hotel@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  const repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source: state.source })
  );
  await repo.session();
  const ids = (await repo.views()).ids,
    native = ids.register('trip', scope.trip_id),
    currentScope = () => ({ ...scope, session_id: state.sid });
  const auth = async () => ({ user_id: actor.userId, session_id: state.sid });
  useTripStore.setState({
    trip: { id: native, title: 'Synthetic hotel Trip' } as never,
    days: [],
    places: [],
    assignments: {},
    reservations: [],
    files: [],
    budgetItems: [],
  });
  if (!review) {
    const checked = await checkedCompletePlannerView(wire.saved_view, {
      trip_id: scope.trip_id,
      family_id: scope.family_id,
      user_id: scope.user_id,
      person_id: scope.person_id,
      layer: 'published',
    });
    useTripStore.setState({ reservations: projectCompleteReservations(checked, await repo.views()) });
  }
  const request = (): PlannerBookingRequest => ({
    tripId: native,
    original: useTripStore.getState().reservations.find((r) => r.type === 'hotel') ?? null,
    places: [],
    accommodations: [],
    withCheckInEnd: true,
    kind: 'hotel',
  });
  const decisions = new Map<string, { status: string; receipt: unknown }>(),
    reviewDecisions = new Map<string, unknown>(),
    cancelled = new Set<string>(),
    originals = new Map<string, ReturnType<typeof bookingUnitOriginal.parse>>();
  const receipt = (p: ReturnType<typeof bookingUnitOriginal.parse>, status: string) => ({
    ...wire.new_ack,
    operation_id: p.command.operation_id,
    trip_id: p.command.scope.trip_id,
    reservation_id: p.command.reservation_id,
    action: p.command.action,
    status,
    changed: status === 'committed',
  });
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'get_family_booking_unit_context_v5') return structuredClone(c);
    if (name === 'get_family_booking_unit_review_view_v5') return { ...structuredClone(view), scope: currentScope() };
    if (['save_family_booking_unit_v5', 'get_family_booking_unit_outcome_v5'].includes(name)) {
      const p = bookingUnitOriginal.parse({
          format: 'family.booking-unit-intent.v5',
          source_url: state.source,
          command: args.p_command,
        }),
        id = p.command.operation_id;
      if (name.startsWith('save_')) {
        if (state.failBeforeSave) throw new Error('No dispatch decision');
        originals.set(id, p);
        if (!decisions.has(id)) {
          const status = p.command.publication === 'direct' ? 'committed' : 'proposed';
          decisions.set(id, { status, receipt: receipt(p, status) });
        }
        if (state.loseSave) {
          state.loseSave = false;
          throw new Error('Save response lost');
        }
        return decisions.get(id).receipt;
      }
      if (state.failOutcome) throw new Error('Outcome unavailable');
      if (args.p_cancel && (!decisions.has(id) || decisions.get(id).status === 'proposed'))
        decisions.set(id, { status: 'cancelled', receipt: null });
      const decision = decisions.get(id);
      return {
        format: 'family.booking-unit-outcome.v5',
        current_scope: currentScope(),
        operation_id: id,
        reservation_id: p.command.reservation_id,
        trip_id: p.command.scope.trip_id,
        status: decision?.status ?? 'unknown',
        acknowledgement: decision?.receipt ?? null,
      };
    }
    if (name === 'review_family_booking_unit_v5') {
      const command = args.p_command as typeof wire.review_command;
      const a = { ...wire.review_ack, status: command.accept ? 'committed' : 'rejected' };
      reviewDecisions.set(command.operation_id, a);
      if (state.loseReview) {
        state.loseReview = false;
        throw new Error('Review response lost');
      }
      return a;
    }
    if (name === 'get_family_booking_unit_review_outcome_v2') {
      const p = args.p_command as typeof wire.review_command;
      if (args.p_cancel && !reviewDecisions.has(p.operation_id)) cancelled.add(p.operation_id);
      return {
        format: 'family.booking-unit-review-outcome.v2',
        current_scope: currentScope(),
        operation_id: p.operation_id,
        proposal_id: p.proposal_id,
        status: reviewDecisions.has(p.operation_id)
          ? 'committed'
          : cancelled.has(p.operation_id)
            ? 'cancelled'
            : 'unknown',
        acknowledgement: reviewDecisions.get(p.operation_id) ?? null,
      };
    }
    throw new Error('Unexpected hotel RPC ' + name);
  });
  const options = { source: () => state.source, rpc, auth };
  const unit = createBookingUnitHandler(repo, options),
    reviewHandler = createBookingUnitReviewHandler(repo, options),
    before = api.defaults.adapter;
  api.defaults.adapter = createFamilyAxiosAdapter(async (request) => {
    const result = await reviewHandler(request);
    return result === NOT_HANDLED ? unit(request) : result;
  });
  const hydrate = vi.fn(async () => {
    if (state.failRefresh) throw new Error('Read failed');
  });
  const lifetime = {
    qualified: true,
    hotel: true,
    ordinary: true,
    timed: true,
    source: () => state.source,
    disposed: () => state.disposed,
    auth,
  };
  const open = (r = request()) => openObservedHotelBookingUnit(repo, r, hydrate, lifetime);
  const uninstall = installPlannerBookingPort({ unitMode: true, hotelMode: true, open });
  const port = createBookingReviewWorkspacePort(repo, hydrate, lifetime);
  return {
    repo,
    ids,
    native,
    state,
    c,
    request,
    auth,
    open,
    rpc,
    port,
    hydrate,
    originals,
    decisions,
    actor: () => actor,
    setActor: (value: FamilySession) => {
      actor = value;
    },
    data: () => ({ ...hotelBookingHeaderData(request().original), family_hotel: openingHotelBooking(c) }),
    selected: () => c.state.travelers.map((id) => ids.register('person', id)),
    writes: () => rpc.mock.calls.filter(([name]) => name === 'save_family_booking_unit_v5'),
    release: () => {
      state.disposed = true;
      port.reset();
      uninstall();
      api.defaults.adapter = before;
    },
  };
}
export type HotelBookingWebsiteFixture = Awaited<ReturnType<typeof hotelBookingWebsiteFixture>>;
