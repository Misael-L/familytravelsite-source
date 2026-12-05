import type { TransportDocument } from './transportDocumentContract';
import type { TransportClock } from './transportScheduleContract';
import type { TransportReviewWorkspace } from './transportWorkspaceContract';
import { transportPersonName } from './transportWorkspaceContract';

type Labels = Pick<TransportReviewWorkspace, 'days' | 'people'>;
function clockText(c: TransportClock, labels: Labels) {
  const d = c.date;
  const date =
    d.kind === 'civil'
      ? d.value
      : d.kind === 'day'
        ? `${labels.days.find((day) => day.id === d.day_id) ? `Day ${labels.days.find((day) => day.id === d.day_id).day_index}` : 'Former trip day'}${d.observed_civil_day ? ` · ${d.observed_civil_day}` : ' · dates not chosen'}`
        : 'Date not chosen';
  const offset = c.utc_offset_seconds;
  const off =
    offset === null
      ? null
      : `UTC${offset < 0 ? '-' : '+'}${String(Math.floor(Math.abs(offset) / 3600)).padStart(2, '0')}:${String(Math.floor((Math.abs(offset) % 3600) / 60)).padStart(2, '0')}${offset % 60 ? ':' + String(Math.abs(offset) % 60).padStart(2, '0') : ''}`;
  return [date, c.local_time ?? 'Time not chosen', c.time_zone ?? 'Time zone not chosen', off]
    .filter(Boolean)
    .join(' · ');
}
export function TransportProposalDetails({
  title,
  document,
  travelers,
  labels,
}: {
  title: string;
  document: TransportDocument | null;
  travelers: readonly string[];
  labels: Labels;
}) {
  return (
    <section
      aria-label={title}
      className="min-w-0 space-y-3 rounded-xl border border-edge p-3 [overflow-wrap:anywhere]"
    >
      <h3 className="font-semibold">{title}</h3>
      {!document ? (
        <p>No published transport.</p>
      ) : (
        <>
          <dl className="grid min-w-0 gap-2 sm:grid-cols-2">
            <Field label="Title" value={document.header.title} />
            <Field label="Type" value={document.header.type.replace(/_/g, ' ')} />
            <Field label="Status" value={document.header.status} />
            <Field label="Booking reference" value={document.header.confirmation_code} />
            <Field label="Booking link" value={document.header.url} />
            <Field label="Notes" value={document.header.notes} />
          </dl>
          <h4 className="font-semibold">Route and clocks</h4>
          <ol className="space-y-3">
            {document.route.legs.map((leg, i) => {
              const from = document.route.endpoints[i],
                to = document.route.endpoints[i + 1],
                timing = document.schedule.legs[i];
              return (
                <li key={leg.id} className="space-y-2 rounded-lg border border-edge p-3">
                  <h5 className="font-semibold">
                    Leg {i + 1}: {from.name} → {to.name}
                  </h5>
                  <p>From: {endpointText(from)}</p>
                  <p>To: {endpointText(to)}</p>
                  <dl className="grid gap-2 sm:grid-cols-2">
                    <Field label="Carrier" value={leg.carrier_name} />
                    <Field
                      label="Carrier source"
                      value={leg.carrier.kind === 'airline' ? 'Airline catalog' : 'Manual entry'}
                    />
                    <Field label="Service" value={leg.service_number} />
                    <Field label="Platform" value={leg.platform} />
                    <Field label="Seat" value={leg.seat} />
                    <Field label="Leg reference" value={leg.confirmation_code} />
                  </dl>
                  <p>Departure: {clockText(timing.departure, labels)}</p>
                  <p>Arrival: {clockText(timing.arrival, labels)}</p>
                </li>
              );
            })}
          </ol>
        </>
      )}
      <h4 className="font-semibold">Travelers</h4>
      {travelers.length ? (
        <ul>
          {travelers.map((id) => (
            <li key={id}>{transportPersonName(labels, id)}</li>
          ))}
        </ul>
      ) : (
        <p>No travelers selected.</p>
      )}
    </section>
  );
}
function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-content-muted">{label}</dt>
      <dd className="whitespace-pre-wrap">{value ?? 'Not set'}</dd>
    </div>
  );
}
function endpointText(e: TransportDocument['route']['endpoints'][number]) {
  return [
    e.name,
    e.code,
    e.source.kind === 'manual' ? 'Manual entry' : e.source.kind === 'airport' ? 'Airport catalog' : 'Place catalog',
    e.latitude === null ? null : `${e.latitude}, ${e.longitude}`,
  ]
    .filter((v) => v !== null && v !== '')
    .join(' · ');
}
