import { TransportClockFields } from './TransportClockFields';
import type { TransportFormDraft } from './transportFormDraft';
import { TransportFormField } from './TransportFormField';
import { transportInput } from './transportFormStyles';
import type { TransportNativeSession } from './transportNativePort';
export function FamilyTransportConversion({
  session,
  value,
  note,
  confirmed,
  disabled,
  change,
  setNote,
  setConfirmed,
}: {
  session: TransportNativeSession;
  value: TransportFormDraft;
  note: string;
  confirmed: boolean;
  disabled: boolean;
  change: (value: TransportFormDraft) => void;
  setNote: (note: string) => void;
  setConfirmed: (confirmed: boolean) => void;
}) {
  const original = session.conversion;
  if (!original) return null;
  return (
    <fieldset disabled={disabled} className="space-y-4" aria-label="Convert original transport">
      <p>
        Convert this booking before editing its header or route. Choose its leg clocks explicitly; the original details
        remain in its history.
      </p>
      <section aria-label="Original booking details" className="space-y-2 rounded-2xl border border-edge p-3 text-sm">
        <h3 className="font-semibold">{original.reservation.title}</h3>
        <p>
          {original.reservation.type} · {original.reservation.status}
        </p>
        <p>
          Original start: {original.reservation.starts_at ?? 'Not set'} · End:{' '}
          {original.reservation.ends_at ?? 'Not set'}
        </p>
        <p>{original.reservation.notes}</p>
        {original.endpoints.map((e) => (
          <p key={e.id}>
            {e.sequence + 1}. {e.name} · {e.local_date ?? 'Date not set'} · {e.local_time ?? 'Time not set'} ·{' '}
            {e.time_zone ?? 'Zone not set'}
          </p>
        ))}
        <details>
          <summary>Additional original details</summary>
          <pre className="whitespace-pre-wrap break-all">{session.originalText}</pre>
        </details>
        <p>
          {original.file_links.length} linked files · {original.expenses.length} linked costs ·{' '}
          {original.stay_links.length} linked stays
        </p>
      </section>
      {value.schedule.legs.map((leg, index) => (
        <section key={leg.leg_id} aria-label={`Conversion leg ${index + 1}`} className="space-y-3">
          <h3 className="font-semibold">
            Leg {index + 1}: {value.route.endpoints[index]?.name} → {value.route.endpoints[index + 1]?.name}
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {(['departure', 'arrival'] as const).map((key) => (
              <TransportClockFields
                key={key}
                label={key === 'departure' ? 'Departure' : 'Arrival'}
                value={leg[key]}
                days={session.days}
                change={(clock) =>
                  change({
                    ...value,
                    schedule: {
                      ...value.schedule,
                      legs: value.schedule.legs.map((l) => (l.leg_id === leg.leg_id ? { ...l, [key]: clock } : l)),
                    },
                  })
                }
              />
            ))}
          </div>
        </section>
      ))}
      <TransportFormField label="Why these clocks were chosen">
        <textarea className={transportInput} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </TransportFormField>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I reviewed the
        original booking and the chosen clocks.
      </label>
    </fieldset>
  );
}
