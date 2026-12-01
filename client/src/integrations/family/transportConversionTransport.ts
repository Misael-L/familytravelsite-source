import api from '../../api/client';
import { savedLocationResponse } from './planLocations';
import {
  checkedTransportConversionContext,
  checkedTransportConversionState,
  transportConversionOutcome,
  transportConversionReceipt,
  type TransportConversionIntent,
} from './transportConversionOperations';
export const transportConversionUrl = (trip: string, booking: string) =>
  `/trips/${trip}/family/transport-conversion/${booking}`;
const path = (p: TransportConversionIntent) =>
  transportConversionUrl(p.command.scope.trip_id, p.command.document.reservation_id);
const options = (p: TransportConversionIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
export const familyTransportConversionRepo = {
  context: async (trip: string, booking: string) =>
    checkedTransportConversionContext((await api.get(transportConversionUrl(trip, booking))).data),
  original: async (trip: string, booking: string) => {
    const raw = (await api.get(transportConversionUrl(trip, booking) + '/original')).data;
    return raw === null ? null : checkedTransportConversionState(raw);
  },
  save: async (p: TransportConversionIntent) =>
    savedLocationResponse(transportConversionReceipt, (await api.post(path(p), p, options(p))).data),
  outcome: async (p: TransportConversionIntent) =>
    savedLocationResponse(transportConversionOutcome, (await api.post(path(p) + '/outcome', p, options(p))).data),
  cancel: async (p: TransportConversionIntent) =>
    savedLocationResponse(transportConversionOutcome, (await api.post(path(p) + '/cancel', p, options(p))).data),
};
