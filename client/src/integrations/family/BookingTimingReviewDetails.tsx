import type { BookingReviewProposal, BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { bookingTimingSummary } from './bookingTimingDraft';
import { bookingTimingChoice } from './timedBookingUnitContract';
export function BookingTimingReviewDetails({
  view,
  proposal,
}: {
  view: BookingReviewWorkspaceView;
  proposal: BookingReviewProposal;
}) {
  if (
    !('days' in view) ||
    ('protocol' in proposal && ['family.booking-unit.v4', 'family.booking-unit.v5'].includes(proposal.protocol))
  )
    return null;
  const state = view.current.find((c) => c.reservation_id === proposal.intent.reservation_id)?.state;
  const conversion = 'conversion' in proposal.intent ? proposal.intent.conversion : undefined;
  const raw = conversion
    ? conversion.timing.kind === 'replace'
      ? conversion.timing.choice
      : undefined
    : 'timing' in proposal.intent.booking
      ? proposal.intent.booking.timing
      : undefined;
  const choice = raw === undefined ? null : bookingTimingChoice.parse(raw);
  const original = state?.timing
    ? bookingTimingSummary(state.timing.intent, view.days)
    : state
      ? `Original start: ${state.booking.record.starts_at ?? 'Not set'}\nOriginal end: ${state.booking.record.ends_at ?? 'Not set'}`
      : 'No saved booking';
  return (
    <div className="space-y-2">
      <h4 className="font-semibold">Dates and clocks</h4>
      <div className="grid grid-cols-1 gap-2 whitespace-pre-wrap text-sm sm:grid-cols-2">
        <p aria-label="Current timing">
          <strong className="block font-medium">Current timing</strong>
          {original}
        </p>
        <p aria-label="Proposed timing">
          <strong className="block font-medium">Proposed timing</strong>
          {choice ? bookingTimingSummary(choice.intent, view.days) : 'Keep the current dates and clocks'}
        </p>
      </div>
      {choice?.legacy_replacement_reason && (
        <p>Reason for replacing legacy timing: {choice.legacy_replacement_reason}</p>
      )}
    </div>
  );
}
