import type { BookingReviewProposal, BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingUnitReviewIntent } from './bookingUnitReviewContract';
import { bookingUnitGeneration } from './bookingUnitVersions';
/** Build only the selected immutable proposal's review attempt; this grants no authority. */
export function prepareBookingReviewIntent(
  proposal: BookingReviewProposal,
  scope: BookingReviewWorkspaceView['scope'],
  source: string,
  operationId: string,
  decision: { accept: boolean; note: string | null }
) {
  const version = 'protocol' in proposal ? bookingUnitGeneration({ format: proposal.protocol }) : 1;
  return bookingUnitReviewIntent.parse({
    format: `family.booking-unit-review-intent.v${version}`,
    ...('protocol' in proposal && proposal.protocol !== 'family.booking-unit.v1'
      ? { protocol: proposal.protocol }
      : {}),
    source_url: source,
    command: {
      format: 'family.booking-unit-review.v1',
      scope,
      operation_id: operationId,
      proposal_id: proposal.id,
      command_sha256: proposal.command_sha256,
      accept: decision.accept,
      note: decision.note,
    },
    booking: {
      operation_id: proposal.operation_id,
      reservation_id: proposal.intent.reservation_id,
      action: proposal.intent.action,
    },
  });
}
