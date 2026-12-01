import api from '../../api/client';
import { savedLocationResponse } from './planLocations';
import { transportCarrierSource, transportEndpointSource } from './transportDocumentContract';
import {
  transportDocumentContext,
  transportDocumentOutcome,
  transportDocumentReceipt,
  type TransportDocumentIntent,
} from './transportDocumentOperations';
export const transportDocumentUrl = (trip: string, booking?: string) =>
  `/trips/${trip}/family/transport-document${booking ? '/' + booking : ''}`;
const path = (p: TransportDocumentIntent) =>
  transportDocumentUrl(p.command.scope.trip_id, p.command.document.reservation_id);
const options = (p: TransportDocumentIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
/** Complete originals only; never generic queue replay or legacy booking conversion. */
export const familyTransportDocumentRepo = {
  context: async (trip: string, booking?: string) =>
    savedLocationResponse(transportDocumentContext, (await api.get(transportDocumentUrl(trip, booking))).data),
  catalog: async (trip: string, kind: 'airport' | 'place' | 'airline', id: string) => {
    const raw = (await api.get(transportDocumentUrl(trip) + '/catalog/' + kind + '/' + id)).data;
    return kind === 'airline'
      ? savedLocationResponse(transportCarrierSource, raw)
      : savedLocationResponse(transportEndpointSource, raw);
  },
  save: async (p: TransportDocumentIntent) =>
    savedLocationResponse(transportDocumentReceipt, (await api.post(path(p), p, options(p))).data),
  outcome: async (p: TransportDocumentIntent) =>
    savedLocationResponse(transportDocumentOutcome, (await api.post(path(p) + '/outcome', p, options(p))).data),
  cancel: async (p: TransportDocumentIntent) =>
    savedLocationResponse(transportDocumentOutcome, (await api.post(path(p) + '/cancel', p, options(p))).data),
};
