import type { QueuedMutation } from '../../db/offlineDb';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { retainBookingUnitReview } from './bookingUnitReviewQueue';
import { createBookingUnitReviewRecovery } from './bookingUnitReviewRecovery';
import { familyBookingUnitReviewRepo } from './bookingUnitReviewTransport';
import { type FamilyFrontendRepository } from './repository';
import { transportProposalReviewIntent, type TransportProposalReviewIntent } from './transportProposalContract';
import { captureTransportProposalSession, type TransportProposalLifetime } from './transportProposalSession';

/** Complete v7 review engine, without changing the legacy review workspace. */
export async function openObservedTransportProposalReview(
  repo: FamilyFrontendRepository,
  tripKey: string | number,
  hydrate: (trip: string) => Promise<void>,
  lifetime: TransportProposalLifetime
) {
  const {
    trip,
    ids,
    origin: source,
    abort,
    check,
    bind,
    owner,
  } = await captureTransportProposalSession(repo, tripKey, lifetime);
  const workspace = lifetime.workspace ? await familyBookingUnitReviewRepo.transportWorkspace(trip) : undefined;
  const view = workspace?.view ?? (await familyBookingUnitReviewRepo.transportView(trip));
  check();
  if (lifetime.requireNativeControls !== false && !view.native_controls)
    bookingUnitFailure('The current server has not admitted this transport review.');
  const fence = bind(view.scope);
  await fence(true);
  let original: TransportProposalReviewIntent | undefined,
    row: QueuedMutation | undefined,
    flight:
      Promise<Awaited<ReturnType<Awaited<ReturnType<typeof createBookingUnitReviewRecovery>>['retry']>>> | undefined;
  const prepare = (proposalId: string, accept: boolean, note: string | null) => {
    const selected = view.proposals.find((p) => p.id === proposalId);
    if (!selected?.can_review) bookingUnitFailure('Choose a currently reviewable complete transport proposal.');
    const next = transportProposalReviewIntent.parse({
      format: 'family.booking-unit-review-intent.v7',
      protocol: 'family.booking-unit.v7',
      source_url: source,
      command: {
        format: 'family.booking-unit-review.v1',
        scope: view.scope,
        operation_id: original?.command.operation_id ?? crypto.randomUUID(),
        proposal_id: selected.id,
        command_sha256: selected.command_sha256,
        accept,
        note,
      },
      booking: {
        operation_id: selected.operation_id,
        reservation_id: selected.intent.reservation_id,
        action: selected.intent.action,
      },
    });
    if (original && bookingUnitOriginalIdentity(original) !== bookingUnitOriginalIdentity(next))
      bookingUnitFailure('Resolve the exact original review attempt before changing the decision.');
    return next;
  };
  return {
    scope: structuredClone(view.scope),
    view: structuredClone(view),
    workspace: workspace && structuredClone(workspace),
    current: () => {
      try {
        owner.assertCurrent();
        return true;
      } catch {
        return false;
      }
    },
    close: () => abort.abort(),
    validate: (id: string, accept: boolean, note: string | null) => {
      prepare(id, accept, note);
    },
    decide: async (proposalId: string, accept: boolean, note: string | null) => {
      await fence(true);
      const next = prepare(proposalId, accept, note);
      original ??= next;
      if (flight !== undefined) return flight;
      const p = original;
      const execute = async () => {
        await fence(true);
        row ??= await retainBookingUnitReview(owner, p, ids.register('trip', trip));
        const recovery = await createBookingUnitReviewRecovery(repo, row, {
          owner,
          source: lifetime.source,
          disposed: lifetime.disposed,
          signal: abort.signal,
          auth: lifetime.auth,
        });
        const result = await recovery.retry();
        await fence(true);
        if (result.status !== 'committed')
          bookingUnitFailure('This original review was cancelled or superseded. Read the current proposal again.');
        try {
          await hydrate(trip);
        } catch {
          await fence(true);
          bookingUnitFailure('The transport review is confirmed. Retry its original decision to refresh the Trip.');
        }
        await fence(true);
        return result;
      };
      const pending = execute();
      flight = pending;
      try {
        return await pending;
      } finally {
        if (flight === pending) flight = undefined;
      }
    },
  };
}
