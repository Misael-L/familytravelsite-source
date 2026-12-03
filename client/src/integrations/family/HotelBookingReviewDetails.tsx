import type { z } from 'zod';
import type { BookingReviewProposal, BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import type { hotelStayTarget } from './hotelBookingCompanionContract';
import type { hotelLocationCompanion } from './hotelLocationUnitContract';

type Target = z.infer<typeof hotelStayTarget>;
const text = (value: unknown) => (value === null || value === undefined || value === '' ? 'Not set' : String(value));
function StayDetails({ target, place }: { target: Omit<Target, 'id'>; place: (id: string) => string }) {
  const dates = target.dates;
  return (
    <dl className="space-y-1 text-sm">
      <div>
        <dt className="font-medium">Lodging</dt>
        <dd>{place(target.location_id)}</dd>
      </div>
      <div>
        <dt className="font-medium">Stay dates</dt>
        <dd>
          {dates.kind === 'civil'
            ? `${dates.arrival_date} → ${dates.departure_date}`
            : `Day ${dates.arrival.day_index} (${dates.arrival.civil_day ?? 'date unchosen'}) → Day ${dates.departure.day_index} (${dates.departure.civil_day ?? 'date unchosen'})`}
        </dd>
      </div>
      <div>
        <dt className="font-medium">Check-in and window end</dt>
        <dd>
          {text(target.check_in_time)} → {text(target.check_in_window_end)}
          {target.check_in_window_end_day_offset === 1 ? ' (next day)' : ''}
        </dd>
      </div>
      <div>
        <dt className="font-medium">Check-out</dt>
        <dd>{text(target.check_out_time)}</dd>
      </div>
      <div>
        <dt className="font-medium">Stay time zone</dt>
        <dd>{text(target.time_zone)}</dd>
      </div>
      <div>
        <dt className="font-medium">Stay notes</dt>
        <dd className="whitespace-pre-wrap">{text(target.notes)}</dd>
      </div>
    </dl>
  );
}
const hotelChangeText = {
  retain: 'Keep the existing stay and arrival, including any retained link.',
  unlink: 'Unlink this booking from its stay; keep the stay details and arrival.',
  link: 'Link this booking to the selected existing stay.',
  create: 'Create and link this stay in the same booking operation.',
  update: 'Update the original linked stay in the same booking operation.',
};
/** Describe every submitted companion before an irreversible review decision. */
export function HotelBookingReviewDetails({
  view,
  proposal,
}: {
  view: BookingReviewWorkspaceView;
  proposal: BookingReviewProposal;
}) {
  const intent = 'conversion' in proposal.intent ? proposal.intent.conversion : proposal.intent;
  if (!('hotel' in intent) || !('stays' in view)) return null;
  const { hotel } = intent;
  const location = 'location' in intent ? intent.location : undefined;
  const place = (id: string) =>
    location?.kind === 'create_manual' && location.location_id === id
      ? location.label
      : (view.references.locations.find((l) => l.id === id)?.name ?? 'Saved lodging no longer available');
  const linked = view.stays.find((s) => s.booking?.record.id === proposal.intent.reservation_id);
  const chosen =
    hotel.kind === 'link' || hotel.kind === 'update'
      ? view.stays.find((s) => s.calendar.stay_id === hotel.stay_id)
      : undefined;
  const target =
    hotel.kind === 'create'
      ? hotel.target
      : chosen
        ? {
            location_id: chosen.location.id,
            dates: chosen.calendar.dates,
            ...chosen.fields,
            ...(hotel.kind === 'update' ? hotel.changes : {}),
          }
        : undefined;
  return (
    <section className="space-y-3" aria-label="Hotel companions for review">
      {!('conversion' in proposal.intent) && <HotelVenueReview view={view} proposal={proposal} place={place} />}
      <h4 className="font-semibold">Stay and arrival change</h4>
      <p>{hotelChangeText[hotel.kind]}</p>
      {!linked && (
        <p>
          No active stay details are available for this booking. Any retained association is kept unless the proposal
          explicitly detaches it.
        </p>
      )}
      {linked && (
        <div aria-label="Current linked stay">
          <h5 className="font-medium">Current linked stay</h5>
          <StayDetails
            target={{ location_id: linked.location.id, dates: linked.calendar.dates, ...linked.fields }}
            place={place}
          />
        </div>
      )}
      {target && (
        <div aria-label="Proposed linked stay">
          <h5 className="font-medium">Proposed linked stay</h5>
          <StayDetails target={target} place={place} />
        </div>
      )}
      {hotel.kind === 'update' && !chosen && (
        <p>The original stay is no longer active. Approval must still pass the original observation checks.</p>
      )}
      {(hotel.kind === 'create' || hotel.kind === 'update') && (
        <p>
          Arrival stop:{' '}
          {hotel.arrival.policy === 'preserve'
            ? 'keep the existing behavior'
            : hotel.arrival.policy === 'ensure'
              ? 'ensure an arrival stop on the selected Trip day, reusing an existing matching stop'
              : 'release the owned arrival as an independent stop'}
          .
        </p>
      )}
      <SharedPlaceReview location={location} place={place} />
    </section>
  );
}

function SharedPlaceReview({
  location,
  place,
}: {
  location: z.infer<typeof hotelLocationCompanion> | undefined;
  place: (id: string) => string;
}) {
  return (
    <>
      {' '}
      {location && (
        <div className="space-y-2" aria-label="Shared lodging change">
          <h4 className="font-semibold">Shared saved place</h4>
          {location.kind === 'retain' ? (
            <p>Keep saved places unchanged.</p>
          ) : location.kind === 'create_manual' ? (
            <>
              <p>
                Create {location.label} with saved-place address: {location.address ?? 'Not set'}.
              </p>
              <p>
                Coordinates:{' '}
                {location.coordinates
                  ? `${location.coordinates.latitude}, ${location.coordinates.longitude}`
                  : 'Unknown; no pin will be guessed'}
                .
              </p>
            </>
          ) : (
            <>
              <p>Change the shared lodging {place(location.location_id)}.</p>
              <dl>
                {Object.entries(location.changes).map(([key, value]) => (
                  <div key={key}>
                    <dt className="font-medium">
                      {key === 'label'
                        ? 'Name override'
                        : key === 'address'
                          ? 'Address override'
                          : 'Coordinate override'}
                    </dt>
                    <dd>
                      {value === null
                        ? 'Clear override; use inherited value where available'
                        : typeof value === 'object'
                          ? `${value.latitude}, ${value.longitude}`
                          : value}
                    </dd>
                  </div>
                ))}
              </dl>
              <p>
                Acknowledged affected references: {location.affected.stays.length} active stays,{' '}
                {location.affected.visits.length} active visits, {location.affected.bookings.length} bookings,{' '}
                {location.affected.retained_stays} retained stays and {location.affected.retained_visits} retained
                visits.
              </p>
            </>
          )}
          <p className="text-xs text-content-muted">
            Reservation address and notes remain separate from shared-place details and stay guidance.
          </p>
        </div>
      )}
    </>
  );
}

function HotelVenueReview({
  view,
  proposal,
  place,
}: {
  view: BookingReviewWorkspaceView;
  proposal: BookingReviewProposal;
  place: (id: string) => string;
}) {
  const booking = proposal.intent.booking;
  const currentVenue =
    'hotel_venues' in view
      ? view.hotel_venues.find((e) => e.reservation_id === proposal.intent.reservation_id)
      : undefined;
  const venue = 'venue' in booking ? booking.venue : undefined;
  const shownVenue = (value: { location_id?: string | null; address_text?: string | null }) =>
    `${value.location_id ? place(value.location_id) : 'No saved lodging'} · ${value.address_text ?? 'No reservation address'}`;
  return (
    <>
      {' '}
      {'location' in proposal.intent && (
        <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <p aria-label="Current hotel venue">
            <strong className="block">Current booking venue</strong>
            {currentVenue
              ? shownVenue(currentVenue)
              : proposal.intent.action === 'create'
                ? 'No saved booking yet'
                : 'The original venue has no separately saved address.'}
          </p>
          <p aria-label="Proposed hotel venue">
            <strong className="block">Proposed booking venue</strong>
            {venue ? shownVenue(venue) : 'Keep original venue unchanged'}
          </p>
        </div>
      )}
    </>
  );
}
