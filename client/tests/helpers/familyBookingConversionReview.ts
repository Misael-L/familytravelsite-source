import { vi } from 'vitest';
import api from '../../src/api/client';
import { bookingConversionCommand as bookingUnitCommand } from '../../src/integrations/family/bookingConversionUnitContract';
import {
  bookingReviewWorkspaceView,
  type BookingReviewWorkspaceView,
} from '../../src/integrations/family/bookingReviewWorkspaceContract';
import { createBookingReviewWorkspacePort } from '../../src/integrations/family/bookingReviewWorkspacePort';
import { createBookingUnitHandler } from '../../src/integrations/family/bookingUnitHandler';
import { bookingUnitReviewCommand } from '../../src/integrations/family/bookingUnitReviewContract';
import { createBookingUnitReviewHandler } from '../../src/integrations/family/bookingUnitReviewHandler';
import { NOT_HANDLED } from '../../src/integrations/family/listHandler';
import { FamilyFrontendRepository, type FamilySession } from '../../src/integrations/family/repository';
import { createFamilyAxiosAdapter } from '../../src/integrations/family/transport';
import { useTripStore } from '../../src/store/tripStore';
import fixture from './fixtures/bookingConversionJournals.json';
export async function bookingConversionReviewFixture(
  role: 'reviewer' | 'author' = 'reviewer',
  input: unknown = fixture[role === 'reviewer' ? 'mixed_owner' : 'mixed_author']
) {
  const parsed = bookingReviewWorkspaceView.parse(structuredClone(input));
  if (parsed.format !== 'family.booking-unit-review-view.v6')
    throw new Error('Expected the actual v6 mixed review fixture');
  const view: Extract<BookingReviewWorkspaceView, { format: 'family.booking-unit-review-view.v6' }> = parsed;
  const all = new Map(view.proposals.map((q) => [q.id, structuredClone(q)]));
  const state = {
    source: 'https://review-conversion.fixture.invalid',
    sid: view.scope.session_id,
    disposed: false,
    loseReview: false,
    loseWithdraw: false,
    failRead: false,
    permission: true,
    failOutcome: false,
    loseCancel: false,
    failReview: false,
  };
  let actor: FamilySession = {
    userId: view.scope.user_id,
    familyId: view.scope.family_id,
    personId: view.scope.person_id,
    user: { username: 'Synthetic actor', email: 'actor@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  const repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, familyId: actor.familyId, personId: actor.personId, source: state.source })
  );
  await repo.session();
  const native = (await repo.views()).ids.register('trip', view.scope.trip_id);
  useTripStore.setState({ trip: { id: native, title: 'Synthetic review Trip' } as never });
  view.roster.forEach((p, i) => {
    p.display_name = p.person_id === view.scope.person_id ? 'You' : `Family person ${i}`;
  });
  const auth = async () => ({ user_id: actor.userId, session_id: state.sid });
  const decisions = new Map<string, { command: unknown; status: string }>(),
    unit = new Map<string, string>();
  const reviewReceipt = (command: ReturnType<typeof bookingUnitReviewCommand.parse>) => {
    const q = all.get(command.proposal_id);
    if (!q) throw new Error('Unknown proposal');
    return {
      format: 'family.booking-unit-receipt.v1',
      operation_id: q.operation_id,
      trip_id: view.scope.trip_id,
      reservation_id: q.intent.reservation_id,
      action: q.intent.action,
      status: command.accept ? 'committed' : 'rejected',
      changed: command.accept,
      read_current_required: true,
    };
  };
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (name === 'get_family_booking_unit_review_view_v6')
      return structuredClone({ ...view, scope: { ...view.scope, session_id: state.sid } });
    if (name === 'get_family_booking_unit_outcome_v6') {
      const c = bookingUnitCommand.parse(args.p_command),
        q = [...all.values()].find((q) => q.operation_id === c.operation_id);
      if (!q) throw new Error('Unknown author original');
      let status = unit.get(c.operation_id) ?? 'proposed';
      if (args.p_cancel === true && status === 'proposed') {
        status = 'cancelled';
        unit.set(c.operation_id, status);
        view.proposals = view.proposals.filter((x) => x.id !== q.id);
        view.current = view.current.filter((x) =>
          view.proposals.some((p) => p.intent.reservation_id === x.reservation_id)
        );
        if (state.loseWithdraw) {
          state.loseWithdraw = false;
          throw new Error('Withdrawal reply lost');
        }
      }
      return {
        format: 'family.booking-unit-outcome.v6',
        current_scope: { ...view.scope, session_id: state.sid },
        operation_id: c.operation_id,
        trip_id: c.scope.trip_id,
        reservation_id: c.reservation_id,
        status,
        acknowledgement: {
          format: 'family.booking-unit-receipt.v1',
          operation_id: c.operation_id,
          trip_id: c.scope.trip_id,
          reservation_id: c.reservation_id,
          action: c.action,
          status,
          changed: status === 'committed',
          read_current_required: true,
        },
      };
    }
    const c = bookingUnitReviewCommand.parse(args.p_command),
      q = all.get(c.proposal_id);
    if (!q) throw new Error('Unknown review');
    const outcome = () => {
      const status =
        decisions.get(c.operation_id)?.status ?? (view.proposals.some((p) => p.id === q.id) ? 'unknown' : 'superseded');
      return {
        format: 'family.booking-unit-review-outcome.v2',
        current_scope: { ...view.scope, session_id: state.sid },
        operation_id: c.operation_id,
        proposal_id: c.proposal_id,
        status,
        acknowledgement: status === 'committed' ? reviewReceipt(c) : null,
      };
    };
    if (
      name ===
      (q.protocol === 'family.booking-unit.v6'
        ? 'get_family_booking_unit_review_outcome_v6'
        : 'get_family_booking_unit_review_outcome_v2')
    ) {
      if (state.failOutcome) throw new Error('Original outcome unavailable');
      if (args.p_cancel === true && outcome().status === 'unknown') {
        decisions.set(c.operation_id, { command: c, status: 'cancelled' });
        if (state.loseCancel) {
          state.loseCancel = false;
          throw new Error('Review cancellation reply lost');
        }
      }
      return outcome();
    }
    if (name !== 'review_family_booking_unit_' + q.protocol.split('.').slice(-1)[0]) throw new Error('Unqualified RPC');
    if (state.failReview) throw new Error('Original review unavailable before receipt');
    if (!state.permission) throw new Error('Review permission changed');
    const old = decisions.get(c.operation_id);
    if (old?.status === 'cancelled') throw new Error('Original cancelled');
    if (!old) {
      if (!view.proposals.some((p) => p.id === q.id)) throw new Error('Proposal already final');
      decisions.set(c.operation_id, { command: c, status: 'committed' });
      unit.set(q.operation_id, c.accept ? 'committed' : 'rejected');
      view.proposals = view.proposals.filter((x) => x.id !== q.id);
      view.current = view.current.filter((x) =>
        view.proposals.some((p) => p.intent.reservation_id === x.reservation_id)
      );
    }
    if (state.loseReview) {
      state.loseReview = false;
      throw new Error('Review reply lost');
    }
    return reviewReceipt(c);
  });
  const reviewHandler = createBookingUnitReviewHandler(repo, { source: () => state.source, rpc, auth }),
    unitHandler = createBookingUnitHandler(repo, { source: () => state.source, rpc, auth });
  api.defaults.adapter = createFamilyAxiosAdapter(async (request) => {
    const result = await reviewHandler(request);
    return result === NOT_HANDLED ? unitHandler(request) : result;
  });
  const refresh = vi.fn(async () => {
    if (state.failRead) throw new Error('Planner refresh interrupted');
  });
  const port = createBookingReviewWorkspacePort(repo, refresh, {
    qualified: true,
    conversion: true,
    source: () => state.source,
    disposed: () => state.disposed,
    auth,
  });
  return {
    port,
    repo,
    view,
    native,
    auth,
    rpc,
    state,
    refresh,
    decisions,
    unit,
    actor: () => actor,
    setActor: (value: FamilySession) => {
      actor = value;
    },
    original: () => {
      const q = [...all.values()].find((q) => q.protocol === 'family.booking-unit.v6');
      if (!q) throw new Error('Missing conversion');
      return q;
    },
    writes: () => rpc.mock.calls.filter(([name]) => name.startsWith('review_family_booking_unit_v')),
  };
}
export type ConversionReviewFixture = Awaited<ReturnType<typeof bookingConversionReviewFixture>>;
