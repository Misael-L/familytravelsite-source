import type { BookingConversionContext } from './bookingConversionContextContract';
import {
  conversionHotelInput,
  conversionNeedsExplicitVenue,
  conversionPublicationAllowed,
  type BookingConversionDraft,
} from './bookingConversionDraft';
import { BookingTimingFields } from './BookingTimingFields';
import { HotelBookingFields } from './HotelBookingFields';
import { TransportFormField as Field } from './TransportFormField';
import { transportInput } from './transportFormStyles';
export function BookingConversionFields({
  context: c,
  value: d,
  change,
  people,
}: {
  context: BookingConversionContext;
  value: BookingConversionDraft;
  change: (d: BookingConversionDraft) => void;
  people: readonly { person_id: string; label: string }[];
}) {
  const set = <K extends keyof BookingConversionDraft>(k: K, v: BookingConversionDraft[K]) => change({ ...d, [k]: v });
  const original = c.state.booking.record;
  return (
    <div className="space-y-4">
      {conversionNeedsExplicitVenue(c) && (
        <p className="text-sm">
          Confirm the booking venue for this type change. Choose the saved place or clear it explicitly; the saved
          details stay preserved.
        </p>
      )}
      <p className="text-sm">
        Convert the saved {original.type} booking “{original.title}”. The edits in your other booking form stay there
        until you return. This conversion starts from the saved details below.
      </p>
      <Field label="New booking type">
        <select
          className={transportInput}
          value={d.to_type}
          onChange={(e) => set('to_type', e.target.value as typeof d.to_type)}
        >
          {(original.type === 'hotel' ? ['restaurant', 'event', 'tour', 'parking', 'other'] : ['hotel']).map((type) => (
            <option key={type} value={type}>
              {type[0].toUpperCase() + type.slice(1)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Reason for conversion">
        <textarea
          className={transportInput}
          rows={2}
          value={d.reason}
          onChange={(e) => set('reason', e.target.value)}
          required
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Booking title">
          <input className={transportInput} value={d.title} onChange={(e) => set('title', e.target.value)} required />
        </Field>
        <Field label="Booking status">
          <select
            className={transportInput}
            value={d.status}
            onChange={(e) => set('status', e.target.value as typeof d.status)}
          >
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
          </select>
        </Field>
        <Field label="Confirmation code">
          <input
            className={transportInput}
            value={d.confirmation_code}
            onChange={(e) => set('confirmation_code', e.target.value)}
          />
        </Field>
        <Field label="Booking website">
          <input className={transportInput} value={d.url} onChange={(e) => set('url', e.target.value)} />
        </Field>
      </div>
      <Field label="Booking notes">
        <textarea className={transportInput} rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
      </Field>
      <BookingTimingFields context={c} value={d.timing} change={(timing) => set('timing', timing)} />
      {d.to_type === 'hotel' ? (
        <HotelBookingFields
          context={conversionHotelInput(c)}
          value={d.hotel}
          change={(hotel) => set('hotel', hotel)}
          conversion
        />
      ) : (
        <DepartureFields context={c} value={d} change={change} />
      )}
      <Field label="Visit relationship">
        <select
          className={transportInput}
          value={d.visit_action}
          onChange={(e) => set('visit_action', e.target.value as typeof d.visit_action)}
        >
          <option value="retain">Keep the current visit relationship</option>
          <option value="set">Choose or clear the visit</option>
        </select>
      </Field>
      {d.visit_action === 'set' && (
        <Field label="Booking visit">
          <select className={transportInput} value={d.visit_id} onChange={(e) => set('visit_id', e.target.value)}>
            <option value="">No linked visit</option>
            {c.references.visits
              .filter((v) => !v.deleted_at)
              .map((v) => (
                <option key={v.id} value={v.id} disabled={d.to_type === 'hotel'}>
                  {v.activity || 'Untitled visit'}
                </option>
              ))}
          </select>
        </Field>
      )}
      {d.to_type === 'hotel' && (
        <p className="text-xs">
          A hotel cannot keep an ordinary visit link. Clear it explicitly above; stay arrival guidance is independent.
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Travelers</legend>
        {people.map((p) => (
          <label className="flex items-center gap-2 text-sm" key={p.person_id}>
            <input
              type="checkbox"
              checked={d.travelers.includes(p.person_id)}
              onChange={(e) =>
                set(
                  'travelers',
                  e.target.checked
                    ? [...d.travelers, p.person_id].sort()
                    : d.travelers.filter((id) => id !== p.person_id)
                )
              }
            />
            {p.label}
          </label>
        ))}
      </fieldset>
      <Field label="Conversion publication">
        <select
          className={transportInput}
          value={d.publication}
          onChange={(e) => set('publication', e.target.value as typeof d.publication)}
        >
          <option value="direct" disabled={!conversionPublicationAllowed(c, d, 'direct')}>
            Save directly
          </option>
          <option value="propose" disabled={!conversionPublicationAllowed(c, d, 'propose')}>
            Submit for Family review
          </option>
        </select>
      </Field>
      {!conversionPublicationAllowed(c, d, d.publication) && (
        <p role="status">Choose a publication mode allowed for every selected change.</p>
      )}
    </div>
  );
}
function DepartureFields({
  context: c,
  value: d,
  change,
}: {
  context: BookingConversionContext;
  value: BookingConversionDraft;
  change: (d: BookingConversionDraft) => void;
}) {
  const set = <K extends keyof BookingConversionDraft['hotel']>(k: K, v: BookingConversionDraft['hotel'][K]) =>
    change({ ...d, hotel: { ...d.hotel, [k]: v } });
  return (
    <section className="space-y-3" aria-label="Hotel conversion relationships">
      <Field label="Stay relationship">
        <select
          className={transportInput}
          value={d.hotel.stay_action}
          onChange={(e) => set('stay_action', e.target.value as typeof d.hotel.stay_action)}
        >
          <option value="retain">Keep this booking without a linked stay</option>
          <option value="unlink" disabled={!c.linked_stay}>
            Detach the stay; keep its details and arrival
          </option>
        </select>
      </Field>
      {c.linked_stay && (
        <p className="text-sm">
          This hotel has a {c.linked_stay.active ? 'linked' : 'retained'} stay. Detach it explicitly to convert the
          booking. Its dates, guidance and arrival remain on the Trip.
        </p>
      )}
      <Field label="Booking venue choice">
        <select
          className={transportInput}
          value={d.hotel.venue_action}
          onChange={(e) => set('venue_action', e.target.value as typeof d.hotel.venue_action)}
        >
          <option value="retain">Keep the saved booking venue</option>
          <option value="set">Choose or clear the booking venue</option>
        </select>
      </Field>
      {d.hotel.venue_action === 'set' && (
        <>
          <Field label="Booking saved place">
            <select
              className={transportInput}
              value={d.hotel.venue_location_id}
              onChange={(e) => set('venue_location_id', e.target.value)}
            >
              <option value="">No saved place</option>
              {c.references.locations
                .filter((l) => !l.deleted_at && !l.source_archived)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Booking address">
            <textarea
              className={transportInput}
              rows={2}
              value={d.hotel.venue_address}
              onChange={(e) => set('venue_address', e.target.value)}
            />
          </Field>
        </>
      )}
    </section>
  );
}
