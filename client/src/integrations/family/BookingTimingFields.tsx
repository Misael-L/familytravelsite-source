import {
  bookingTimingEventValue,
  bookingTimingSummary,
  legacyBookingTiming,
  openingBookingTiming,
  type BookingTimingContext,
  type BookingTimingDraft,
} from './bookingTimingDraft';
import { TransportClockFields } from './TransportClockFields';
import { TransportFormField } from './TransportFormField';
import { transportInput } from './transportFormStyles';
export function BookingTimingFields({
  context,
  value,
  change,
}: {
  context: BookingTimingContext;
  value: BookingTimingDraft;
  change: (d: BookingTimingDraft) => void;
}) {
  const legacy = legacyBookingTiming(context),
    current = context.state;
  return (
    <section className="space-y-3" aria-label="Booking timing">
      <h3 className="text-sm font-semibold">Dates and clocks</h3>
      <p className="text-xs text-content-muted">
        Dates can stay unchosen. A local time stays unconfirmed until its date, time zone and UTC offset are complete.
        Choose a later end day for overnight bookings.
      </p>
      {current && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => change(e.target.checked ? { ...value, enabled: true } : openingBookingTiming(context))}
            />
            {legacy ? 'Replace legacy timing' : 'Change timing'}
          </label>
          {legacy ? (
            <p className="whitespace-pre-wrap text-xs">
              Original start: {current.booking.record.starts_at ?? 'Not set'}
              {'\n'}Original end: {current.booking.record.ends_at ?? 'Not set'}
              {'\n'}Original values are retained when you explicitly replace them.
            </p>
          ) : (
            current.timing && (
              <p className="whitespace-pre-wrap text-xs">{bookingTimingSummary(current.timing.intent, context.days)}</p>
            )
          )}
          <p className="text-xs">
            Saved booking dates: {current.booking.dates.start_date ?? 'Start not chosen'} →{' '}
            {current.booking.dates.end_date ?? 'End not chosen'}
          </p>
        </>
      )}
      {value.enabled && (
        <>
          {legacy && (
            <TransportFormField label="Reason for replacing legacy timing">
              <textarea
                className={transportInput}
                value={value.legacy_replacement_reason}
                onChange={(e) => change({ ...value, legacy_replacement_reason: e.target.value })}
              />
            </TransportFormField>
          )}
          <TransportFormField
            label="Booking time zone"
            hint="Use the booking's named time zone. Changing it clears both confirmed offsets."
          >
            <input
              className={transportInput}
              value={value.time_zone ?? ''}
              placeholder="America/New_York"
              spellCheck={false}
              onChange={(e) =>
                change({
                  ...value,
                  time_zone: e.target.value || null,
                  start: { ...value.start, utc_offset: null },
                  end: { ...value.end, utc_offset: null },
                })
              }
            />
          </TransportFormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['start', 'end'] as const).map((name) => (
              <TransportClockFields
                key={name}
                label={name === 'start' ? 'Booking start' : 'Booking end'}
                value={bookingTimingEventValue(value, name)}
                days={context.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))}
                showTimeZone={false}
                change={(clock) =>
                  change({
                    ...value,
                    [name]: { date: clock.date, local_time: clock.local_time, utc_offset: clock.utc_offset },
                  })
                }
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
