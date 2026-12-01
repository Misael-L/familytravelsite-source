import { TransportFormField } from './TransportFormField';
import type { TransportDocument } from './transportDocumentContract';
import { chooseTransportCarrier, chooseTransportEndpoint, type TransportFormCatalog } from './transportFormCatalog';
import type { TransportEndpointDraft } from './transportFormDraft';
import { transportInput } from './transportFormStyles';
export function TransportEndpointSourceField({
  value,
  catalog,
  change,
}: {
  value: TransportEndpointDraft;
  catalog: TransportFormCatalog;
  change: (value: TransportEndpointDraft) => void;
}) {
  return (
    <TransportFormField
      label="Stop source"
      hint="A catalog link is selected explicitly; typing a name does not create one."
    >
      <select
        className={transportInput}
        value={value.source.kind === 'manual' ? 'manual' : 'current'}
        onChange={(e) => {
          if (e.target.value === 'manual') change({ ...value, source: { kind: 'manual' } });
          else if (e.target.value.startsWith('pick:')) {
            const pick = catalog.endpoints[Number(e.target.value.slice(5))];
            if (pick) change(chooseTransportEndpoint(value, pick));
          }
        }}
      >
        <option value="manual">Manual details</option>
        {value.source.kind !== 'manual' && (
          <option value="current">
            Current {value.source.kind} · {value.name}
          </option>
        )}
        {catalog.endpoints.map((pick, i) => (
          <option key={`${pick.source.kind}-${i}`} value={`pick:${i}`}>
            {pick.name} · {pick.source.kind}
          </option>
        ))}
      </select>
    </TransportFormField>
  );
}
export function TransportCarrierSourceField({
  value,
  type,
  catalog,
  change,
}: {
  value: TransportDocument['route']['legs'][number];
  type: TransportDocument['header']['type'];
  catalog: TransportFormCatalog;
  change: (value: TransportDocument['route']['legs'][number]) => void;
}) {
  return (
    <TransportFormField label="Carrier source">
      <select
        className={transportInput}
        value={value.carrier.kind === 'manual' ? 'manual' : 'current'}
        onChange={(e) => {
          if (e.target.value === 'manual') change({ ...value, carrier: { kind: 'manual' } });
          else if (e.target.value.startsWith('pick:')) {
            const pick = catalog.carriers[Number(e.target.value.slice(5))];
            if (pick) change(chooseTransportCarrier(value, pick, type));
          }
        }}
      >
        <option value="manual">Manual carrier</option>
        {value.carrier.kind !== 'manual' && <option value="current">Current airline · {value.carrier_name}</option>}
        {catalog.carriers.map((pick, i) => (
          <option
            key={`${pick.source.kind}-${i}`}
            value={`pick:${i}`}
            disabled={pick.source.kind === 'airline' && type !== 'flight'}
          >
            {pick.name}
          </option>
        ))}
      </select>
    </TransportFormField>
  );
}
