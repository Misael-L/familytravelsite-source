import type { ReactNode } from 'react';
import {
  currentHotelStay,
  hotelPublicationAllowed,
  type HotelBookingDraft,
  type HotelBookingInputContext,
} from './hotelBookingDraft';
import { TransportFormField as Field } from './TransportFormField';
import { transportInput } from './transportFormStyles';
/** Both native shells use these exact reservation, stay and shared-place fields. */
export function HotelBookingFields({
  context: c,
  value: d,
  change,
  conversion = false,
}: {
  conversion?: boolean;
  context: HotelBookingInputContext;
  value: HotelBookingDraft;
  change: (draft: HotelBookingDraft) => void;
}) {
  const set = <K extends keyof HotelBookingDraft>(key: K, value: HotelBookingDraft[K]) =>
    change({ ...d, [key]: value });
  const locations = c.references.locations.filter(
    (l) =>
      ['manual', 'hotel'].includes(l.source.kind) &&
      ((!l.deleted_at && !l.source_archived) || l.id === c.hotel_venue?.location_id)
  );
  const options = (includeEmpty = true, forStay = false) => (
    <>
      {includeEmpty && <option value="">No saved lodging</option>}
      {locations.map((l) => (
        <option key={l.id} value={l.id} disabled={forStay && (!!l.deleted_at || l.source_archived)}>
          {l.name}
          {l.deleted_at ? ' (in Trash)' : l.source_archived ? ' (archived source)' : ''}
        </option>
      ))}
      {d.location_action === 'create_manual' && (
        <option value={d.new_location_id}>{d.location_label || 'New saved lodging'}</option>
      )}
    </>
  );
  return (
    <section className="space-y-4" aria-label="Hotel booking details">
      {!conversion && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Reservation dates</h3>
          <p className="text-xs text-content-muted">
            These dates belong to the reservation. Stay dates are chosen separately below. Both can remain unchosen.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['start_date', 'end_date'] as const).map((k) => (
              <Field key={k} label={k === 'start_date' ? 'Reservation start date' : 'Reservation end date'}>
                <input
                  type="date"
                  className={transportInput}
                  value={d.dates[k] ?? ''}
                  onChange={(e) => change({ ...d, dates: { ...d.dates, [k]: e.target.value || null } })}
                />
              </Field>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Booking address</h3>
        <p className="text-xs text-content-muted">
          This reservation can have its own address without a stay. It does not replace a shared place address.
        </p>
        <Field label="Booking venue choice">
          <select
            className={transportInput}
            value={d.venue_action}
            onChange={(e) => set('venue_action', e.target.value as typeof d.venue_action)}
          >
            <option value="retain" disabled={c.action === 'create'}>
              Keep the original booking venue
            </option>
            <option value="set">Set or clear the booking venue</option>
          </select>
        </Field>
        {d.venue_action === 'retain' && c.hotel_venue === null && (
          <p className="text-xs">
            {conversion
              ? 'Choose or clear the legacy booking venue explicitly. Original metadata stays preserved.'
              : 'Legacy venue details are kept unchanged.'}
          </p>
        )}
        <fieldset className="m-0 min-w-0 space-y-2 border-0 p-0" disabled={d.venue_action !== 'set'}>
          <Field label="Booking saved lodging">
            <select
              className={transportInput}
              value={d.venue_location_id}
              onChange={(e) =>
                change({ ...d, venue_location_id: e.target.value, location_changes: {}, affected_ack: false })
              }
            >
              {options()}
            </select>
          </Field>
          <Field label="Reservation address">
            <textarea
              className={transportInput}
              value={d.venue_address}
              onChange={(e) => set('venue_address', e.target.value)}
              rows={2}
            />
          </Field>
        </fieldset>
      </div>
      <SavedPlaceFields c={c} d={d} change={change} set={set} />
      <StayFields c={c} d={d} change={change} set={set} options={options} conversion={conversion} />
      {!conversion && (
        <Field label="Hotel publication">
          <select
            className={transportInput}
            value={d.publication}
            onChange={(e) => set('publication', e.target.value as typeof d.publication)}
          >
            <option value="direct" disabled={!hotelPublicationAllowed(c, d, 'direct')}>
              Save directly
            </option>
            <option value="propose" disabled={!hotelPublicationAllowed(c, d, 'propose')}>
              Submit for Family review
            </option>
          </select>
        </Field>
      )}
      {!conversion && !hotelPublicationAllowed(c, d, d.publication) && (
        <p role="status" className="text-sm">
          Choose a publication mode allowed for all selected changes.
        </p>
      )}
    </section>
  );
}

type Bindings = {
  c: HotelBookingInputContext;
  d: HotelBookingDraft;
  change: (draft: HotelBookingDraft) => void;
  set: <K extends keyof HotelBookingDraft>(key: K, value: HotelBookingDraft[K]) => void;
};
function SavedPlaceFields({ c, d, change, set }: Bindings) {
  const selected = c.references.locations.find((l) => l.id === d.venue_location_id),
    stay = currentHotelStay(c),
    impact = c.location_impacts.find((i) => i.location_id === d.venue_location_id)?.affected;
  const chooseLocation = (action: HotelBookingDraft['location_action']) =>
    change({
      ...d,
      location_action: action,
      location_changes: {},
      affected_ack: false,
      ...(action === 'create_manual'
        ? {
            venue_action: 'set',
            venue_location_id: d.new_location_id,
            ...(['create', 'update'].includes(d.stay_action) ? { stay_location_id: d.new_location_id } : {}),
          }
        : action === 'update'
          ? { venue_action: 'set' }
          : {
              venue_location_id:
                d.venue_location_id === d.new_location_id ? (c.hotel_venue?.location_id ?? '') : d.venue_location_id,
              stay_location_id:
                d.stay_location_id === d.new_location_id ? (stay?.location.id ?? '') : d.stay_location_id,
            }),
    });
  const patch = (key: 'label' | 'address', value: string | null) =>
    change({ ...d, location_changes: { ...d.location_changes, [key]: value }, affected_ack: false });
  const coordinate = (key: 'latitude' | 'longitude', value: string) => {
    const p =
      'coordinates' in d.location_changes
        ? (d.location_changes.coordinates ?? { latitude: '', longitude: '' })
        : {
            latitude: selected?.overrides.latitude?.toFixed(8) ?? '',
            longitude: selected?.overrides.longitude?.toFixed(8) ?? '',
          };
    change({
      ...d,
      location_changes: { ...d.location_changes, coordinates: { ...p, [key]: value } },
      affected_ack: false,
    });
  };
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Saved place</h3>
      <Field label="Saved place choice">
        <select
          className={transportInput}
          value={d.location_action}
          onChange={(e) => chooseLocation(e.target.value as typeof d.location_action)}
        >
          <option value="retain">Keep saved places unchanged</option>
          <option value="create_manual">Create a saved lodging for this booking</option>
          <option value="update" disabled={!selected || !!selected.deleted_at || selected.source_archived}>
            Edit the selected shared lodging
          </option>
        </select>
      </Field>
      {d.location_action === 'create_manual' && (
        <>
          <Field label="New lodging name">
            <input
              className={transportInput}
              value={d.location_label}
              onChange={(e) => set('location_label', e.target.value)}
            />
          </Field>
          <Field label="New saved-place address">
            <textarea
              className={transportInput}
              value={d.location_address}
              onChange={(e) => set('location_address', e.target.value)}
              rows={2}
            />
          </Field>
          <p className="text-xs text-content-muted">
            Coordinates are optional. Leave both empty when unknown; no location is guessed.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['latitude', 'longitude'] as const).map((k) => (
              <Field key={k} label={k === 'latitude' ? 'New lodging latitude' : 'New lodging longitude'}>
                <input
                  inputMode="decimal"
                  className={transportInput}
                  value={d[k]}
                  onChange={(e) => set(k, e.target.value)}
                />
              </Field>
            ))}
          </div>
        </>
      )}
      {d.location_action === 'update' && selected && (
        <>
          <p className="text-xs">
            Changes affect this shared place wherever it is used. Booking-specific address text stays separate.
          </p>
          {(['label', 'address'] as const).map((k) => (
            <div key={k} className="space-y-1">
              <Field label={k === 'label' ? 'Shared lodging name override' : 'Shared lodging address override'}>
                <input
                  className={transportInput}
                  value={k in d.location_changes ? (d.location_changes[k] ?? '') : (selected.overrides[k] ?? '')}
                  placeholder={k === 'label' ? selected.name : (selected.address ?? '')}
                  onChange={(e) => patch(k, e.target.value)}
                />
              </Field>
              <button
                type="button"
                className="text-xs underline"
                onClick={() => patch(k, null)}
                disabled={k === 'label' && selected.source.kind === 'manual'}
              >
                {k === 'label' ? 'Reset the name override' : 'Reset the address override'}
              </button>
              {d.location_changes[k] === null && <p className="text-xs">The override will be cleared.</p>}
            </div>
          ))}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['latitude', 'longitude'] as const).map((k) => (
              <Field key={k} label={k === 'latitude' ? 'Shared lodging latitude' : 'Shared lodging longitude'}>
                <input
                  inputMode="decimal"
                  className={transportInput}
                  value={
                    'coordinates' in d.location_changes
                      ? (d.location_changes.coordinates?.[k] ?? '')
                      : (selected.overrides[k]?.toFixed(8) ?? '')
                  }
                  onChange={(e) => coordinate(k, e.target.value)}
                />
              </Field>
            ))}
          </div>
          <button
            type="button"
            className="text-xs underline"
            onClick={() =>
              change({ ...d, location_changes: { ...d.location_changes, coordinates: null }, affected_ack: false })
            }
          >
            Reset the coordinate override
          </button>
          {d.location_changes.coordinates === null && <p className="text-xs">Coordinate overrides will be cleared.</p>}
          {impact && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={d.affected_ack} onChange={(e) => set('affected_ack', e.target.checked)} />
              <span>
                I understand this place is used by {impact.stays.length} active stays, {impact.visits.length} active
                visits and {impact.bookings.length} bookings
                {impact.retained_stays || impact.retained_visits
                  ? `, plus ${impact.retained_stays} retained stays and ${impact.retained_visits} retained visits`
                  : ''}
                .
              </span>
            </label>
          )}
        </>
      )}
    </div>
  );
}
function StayFields({
  c,
  d,
  change,
  set,
  options,
  conversion,
}: Bindings & { options: (includeEmpty?: boolean, forStay?: boolean) => ReactNode; conversion?: boolean }) {
  const stay = currentHotelStay(c);
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Stay and arrival</h3>
      <p className="text-xs text-content-muted">
        A linked stay uses the same lodging as any selected booking venue. Stay guidance and notes do not replace the
        reservation dates or notes.
      </p>
      <Field label="Stay choice">
        <select
          className={transportInput}
          value={d.stay_action}
          onChange={(e) =>
            change({
              ...d,
              stay_action: e.target.value as typeof d.stay_action,
              ...(e.target.value === 'update' ? { stay_id: c.linked_stay?.stay_id ?? '' } : {}),
              ...(e.target.value === 'create' && d.arrival_policy === 'release' ? { arrival_policy: 'preserve' } : {}),
            })
          }
        >
          <option value="retain">Keep the current stay and arrival</option>
          <option value="unlink" disabled={conversion || !c.linked_stay || !c.linked_stay.active}>
            Unlink the stay; keep its details
          </option>
          <option value="link" disabled={!!c.linked_stay && !c.linked_stay.active}>
            Link an existing stay
          </option>
          <option value="create" disabled={!!c.linked_stay && !c.linked_stay.active}>
            Create a stay
          </option>
          <option value="update" disabled={conversion || !stay}>
            Edit the current linked stay
          </option>
        </select>
      </Field>
      {c.linked_stay && !c.linked_stay.active && (
        <p className="text-xs">
          The linked stay is in Trash. Its link can be kept; restore it before changing the relationship.
        </p>
      )}
      {d.stay_action === 'link' && (
        <Field label="Existing stay">
          <select className={transportInput} value={d.stay_id} onChange={(e) => set('stay_id', e.target.value)}>
            <option value="">Choose a stay</option>
            {c.stays.map((s) => (
              <option
                key={s.calendar.stay_id}
                value={s.calendar.stay_id}
                disabled={!!s.booking && s.booking.record.id !== c.reservation_id}
              >
                {s.location.name}
                {s.booking && s.booking.record.id !== c.reservation_id ? ' (already linked)' : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
      {(d.stay_action === 'create' || d.stay_action === 'update') && (
        <>
          <Field label="Stay lodging">
            <select
              className={transportInput}
              value={d.stay_location_id}
              onChange={(e) => set('stay_location_id', e.target.value)}
            >
              {options(true, true)}
            </select>
          </Field>
          {d.venue_location_id && (
            <button
              type="button"
              className="text-xs underline"
              onClick={() => set('stay_location_id', d.venue_location_id)}
            >
              Use the booking lodging for this stay
            </button>
          )}
          <Field label="Stay date choice">
            <select
              className={transportInput}
              value={d.date_kind}
              onChange={(e) => set('date_kind', e.target.value as typeof d.date_kind)}
            >
              <option value="trip_days">Numbered Trip days</option>
              <option value="civil">Calendar dates</option>
            </select>
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {d.date_kind === 'trip_days'
              ? (['arrival_day_id', 'departure_day_id'] as const).map((k) => (
                  <Field key={k} label={k === 'arrival_day_id' ? 'Stay arrival day' : 'Stay departure day'}>
                    <select className={transportInput} value={d[k]} onChange={(e) => set(k, e.target.value)}>
                      <option value="">Choose a Trip day</option>
                      {c.days.map((day) => (
                        <option key={day.id} value={day.id}>
                          Day {day.day_index}
                          {day.civil_day ? ` · ${day.civil_day}` : ' · date unchosen'}
                        </option>
                      ))}
                    </select>
                  </Field>
                ))
              : (['arrival_date', 'departure_date'] as const).map((k) => (
                  <Field key={k} label={k === 'arrival_date' ? 'Stay arrival date' : 'Stay departure date'}>
                    <input
                      type="date"
                      className={transportInput}
                      value={d[k]}
                      onChange={(e) => set(k, e.target.value)}
                    />
                  </Field>
                ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['check_in_time', 'check_in_window_end', 'check_out_time'] as const).map((k) => (
              <Field
                key={k}
                label={
                  k === 'check_in_time'
                    ? 'Stay check-in time'
                    : k === 'check_in_window_end'
                      ? 'Stay check-in window end'
                      : 'Stay check-out time'
                }
              >
                <input
                  type="time"
                  step="1"
                  className={transportInput}
                  value={d[k]}
                  onChange={(e) =>
                    change({
                      ...d,
                      [k]: e.target.value,
                      ...(k === 'check_in_window_end' && !e.target.value ? { window_next_day: false } : {}),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={d.window_next_day}
              disabled={!d.check_in_window_end}
              onChange={(e) => set('window_next_day', e.target.checked)}
            />
            Check-in window ends the next day
          </label>
          <Field label="Stay time zone">
            <input
              className={transportInput}
              value={d.time_zone}
              placeholder="America/New_York"
              spellCheck={false}
              onChange={(e) => set('time_zone', e.target.value)}
            />
          </Field>
          <Field label="Stay notes">
            <textarea
              className={transportInput}
              rows={3}
              value={d.stay_notes}
              onChange={(e) => set('stay_notes', e.target.value)}
            />
          </Field>
          <Field label="Arrival stop choice">
            <select
              className={transportInput}
              value={d.arrival_policy}
              onChange={(e) => set('arrival_policy', e.target.value as typeof d.arrival_policy)}
            >
              <option value="preserve">Keep existing arrival behavior</option>
              <option value="ensure">Ensure an arrival stop on the selected Trip day</option>
              <option value="release" disabled={d.stay_action === 'create'}>
                Release the owned arrival as an independent stop
              </option>
            </select>
          </Field>
          {d.arrival_policy === 'ensure' && (
            <p className="text-xs text-content-muted">
              An existing stop at this lodging on the arrival day is reused. Otherwise a new arrival stop is created.
              Released stops remain independent.
            </p>
          )}
        </>
      )}
    </div>
  );
}
