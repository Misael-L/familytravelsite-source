import { cloneElement, useId, type ReactElement } from 'react';
import type { StayDraft } from './stayWorkspaceModel';
import { stayHotelChoices } from './stayWorkspaceModel';
import type { StayWorkspaceChoices } from './stayWorkspacePort';

export const stayButton =
  'rounded-xl border border-edge bg-surface-card px-3 py-2 text-content disabled:opacity-50 focus-visible:outline focus-visible:outline-2';
const control = 'w-full min-w-0 rounded-xl border border-edge bg-surface-card px-3 py-2 text-content';
export function StayField({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string }>;
  hint?: string;
}) {
  const id = useId(),
    hintId = hint ? id + '-hint' : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium text-content">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, {
        id,
        'aria-describedby': [children.props['aria-describedby'], hintId].filter(Boolean).join(' ') || undefined,
      })}
      {hint && (
        <span id={hintId} className="text-xs font-normal text-content-muted">
          {hint}
        </span>
      )}
    </div>
  );
}
type Props = {
  draft: StayDraft;
  choices: StayWorkspaceChoices;
  change: <K extends keyof StayDraft>(key: K, value: StayDraft[K]) => void;
  existing: boolean;
};
export function StayBasicFields({ draft: d, choices: c, change, existing }: Props) {
  return (
    <>
      <StayField label="Lodging place">
        <select className={control} value={d.location} onChange={(e) => change('location', e.target.value)} required>
          {!c.locations.some((l) => l.id === d.location) && (
            <option value={d.location} disabled>
              Choose an available lodging
            </option>
          )}
          {c.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </StayField>
      <StayField label="Plan using">
        <select
          className={control}
          value={d.basis}
          onChange={(e) => change('basis', e.target.value as StayDraft['basis'])}
        >
          <option value="trip_days">Trip days · dates can be chosen later</option>
          <option value="civil">Calendar dates</option>
        </select>
      </StayField>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {d.basis === 'civil' ? (
          <>
            <StayField label="Arrival date">
              <input
                className={control}
                type="date"
                required
                value={d.arrivalDate}
                onChange={(e) => change('arrivalDate', e.target.value)}
              />
            </StayField>
            <StayField label="Departure date">
              <input
                className={control}
                type="date"
                required
                min={d.arrivalDate || undefined}
                value={d.departureDate}
                onChange={(e) => change('departureDate', e.target.value)}
              />
            </StayField>
          </>
        ) : (
          <>
            {(['arrivalDay', 'departureDay'] as const).map((key) => (
              <StayField key={key} label={key === 'arrivalDay' ? 'Arrival day' : 'Departure day'}>
                <select className={control} value={d[key]} required onChange={(e) => change(key, e.target.value)}>
                  {!c.days.some((day) => day.id === d[key]) && <option value="">Choose a Trip day</option>}
                  {c.days.map((day) => (
                    <option key={day.id} value={day.id}>
                      Day {day.day_index}
                      {day.title ? ` · ${day.title}` : ''}
                      {day.civil_day ? ` · ${day.civil_day}` : ''}
                    </option>
                  ))}
                </select>
              </StayField>
            ))}
          </>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(['checkIn', 'windowEnd', 'checkOut'] as const).map((key) => (
          <StayField
            key={key}
            label={
              key === 'checkIn' ? 'Check-in time' : key === 'windowEnd' ? 'Check-in window ends' : 'Check-out time'
            }
          >
            <input
              className={control}
              type="time"
              step="1"
              value={d[key]}
              onChange={(e) => change(key, e.target.value)}
            />
          </StayField>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={d.overnight} onChange={(e) => change('overnight', e.target.checked)} />
        Check-in window ends the following day
      </label>
      <StayField label="Time zone" hint="Local check-in guidance; this does not schedule an appointment.">
        <input
          className={control}
          value={d.zone}
          placeholder="e.g. America/New_York"
          onChange={(e) => change('zone', e.target.value)}
        />
      </StayField>
      <StayField label="Stay notes">
        <textarea className={control} rows={3} value={d.notes} onChange={(e) => change('notes', e.target.value)} />
      </StayField>
      {existing ? (
        <StayField label="Arrival in the itinerary">
          <select
            className={control}
            value={d.arrivalPolicy}
            onChange={(e) => change('arrivalPolicy', e.target.value as StayDraft['arrivalPolicy'])}
          >
            <option value="preserve">Preserve the stay’s own arrival</option>
            <option value="ensure">Ensure an arrival at the selected lodging/day</option>
            <option value="release">Leave the arrival as an independent stop</option>
          </select>
        </StayField>
      ) : (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={d.addArrival} onChange={(e) => change('addArrival', e.target.checked)} />
          Add arrival to itinerary
        </label>
      )}
    </>
  );
}
export function StayHotelFields({ draft: d, choices: c, change, existing }: Props) {
  if (existing)
    return (
      <StayField
        label="Linked hotel reservation"
        hint="Changing the link keeps the reservation’s dates, notes and confirmation code."
      >
        <select className={control} value={d.hotel} onChange={(e) => change('hotel', e.target.value)}>
          <option value="retain">Keep the current hotel link</option>
          <option value="">Unlink hotel reservation</option>
          {stayHotelChoices(d, c).map((h) => (
            <option key={h.id} value={h.id}>
              {h.title}
            </option>
          ))}
        </select>
      </StayField>
    );
  return (
    <section className="bg-surface-muted space-y-3 rounded-2xl border border-edge p-3" aria-label="Hotel booking">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={d.newBooking} onChange={(e) => change('newBooking', e.target.checked)} />
        Create a hotel reservation with this stay
      </label>
      {d.newBooking && (
        <>
          <p className="text-xs text-content-muted">Reservation dates and notes are saved separately from the stay.</p>
          <StayField label="Hotel reservation title">
            <input
              className={control}
              required
              value={d.bookingTitle}
              onChange={(e) => change('bookingTitle', e.target.value)}
            />
          </StayField>
          <StayField label="Reservation status">
            <select
              className={control}
              value={d.bookingStatus}
              onChange={(e) => change('bookingStatus', e.target.value as StayDraft['bookingStatus'])}
            >
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
            </select>
          </StayField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['bookingStart', 'bookingEnd'] as const).map((key) => (
              <StayField key={key} label={key === 'bookingStart' ? 'Reservation start date' : 'Reservation end date'}>
                <input className={control} type="date" value={d[key]} onChange={(e) => change(key, e.target.value)} />
              </StayField>
            ))}
          </div>
          <StayField label="Confirmation code">
            <input
              className={control}
              value={d.confirmation}
              onChange={(e) => change('confirmation', e.target.value)}
            />
          </StayField>
          <StayField label="Booking link">
            <input
              className={control}
              type="url"
              value={d.bookingUrl}
              onChange={(e) => change('bookingUrl', e.target.value)}
            />
          </StayField>
          <StayField label="Hotel reservation notes">
            <textarea
              className={control}
              rows={2}
              value={d.bookingNotes}
              onChange={(e) => change('bookingNotes', e.target.value)}
            />
          </StayField>
        </>
      )}
    </section>
  );
}
export function StayPublication({ draft: d, change }: Pick<Props, 'draft' | 'change'>) {
  return (
    <StayField label="Save as">
      <select
        className={control}
        value={d.publication}
        onChange={(e) => change('publication', e.target.value as StayDraft['publication'])}
      >
        <option value="direct">Publish now · requires permission</option>
        <option value="propose">Propose for Family review</option>
      </select>
    </StayField>
  );
}
