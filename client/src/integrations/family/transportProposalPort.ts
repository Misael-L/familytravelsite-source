import type { QueuedMutation } from '../../db/offlineDb';
import { bookingUnitFailure } from './bookingUnitContract';
import { bookingUnitOriginalIdentity } from './bookingUnitProtocol';
import { bookingUnitArchiveSnapshot, parseBookingUnitRow, retainBookingUnit } from './bookingUnitQueue';
import { createBookingUnitRecovery } from './bookingUnitRecovery';
import { openObservedTransportProposal } from './observedTransportProposal';
import { openObservedTransportProposalReview } from './observedTransportProposalReview';
import { createPlannerCommandRecovery } from './plannerCommandRecovery';
import type { FamilyFrontendRepository } from './repository';
import { createTransportNativeCatalog } from './transportNativeCatalog';
import type { TransportNativeRequest } from './transportNativePort';
import { transportProposalIntent } from './transportProposalContract';
import { captureTransportProposalSession, type TransportProposalLifetime } from './transportProposalSession';

/** Candidate only. The default application bootstrap never opts into this port. */
export function createTransportProposalPort(
  repo: FamilyFrontendRepository,
  hydrate: (trip: string) => Promise<void>,
  lifetime: TransportProposalLifetime
) {
  let epoch = 0;
  const sessions = new Set<() => void>();
  const own = async <T extends { close: () => void; current: () => boolean; scope: { trip_id: string } }>(
    open: (l: TransportProposalLifetime) => Promise<T>
  ) => {
    const generation = epoch;
    const l = { ...lifetime, workspace: true, disposed: () => generation !== epoch || lifetime.disposed() };
    const s = await open(l);
    if (!s.current()) {
      s.close();
      bookingUnitFailure('The transport opening ended.');
    }
    const close = () => {
      s.close();
      sessions.delete(close);
    };
    sessions.add(close);
    const trip = s.scope.trip_id;
    const current = () => generation === epoch && s.current() && !lifetime.disposed();
    const refresh = async () => {
      if (!current()) bookingUnitFailure('The transport session ended.');
      repo.invalidate(trip);
      await hydrate(trip);
    };
    return {
      ...s,
      close,
      current,
      refresh,
      recovery: createPlannerCommandRecovery(repo, trip, { source: lifetime.source, current }),
    };
  };
  return {
    reset: () => {
      epoch++;
      for (const close of sessions) close();
      sessions.clear();
    },
    open: (request: TransportNativeRequest) => {
      if (request.importing || request.automated)
        bookingUnitFailure('Imports and automated transit require their complete integration.');
      return own(async (l) => {
        const s = await openObservedTransportProposal(repo, request, hydrate, l);
        if (!s.workspace) {
          s.close();
          bookingUnitFailure('Complete transport labels are required.');
        }
        const fence = async () => {
          if (!s.current()) bookingUnitFailure('The transport session ended.');
        };
        return {
          ...s,
          days: s.workspace.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null })),
          catalog: createTransportNativeCatalog(s.context.scope.trip_id, fence),
        };
      });
    },
    openReview: (trip: string | number) =>
      own(async (l) => {
        const s = await openObservedTransportProposalReview(repo, trip, hydrate, l);
        if (!s.workspace) {
          s.close();
          bookingUnitFailure('Complete transport review labels are required.');
        }
        const lease = await captureTransportProposalSession(repo, trip, l);
        const withdrawalSnapshot = structuredClone(s.workspace);
        const withdraw = async (id: string) => {
          const row = withdrawalSnapshot.own_originals.find((o) => o.proposal_id === id);
          if (!row || !s.current()) bookingUnitFailure('The exact author original is unavailable.');
          const p = transportProposalIntent.parse({
            format: 'family.booking-unit-intent.v7',
            source_url: lease.origin,
            command: row.command,
          });
          const before = await bookingUnitArchiveSnapshot(lease.owner);
          let retained: QueuedMutation | undefined =
            before.rows.find((r) => r.id === p.command.operation_id) ??
            before.entries.find((e) => e.id === p.command.operation_id)?.row;
          if (retained && bookingUnitOriginalIdentity(parseBookingUnitRow(retained)) !== bookingUnitOriginalIdentity(p))
            bookingUnitFailure('The retained author original changed.');
          retained ??= await retainBookingUnit(lease.owner, p, lease.ids.register('trip', lease.trip));
          const engine = await createBookingUnitRecovery(repo, retained, {
            owner: lease.owner,
            source: l.source,
            disposed: l.disposed,
            auth: l.auth,
          });
          const outcome = await engine.cancel();
          if (!s.current()) bookingUnitFailure('The transport session ended.');
          repo.invalidate(lease.trip);
          await hydrate(lease.trip);
          return outcome;
        };
        return {
          ...s,
          withdraw,
          close: () => {
            s.close();
            lease.abort.abort();
          },
        };
      }),
  };
}
export type TransportProposalPort = ReturnType<typeof createTransportProposalPort>;
export type TransportProposalSession = Awaited<ReturnType<TransportProposalPort['open']>>;
export type TransportReviewSession = Awaited<ReturnType<TransportProposalPort['openReview']>>;
