import { vi, type Mock } from 'vitest';
import api from '../../src/api/client';
import { offlineDb } from '../../src/db/offlineDb';
import {
  bookingLifecycleCommand,
  bookingLifecycleReviewCommand,
} from '../../src/integrations/family/bookingLifecycleContract';
import { completeLifecyclePlannerView } from '../../src/integrations/family/bookingLifecycleReadContract';
import type { LifecycleProposal } from '../../src/integrations/family/bookingLifecycleWorkspacePort';
import { createFamilyPlannerCohort } from '../../src/integrations/family/plannerCohort';
import { FamilyFrontendRepository, type FamilySession } from '../../src/integrations/family/repository';
import { createFamilyAxiosAdapter } from '../../src/integrations/family/transport';
import { useTripStore } from '../../src/store/tripStore';
import { canonicalPackingList } from './familyPacking';
import { canonicalTaskScope } from './familyTasks';
import captured from './fixtures/bookingLifecycleApi.json';

const examples: Record<string, unknown> = captured.examples;
type Command = ReturnType<typeof bookingLifecycleCommand.parse>;
type Review = ReturnType<typeof bookingLifecycleReviewCommand.parse>;
type Decision = { command: Command | Review; status: string; acknowledgement: unknown };
export async function createNativeLifecycleFixture(rpc: Mock) {
  const packet = completeLifecyclePlannerView.parse(structuredClone(examples.complete_trashed)),
    s = packet.scope;
  const f = {
    source: 'https://native-lifecycle.fixture.invalid',
    permission: 'direct',
    blocked: false,
    loseReply: false,
    failRead: false,
    supersede: false,
    session: s.session_id,
    actor: {
      userId: s.user_id,
      familyId: s.family_id,
      personId: s.person_id,
      user: {
        username: 'Synthetic native reader',
        email: 'reader@fixture.invalid',
        avatar_url: null,
        created_at: '2026-01-01',
      },
    } as FamilySession,
    packet,
    beforeReply: async (_name: string) => {},
    decisions: new Map<string, Decision>(),
    proposals: [] as LifecycleProposal[],
  };
  const repo = new FamilyFrontendRepository(
    async () => f.actor,
    undefined,
    () => ({ userId: f.actor.userId, familyId: f.actor.familyId, personId: f.actor.personId, source: f.source })
  );
  await repo.session();
  const ids = (await repo.views()).ids,
    native = ids.register('trip', s.trip_id);
  const activeId = ids.register('reservation', packet.lifecycle[1].reservation_id),
    trashId = ids.register('reservation', packet.lifecycle[0].reservation_id);
  vi.spyOn(repo, 'tripHeader').mockImplementation(
    async () =>
      ({
        id: s.trip_id,
        family_id: s.family_id,
        title: 'Native lifecycle Trip',
        start_date: null,
        end_date: null,
      }) as never
  );
  vi.spyOn(repo, 'categories').mockResolvedValue({ categories: [] });
  for (const allocation of packet.complete.booking_allocations) allocation.person_ids = [s.person_id];
  const budget = [activeId, trashId].map((id, i) => ({
    id: 901 + i,
    trip_id: native,
    reservation_id: id,
    name: i === 0 ? 'Active linked cost' : 'Retained linked cost',
    category: 'Other',
    total_price: 77.25,
    currency: 'EUR',
    note: 'Keep this original bill',
  }));
  const files = [activeId, trashId].map((id, i) => ({
    id: 911 + i,
    trip_id: native,
    reservation_id: id,
    place_id: null,
    note_id: null,
    uploaded_by: null,
    filename: `file-${i}.pdf`,
    original_name: `file-${i}.pdf`,
    file_size: 123,
    mime_type: 'application/pdf',
    description: null,
    created_at: '2026-12-01',
    starred: 0,
    deleted_at: null,
    message_id: null,
    reservation_title: null,
    uploaded_by_name: null,
    uploaded_by_avatar: null,
    url: 'https://media.fixture.invalid/document',
  }));
  const scope = () => ({ ...s, session_id: f.session });
  const linked = { trip_id: s.trip_id, family_id: s.family_id, user_id: s.user_id, person_id: s.person_id };
  const stateOf = (id: string) => {
    const state = packet.lifecycle.find((r) => r.reservation_id === id);
    if (!state) throw new Error('Unknown fixture booking');
    return state;
  };
  const acknowledgement = (c: Command, status: string, proposal: string | null = null) => ({
    format: 'family.booking-lifecycle-receipt.v1',
    operation_id: c.operation_id,
    trip_id: c.scope.trip_id,
    reservation_id: c.reservation_id,
    action: c.action,
    status,
    changed: status === 'committed',
    lifecycle_revision: status === 'committed' ? c.observation.lifecycle_revision + 1 : null,
    proposal_id: proposal,
    read_current_required: true,
  });
  const change = (c: Command) => {
    const row = stateOf(c.reservation_id);
    row.revision = c.observation.lifecycle_revision + 1;
    row.trashed_at = c.action === 'trash' ? '2026-12-03T20:00:00.000Z' : null;
    row.trashed_by_person_id = c.action === 'trash' ? s.person_id : null;
  };
  const outcome = (c: Command | Review, status?: string, ack?: unknown) => {
    const saved = f.decisions.get(c.operation_id),
      review = c.format === 'family.booking-lifecycle-review.v1';
    return {
      format: review ? 'family.booking-lifecycle-review-outcome.v1' : 'family.booking-lifecycle-outcome.v1',
      current_scope: scope(),
      operation_id: c.operation_id,
      ...(review ? { proposal_id: c.proposal_id } : { reservation_id: c.reservation_id }),
      status: status ?? saved?.status ?? 'unknown',
      acknowledgement: ack ?? saved?.acknowledgement ?? null,
    };
  };
  const save = async (c: Command) => {
    const row = await offlineDb.mutationQueue.get(c.operation_id);
    if (!row) throw new Error('Dispatch did not retain its original first');
    if (f.permission === 'none' || (f.permission === 'propose' && c.publication === 'direct'))
      throw { code: '42501', message: 'Current permission required' };
    const old = f.decisions.get(c.operation_id);
    if (old) return old.acknowledgement;
    if (f.blocked && c.action === 'trash') throw { code: '40001', message: 'Linked booking blocked' };
    const status = c.publication === 'propose' ? 'proposed' : 'committed',
      proposal = status === 'proposed' ? crypto.randomUUID() : null;
    if (proposal)
      f.proposals.push({
        id: proposal,
        operation_id: c.operation_id,
        reservation_id: c.reservation_id,
        action: c.action,
        author_person_id: s.person_id,
        command_sha256: 'd'.repeat(64),
        can_review: f.permission === 'direct',
      });
    else change(c);
    const ack = acknowledgement(c, status, proposal);
    f.decisions.set(c.operation_id, { command: structuredClone(c), status, acknowledgement: ack });
    if (f.loseReply) {
      f.loseReply = false;
      throw new Error('Synthetic committed reply lost');
    }
    return ack;
  };
  const review = async (c: Review) => {
    if (f.permission !== 'direct') throw { code: '42501', message: 'Direct review permission required' };
    if (!(await offlineDb.mutationQueue.get(c.operation_id))) throw new Error('Review original not retained');
    const q = f.proposals.find((p) => p.id === c.proposal_id);
    if (!q) throw new Error('Proposal already resolved');
    const command = bookingLifecycleCommand.parse({
      format: 'family.booking-lifecycle.v1',
      operation_id: q.operation_id,
      reservation_id: q.reservation_id,
      scope: scope(),
      action: q.action,
      publication: 'propose',
      observation: {
        format: 'family.booking-lifecycle-observation.v1',
        trip_revision: packet.revision,
        record_sha256: 'a'.repeat(64),
        references_sha256: 'b'.repeat(64),
        lifecycle_sha256: 'c'.repeat(64),
        lifecycle_revision: stateOf(q.reservation_id).revision,
      },
    });
    if (c.accept) change(command);
    const result = acknowledgement(command, c.accept ? 'committed' : 'rejected', q.id);
    const ack = {
      format: 'family.booking-lifecycle-review-receipt.v1',
      operation_id: c.operation_id,
      proposal_id: q.id,
      decision: c.accept ? 'approved' : 'rejected',
      result,
      read_current_required: true,
    };
    f.decisions.set(c.operation_id, { command: structuredClone(c), status: 'committed', acknowledgement: ack });
    f.decisions.set(q.operation_id, { command, status: c.accept ? 'committed' : 'rejected', acknowledgement: result });
    f.proposals = f.proposals.filter((p) => p.id !== q.id);
    if (f.loseReply) {
      f.loseReply = false;
      throw new Error('Synthetic review reply lost');
    }
    return ack;
  };
  const getOutcome = (c: Command | Review, cancel: boolean) => {
    if (c.format === 'family.booking-lifecycle-review.v1' && f.supersede) {
      f.proposals = f.proposals.filter((q) => q.id !== c.proposal_id);
      return outcome(c, 'superseded', null);
    }
    const previous = f.decisions.get(c.operation_id);
    if (cancel && (!previous || previous.status === 'proposed')) {
      const proposal =
        previous?.status === 'proposed' && c.format === 'family.booking-lifecycle.v1'
          ? (previous.acknowledgement as { proposal_id: string }).proposal_id
          : null;
      f.decisions.set(c.operation_id, {
        command: structuredClone(c),
        status: 'cancelled',
        acknowledgement: c.format === 'family.booking-lifecycle.v1' ? acknowledgement(c, 'cancelled', proposal) : null,
      });
      f.proposals = f.proposals.filter((p) => p.operation_id !== c.operation_id);
    }
    return outcome(c);
  };
  rpc.mockReset().mockImplementation(async (name: string, args: Record<string, unknown>) => {
    let data: unknown;
    if (name === 'get_family_complete_planner_view_v7') {
      if (f.failRead) throw new Error('Synthetic full refresh unavailable');
      packet.scope.session_id = f.session;
      packet.complete.scope.session_id = f.session;
      data = structuredClone(packet);
    } else if (name === 'get_family_trip_tasks_v1')
      data = { version: 1, scope: canonicalTaskScope(linked), collection_revision: 1, trash_count: 0, tasks: [] };
    else if (name === 'get_family_trip_packing_v1') data = canonicalPackingList(linked, true);
    else if (name === 'get_family_booking_lifecycle_proposals_v1')
      data = {
        format: 'family.booking-lifecycle-proposals.v1',
        scope: scope(),
        proposals: structuredClone(f.proposals),
        native_controls: false,
      };
    else if (name === 'get_family_booking_lifecycle_context_v1') {
      const row = stateOf(String(args.p_reservation_id)),
        context = structuredClone(examples.context_active) as Record<string, unknown>;
      data = {
        ...context,
        scope: scope(),
        state: structuredClone(row),
        authority: { direct: f.permission === 'direct', propose: f.permission === 'propose' },
        observation: { ...(context.observation as object), lifecycle_revision: row.revision },
        blockers: f.blocked ? [{ kind: 'current_day', id: '20000000-0000-4000-8000-000000000011' }] : [],
        dependency_blocks: { trash: f.blocked, restore: false },
        preserved_counts: { expenses: 1, files: 1, travelers: 1 },
      };
    } else if (name === 'save_family_booking_lifecycle_v1')
      data = await save(bookingLifecycleCommand.parse(args.p_command));
    else if (name === 'review_family_booking_lifecycle_v1')
      data = await review(bookingLifecycleReviewCommand.parse(args.p_command));
    else if (name === 'get_family_booking_lifecycle_outcome_v1')
      data = getOutcome(bookingLifecycleCommand.parse(args.p_command), args.p_cancel === true);
    else if (name === 'get_family_booking_lifecycle_review_outcome_v1')
      data = getOutcome(bookingLifecycleReviewCommand.parse(args.p_command), args.p_cancel === true);
    else throw new Error('Unexpected fixture RPC ' + name);
    await f.beforeReply(name);
    return { data, error: null };
  });
  const cohort = createFamilyPlannerCohort(repo, {
    completePlanner: true,
    bookingAllocations: true,
    bookingUnits: true,
    bookingReview: true,
    ordinaryBookings: true,
    timedBookingRead: true,
    timedBookings: true,
    hotelBookingRead: true,
    hotelBookings: true,
    bookingConversions: true,
    bookingLifecycle: true,
    bookingLifecycleControls: true,
    nativeBookingControls: false,
    source: () => f.source,
    reportError: vi.fn(),
    application: async (request) => {
      if (request.pathname.endsWith('/budget')) return { items: structuredClone(budget) };
      if (request.pathname.endsWith('/files')) return { files: structuredClone(files) };
      if (request.pathname.endsWith('/members')) return { members: [] };
      if (request.pathname === '/tags') return { tags: [] };
      throw new Error('Unexpected native application read');
    },
  });
  const release = cohort.install();
  api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
  await cohort.loadTrip(native);
  return {
    f,
    repo,
    cohort,
    release,
    native,
    activeId,
    trashId,
    budget,
    files: structuredClone(useTripStore.getState().files),
    seedProposal: (action: 'trash' | 'restore' = 'trash') => {
      const q: LifecycleProposal = {
        id: crypto.randomUUID(),
        operation_id: crypto.randomUUID(),
        reservation_id: packet.lifecycle[action === 'trash' ? 1 : 0].reservation_id,
        action,
        author_person_id: '20000000-0000-4000-8000-000000000012',
        command_sha256: 'd'.repeat(64),
        can_review: true,
      };
      f.proposals.push(q);
      return q;
    },
    originalRows: () => offlineDb.mutationQueue.toArray(),
    active: () => useTripStore.getState().reservations,
  };
}
export type NativeLifecycleFixture = Awaited<ReturnType<typeof createNativeLifecycleFixture>>;
