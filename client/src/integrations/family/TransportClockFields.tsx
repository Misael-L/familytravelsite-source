import { TransportFormField } from './TransportFormField';
import { transportNullableInput, type TransportClockDraft, type TransportFormDay } from './transportFormDraft';
import { transportInput } from './transportFormStyles';
export function TransportClockFields({
  label,
  value,
  days,
  change,
  showTimeZone = true,
}: {
  showTimeZone?: boolean;
  label: string;
  value: TransportClockDraft;
  days: readonly TransportFormDay[];
  change: (c: TransportClockDraft) => void;
}) {
  const date = value.date;
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-edge p-3" aria-label={label}>
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <TransportFormField
        label="Date basis"
        hint="A Trip day can remain undated. Choosing a basis does not invent a calendar date."
      >
        <select
          className={transportInput}
          value={date.kind}
          onChange={(e) => {
            const kind = e.target.value;
            if (kind === 'unspecified') change({ ...value, date: { kind } });
            if (kind === 'civil') change({ ...value, date: { kind, value: '' } });
            if (kind === 'day' && days[0])
              change({ ...value, date: { kind, day_id: days[0].id, observed_civil_day: days[0].civil_day } });
          }}
        >
          <option value="unspecified">Date not chosen</option>
          <option value="civil">Calendar date</option>
          <option value="day" disabled={!days.length && date.kind !== 'day'}>
            Trip day
          </option>
        </select>
      </TransportFormField>
      {date.kind === 'civil' && (
        <TransportFormField label="Calendar date">
          <input
            type="date"
            className={transportInput}
            value={date.value}
            onChange={(e) => change({ ...value, date: { ...date, value: e.target.value } })}
          />
        </TransportFormField>
      )}
      {date.kind === 'day' && (
        <TransportFormField label="Trip day">
          <select
            className={transportInput}
            value={date.day_id}
            onChange={(e) => {
              const day = days.find((d) => d.id === e.target.value);
              if (day) change({ ...value, date: { kind: 'day', day_id: day.id, observed_civil_day: day.civil_day } });
            }}
          >
            {!days.some((d) => d.id === date.day_id) && (
              <option value={date.day_id}>Original day · no longer available</option>
            )}
            {days.map((d) => (
              <option key={d.id} value={d.id}>
                Day {d.day_index}
                {d.civil_day ? ` · ${d.civil_day}` : ' · dates not chosen'}
              </option>
            ))}
          </select>
        </TransportFormField>
      )}
      <TransportFormField label="Local time" hint="Optional. Seconds and fractional seconds are preserved.">
        <input
          className={transportInput}
          value={value.local_time ?? ''}
          placeholder="08:30:00.123456"
          spellCheck={false}
          onChange={(e) => change({ ...value, local_time: transportNullableInput(e.target.value) })}
        />
      </TransportFormField>
      {showTimeZone && (
        <TransportFormField label="Time zone">
          <input
            className={transportInput}
            value={value.time_zone ?? ''}
            placeholder="America/New_York"
            spellCheck={false}
            onChange={(e) => change({ ...value, time_zone: transportNullableInput(e.target.value) })}
          />
        </TransportFormField>
      )}
      <TransportFormField
        label="UTC offset"
        hint="Optional, for a known local date/time and time zone. A repeated clock change can require an explicit offset."
      >
        <input
          className={transportInput}
          value={value.utc_offset ?? ''}
          placeholder="-05:00"
          spellCheck={false}
          onChange={(e) => change({ ...value, utc_offset: transportNullableInput(e.target.value) })}
        />
      </TransportFormField>
    </fieldset>
  );
}
