import { transportCarrierSource, transportEndpointSource, type TransportDocument } from './transportDocumentContract';
import type { TransportEndpointDraft } from './transportFormDraft';
export type TransportEndpointPick = {
  name: string;
  code: string | null;
  latitude: number | null;
  longitude: number | null;
  source: TransportDocument['route']['endpoints'][number]['source'];
};
export type TransportCarrierPick = { name: string; source: TransportDocument['route']['legs'][number]['carrier'] };
export type TransportFormCatalog = {
  endpoints: readonly TransportEndpointPick[];
  carriers: readonly TransportCarrierPick[];
};
export function chooseTransportEndpoint(
  endpoint: TransportEndpointDraft,
  pick: TransportEndpointPick
): TransportEndpointDraft {
  return {
    ...structuredClone(endpoint),
    name: pick.name,
    code: pick.code,
    latitude: pick.latitude === null ? null : String(pick.latitude),
    longitude: pick.longitude === null ? null : String(pick.longitude),
    source: transportEndpointSource.parse(pick.source),
  };
}
export function chooseTransportCarrier(
  leg: TransportDocument['route']['legs'][number],
  pick: TransportCarrierPick,
  type: TransportDocument['header']['type']
) {
  const carrier = transportCarrierSource.parse(pick.source);
  if (carrier.kind === 'airline' && type !== 'flight')
    throw new Error('Choose a manual carrier for this transport type.');
  return { ...structuredClone(leg), carrier_name: pick.name, carrier };
}
