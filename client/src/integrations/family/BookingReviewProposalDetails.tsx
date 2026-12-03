import { BookingConversionReviewDetails } from './BookingConversionReviewDetails';
import { BookingTimingReviewDetails } from './BookingTimingReviewDetails';
import { HotelBookingReviewDetails } from './HotelBookingReviewDetails';
import { bookingReviewPerson } from './bookingReviewPresentation';
import type { BookingReviewProposal, BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import { shownBookingReference } from './ordinaryBookingPresentation';

const label: Record<string, string> = {
  type: 'Booking type',
  title: 'Title',
  status: 'Status',
  notes: 'Notes',
  confirmation_code: 'Confirmation code',
  url: 'Booking link',
  dates: 'Dates',
  venue: 'Saved place and address',
  visit_id: 'Linked stop',
};
function shown(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Not set';
  if (typeof value === 'object' && value && 'start_date' in value && 'end_date' in value) {
    const d = value as { start_date: string | null; end_date: string | null };
    return `${d.start_date ?? 'Start not set'} → ${d.end_date ?? 'End not set'}`;
  }
  return String(value);
}
/** Submitted fields are immutable and the full Person selection is explicit. */
export function BookingReviewProposalDetails({
  view,
  proposal,
}: {
  view: BookingReviewWorkspaceView;
  proposal: BookingReviewProposal;
}) {
  const current = view.current.find((c) => c.reservation_id === proposal.intent.reservation_id)?.state;
  return (
    <section className="space-y-4" aria-label="Complete booking proposal">
      <p>
        {'conversion' in proposal.intent
          ? 'Convert the saved booking.'
          : proposal.intent.action === 'create'
            ? 'Create a new booking.'
            : 'Update this booking.'}{' '}
        Submitted by {bookingReviewPerson(view, proposal.author_person_id)}.
      </p>
      {!current && proposal.intent.action === 'update' && (
        <p>
          The current booking is no longer available. This proposal can still be rejected or withdrawn by its author.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <h4 className="font-semibold">Current booking</h4>
          <p>{current?.booking.record.title ?? 'No saved booking'}</p>
        </div>
        <div>
          <h4 className="font-semibold">Submitted change</h4>
          <p>{proposal.intent.booking.title ?? 'Keep the current title'}</p>
        </div>
      </div>
      <BookingConversionReviewDetails view={view} proposal={proposal} />
      <BookingTimingReviewDetails view={view} proposal={proposal} />
      <dl className="space-y-3">
        {Object.entries(proposal.intent.booking)
          .filter(([key]) => key !== 'timing' && !(key === 'venue' && 'hotel' in proposal.intent))
          .map(([key, value]) => (
            <div key={key}>
              <dt className="text-sm font-semibold">{label[key] ?? key}</dt>
              <dd className="m-0 grid grid-cols-1 gap-2 whitespace-pre-wrap break-words sm:grid-cols-2">
                <span aria-label={`Current ${label[key] ?? key}`}>
                  {shownBookingReference(
                    view,
                    key,
                    key === 'venue'
                      ? current && 'venue' in current
                        ? current.venue
                        : undefined
                      : key === 'visit_id'
                        ? current?.booking.record.schedule_item_id
                        : undefined
                  ) ?? shown(key === 'dates' ? current?.booking.dates : current?.booking.record[key])}
                </span>
                <span aria-label={`Proposed ${label[key] ?? key}`}>
                  {shownBookingReference(view, key, value) ?? shown(value)}
                </span>
              </dd>
            </div>
          ))}
      </dl>
      <HotelBookingReviewDetails view={view} proposal={proposal} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <h4 className="font-semibold">Current travelers</h4>
          <People ids={current?.travelers ?? []} view={view} />
        </div>
        <div>
          <h4 className="font-semibold">Proposed travelers</h4>
          <People ids={proposal.intent.travelers} view={view} />
        </div>
      </div>
    </section>
  );
}
function People({ ids, view }: { ids: readonly string[]; view: BookingReviewWorkspaceView }) {
  return ids.length ? (
    <ul className="list-inside list-disc">
      {ids.map((id) => (
        <li key={id}>{bookingReviewPerson(view, id)}</li>
      ))}
    </ul>
  ) : (
    <p>Unassigned</p>
  );
}
