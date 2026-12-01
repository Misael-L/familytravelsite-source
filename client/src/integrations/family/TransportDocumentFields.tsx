import { useState } from 'react';
import { TransportFormField } from './TransportFormField';
import { TransportRouteFields } from './TransportRouteFields';
import { manualTransportTypes } from './transportDocumentContract';
import type { TransportFormCatalog } from './transportFormCatalog';
import {
  transportNullableInput,
  type TransportClockDraft,
  type TransportFormDay,
  type TransportFormDraft,
} from './transportFormDraft';
import { applyTransportRoute, type TransportRoutePreview } from './transportFormRouteDraft';
import { transportButton, transportInput } from './transportFormStyles';
const labels = {
  flight: 'Flight',
  train: 'Train',
  bus: 'Bus',
  car: 'Car',
  taxi: 'Taxi',
  bicycle: 'Bicycle',
  cruise: 'Cruise',
  ferry: 'Ferry',
  cable_car: 'Cable car',
  transport_other: 'Other transport',
};
/** Controlled shared fields. The owning native form must gate Save while a route decision is pending. */
export function TransportDocumentFields({
  value,
  days,
  catalog,
  disabled = false,
  change,
  routePending,
}: {
  value: TransportFormDraft;
  days: readonly TransportFormDay[];
  catalog: TransportFormCatalog;
  disabled?: boolean;
  change: (value: TransportFormDraft) => void;
  routePending: (pending: boolean) => void;
}) {
  const [pending, setPending] = useState<TransportRoutePreview | null>(null),
    [error, setError] = useState('');
  const clear = () => {
    setPending(null);
    setError('');
    routePending(false);
  };
  return (
    <div className="min-w-0 space-y-4">
      <fieldset disabled={disabled || pending !== null} className="min-w-0 space-y-4">
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          <TransportFormField label="Transport type">
            <select
              className={transportInput}
              value={value.header.type}
              onChange={(e) => {
                const type = manualTransportTypes.find((t) => t === e.target.value);
                if (type) change({ ...value, header: { ...value.header, type } });
              }}
            >
              {manualTransportTypes.map((type) => (
                <option key={type} value={type}>
                  {labels[type]}
                </option>
              ))}
            </select>
          </TransportFormField>
          <TransportFormField label="Status">
            <select
              className={transportInput}
              value={value.header.status}
              onChange={(e) =>
                change({
                  ...value,
                  header: { ...value.header, status: e.target.value === 'confirmed' ? 'confirmed' : 'pending' },
                })
              }
            >
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
            </select>
          </TransportFormField>
        </div>
        <TransportFormField label="Transport title">
          <input
            className={transportInput}
            value={value.header.title}
            onChange={(e) => change({ ...value, header: { ...value.header, title: e.target.value } })}
          />
        </TransportFormField>
        <TransportFormField label="Booking confirmation code">
          <input
            className={transportInput}
            value={value.header.confirmation_code ?? ''}
            onChange={(e) =>
              change({
                ...value,
                header: { ...value.header, confirmation_code: transportNullableInput(e.target.value) },
              })
            }
          />
        </TransportFormField>
        <TransportFormField label="Booking link">
          <input
            className={transportInput}
            value={value.header.url ?? ''}
            onChange={(e) =>
              change({ ...value, header: { ...value.header, url: transportNullableInput(e.target.value) } })
            }
          />
        </TransportFormField>
        <TransportFormField label="Booking notes">
          <textarea
            rows={4}
            className={transportInput}
            value={value.header.notes ?? ''}
            onChange={(e) =>
              change({ ...value, header: { ...value.header, notes: transportNullableInput(e.target.value) } })
            }
          />
        </TransportFormField>
        {value.header.type !== 'flight' && value.route.legs.some((l) => l.carrier.kind === 'airline') && (
          <p role="alert">
            This route retains an airline link. Choose a manual carrier before saving a different transport type.
          </p>
        )}
        <TransportRouteFields
          value={value}
          days={days}
          catalog={catalog}
          change={change}
          request={(preview) => {
            setPending(preview);
            setError('');
            routePending(true);
          }}
        />
      </fieldset>
      {pending && (
        <fieldset
          aria-label="Confirm route change"
          disabled={disabled}
          className="space-y-3 rounded-2xl border border-edge p-3"
        >
          <legend className="px-1 font-semibold">Review route change</legend>
          <p className="text-sm">
            This replaces {pending.removed.length} leg(s) and their details and clocks. New connections start empty.
            Unchanged connections are kept.
          </p>
          <p className="text-sm">
            Removing a stop also removes its name, coordinates and catalog link from this route.
          </p>
          {pending.removed.map(({ leg, timing }) => (
            <div key={leg.id} className="text-sm">
              <p>
                Leg {leg.sequence + 1}:{' '}
                {[leg.carrier_name, leg.service_number, leg.platform, leg.seat, leg.confirmation_code]
                  .filter((v) => v !== null)
                  .join(' · ') || 'No carrier details'}
              </p>
              <p>Departure: {clockSummary(timing.departure)}</p>
              <p>Arrival: {clockSummary(timing.arrival)}</p>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={transportButton} onClick={clear}>
              Keep current route
            </button>
            <button
              type="button"
              className={transportButton}
              onClick={() => {
                try {
                  change(applyTransportRoute(value, pending, true));
                  clear();
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Review the route change again.');
                }
              }}
            >
              Confirm replacement of leg details
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
function clockSummary(c: TransportClockDraft) {
  const date =
    c.date.kind === 'civil'
      ? c.date.value
      : c.date.kind === 'day'
        ? `Trip day · ${c.date.observed_civil_day ?? 'dates not chosen'}`
        : 'Date not chosen';
  return [date, c.local_time ?? 'time not chosen', c.time_zone, c.utc_offset].filter((v) => v !== null).join(' · ');
}
