import type { BookingReviewProposal, BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { shownBookingReference } from './ordinaryBookingPresentation';

/** Render every conversion-only choice from the immutable submitted intent. */
export function BookingConversionReviewDetails({
  view,
  proposal,
}: {
  view: BookingReviewWorkspaceView;
  proposal: BookingReviewProposal;
}) {
  if (!('conversion' in proposal.intent)) return null;
  const conversion = proposal.intent.conversion;
  const current = view.current.find((c) => c.reservation_id === proposal.intent.reservation_id)?.state;
  const venue = current && 'venue' in current ? current.venue : null;
  const sourceChanged = current && current.booking.record.type !== conversion.from_type;
  const showVenue = (value: unknown) => {
    if (
      value &&
      typeof value === 'object' &&
      'location_id' in value &&
      'address_text' in value &&
      conversion.location.kind === 'create_manual' &&
      value.location_id === conversion.location.location_id
    )
      return `${conversion.location.label} (new saved lodging); ${value.address_text ?? 'Address not set'}`;
    return shownBookingReference(view, 'venue', value);
  };
  return (
    <section aria-label="Booking type conversion" className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <p aria-label="Current booking type">
          <strong className="block">Current booking type</strong>
          {current?.booking.record.type ?? 'Booking no longer available'}
        </p>
        <p aria-label="Proposed booking type">
          <strong className="block">Proposed booking type</strong>
          {conversion.to_type}
        </p>
      </div>
      <p>
        Submitted conversion: {conversion.from_type} → {conversion.to_type}.
      </p>
      <p className="whitespace-pre-wrap">
        <strong className="block">Reason for conversion</strong>
        {conversion.reason}
      </p>
      {sourceChanged && (
        <p role="status">
          The current booking type changed after submission. This proposal cannot be approved from this view. It can
          still be rejected.
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 whitespace-pre-wrap text-sm sm:grid-cols-2">
        <p aria-label="Current conversion venue">
          <strong className="block">Current booking venue</strong>
          {current ? showVenue(venue) : 'Booking no longer available'}
        </p>
        <p aria-label="Proposed conversion venue">
          <strong className="block">Proposed booking venue</strong>
          {conversion.venue.kind === 'retain' ? 'Keep the original booking venue' : showVenue(conversion.venue.value)}
        </p>
        <p aria-label="Current conversion visit">
          <strong className="block">Current linked visit</strong>
          {current
            ? shownBookingReference(view, 'visit_id', current.booking.record.schedule_item_id)
            : 'Booking no longer available'}
        </p>
        <p aria-label="Proposed conversion visit">
          <strong className="block">Proposed linked visit</strong>
          {conversion.visit.kind === 'retain'
            ? 'Keep the original visit relationship'
            : shownBookingReference(view, 'visit_id', conversion.visit.visit_id)}
        </p>
      </div>
      <p className="text-xs text-content-muted">
        Reservation dates and clocks, booking address, saved-place details and independent stay guidance are reviewed
        separately below. The whole proposal is decided together.
      </p>
    </section>
  );
}
