import { TransportClockFields } from './TransportClockFields';
import { TransportFormField } from './TransportFormField';
import { TransportCarrierSourceField, TransportEndpointSourceField } from './TransportSourceFields';
import type { TransportFormCatalog } from './transportFormCatalog';
import {
  emptyTransportEndpoint,
  transportNullableInput,
  type TransportFormDay,
  type TransportFormDraft,
} from './transportFormDraft';
import { previewTransportRoute, type TransportRoutePreview } from './transportFormRouteDraft';
import { transportButton, transportInput } from './transportFormStyles';
export function TransportRouteFields({
  value,
  days,
  catalog,
  change,
  request,
}: {
  value: TransportFormDraft;
  days: readonly TransportFormDay[];
  catalog: TransportFormCatalog;
  change: (value: TransportFormDraft) => void;
  request: (preview: TransportRoutePreview) => void;
}) {
  const stops = value.route.endpoints;
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Route stops</h3>
      {stops.map((stop, i) => (
        <fieldset
          key={stop.id}
          aria-label={`Stop ${i + 1}`}
          className="min-w-0 space-y-3 rounded-2xl border border-edge p-3"
        >
          <legend className="px-1 text-sm font-semibold">
            Stop {i + 1} · {i === 0 ? 'From' : i === stops.length - 1 ? 'To' : 'Via'}
          </legend>
          <TransportEndpointSourceField
            value={stop}
            catalog={catalog}
            change={(next) =>
              change({
                ...value,
                route: { ...value.route, endpoints: stops.map((e) => (e.id === stop.id ? next : e)) },
              })
            }
          />
          {(['name', 'code', 'latitude', 'longitude'] as const).map((key) => (
            <TransportFormField
              key={key}
              label={{ name: 'Stop name', code: 'Stop code', latitude: 'Latitude', longitude: 'Longitude' }[key]}
            >
              <input
                className={transportInput}
                value={stop[key] ?? ''}
                onChange={(e) =>
                  change({
                    ...value,
                    route: {
                      ...value.route,
                      endpoints: stops.map((p) =>
                        p.id === stop.id
                          ? { ...p, [key]: key === 'name' ? e.target.value : transportNullableInput(e.target.value) }
                          : p
                      ),
                    },
                  })
                }
              />
            </TransportFormField>
          ))}
          <div className="flex flex-wrap gap-2">
            {i < stops.length - 1 && (
              <button
                type="button"
                className={transportButton}
                disabled={stops.length === 64}
                onClick={() =>
                  request(
                    previewTransportRoute(value, [
                      ...stops.slice(0, i + 1),
                      emptyTransportEndpoint(),
                      ...stops.slice(i + 1),
                    ])
                  )
                }
              >
                Add stop after {i + 1}
              </button>
            )}
            {i > 0 && i < stops.length - 1 && (
              <>
                <button
                  type="button"
                  className={transportButton}
                  onClick={() =>
                    request(
                      previewTransportRoute(
                        value,
                        stops.filter((e) => e.id !== stop.id)
                      )
                    )
                  }
                >
                  Remove stop {i + 1}
                </button>
                <button
                  type="button"
                  className={transportButton}
                  disabled={i === 1}
                  onClick={() => {
                    const next = [...stops];
                    [next[i - 1], next[i]] = [next[i], next[i - 1]];
                    request(previewTransportRoute(value, next));
                  }}
                >
                  Move stop {i + 1} up
                </button>
                <button
                  type="button"
                  className={transportButton}
                  disabled={i === stops.length - 2}
                  onClick={() => {
                    const next = [...stops];
                    [next[i + 1], next[i]] = [next[i], next[i + 1]];
                    request(previewTransportRoute(value, next));
                  }}
                >
                  Move stop {i + 1} down
                </button>
              </>
            )}
          </div>
        </fieldset>
      ))}
      <h3 className="font-semibold">Leg details and clocks</h3>
      {value.route.legs.map((leg, i) => (
        <TransportLegFields key={leg.id} value={value} index={i} days={days} catalog={catalog} change={change} />
      ))}
    </div>
  );
}
function TransportLegFields({
  value,
  index,
  days,
  catalog,
  change,
}: {
  value: TransportFormDraft;
  index: number;
  days: readonly TransportFormDay[];
  catalog: TransportFormCatalog;
  change: (v: TransportFormDraft) => void;
}) {
  const leg = value.route.legs[index],
    clock = value.schedule.legs.find((c) => c.leg_id === leg.id);
  if (!clock) return <p role="alert">The original leg timing is missing. Reopen the transport form.</p>;
  const setLeg = (next: typeof leg) =>
    change({ ...value, route: { ...value.route, legs: value.route.legs.map((l) => (l.id === leg.id ? next : l)) } });
  return (
    <fieldset aria-label={`Leg ${index + 1}`} className="min-w-0 space-y-3 rounded-2xl border border-edge p-3">
      <legend className="px-1 text-sm font-semibold">
        Leg {index + 1} · {value.route.endpoints[index]?.name || 'From'} →{' '}
        {value.route.endpoints[index + 1]?.name || 'To'}
      </legend>
      <TransportCarrierSourceField value={leg} type={value.header.type} catalog={catalog} change={setLeg} />
      {(['carrier_name', 'service_number', 'platform', 'seat', 'confirmation_code'] as const).map((key) => (
        <TransportFormField
          key={key}
          label={
            {
              carrier_name: 'Carrier name',
              service_number: 'Service number',
              platform: 'Platform',
              seat: 'Seat',
              confirmation_code: 'Leg confirmation code',
            }[key]
          }
        >
          <input
            className={transportInput}
            value={leg[key] ?? ''}
            onChange={(e) => setLeg({ ...leg, [key]: transportNullableInput(e.target.value) })}
          />
        </TransportFormField>
      ))}
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        {(['departure', 'arrival'] as const).map((key) => (
          <TransportClockFields
            key={key}
            label={key === 'departure' ? 'Departure' : 'Arrival'}
            value={clock[key]}
            days={days}
            change={(next) =>
              change({
                ...value,
                schedule: {
                  ...value.schedule,
                  legs: value.schedule.legs.map((c) => (c.leg_id === leg.id ? { ...c, [key]: next } : c)),
                },
              })
            }
          />
        ))}
      </div>
    </fieldset>
  );
}
