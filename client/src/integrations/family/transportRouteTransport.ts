import api from '../../api/client';
import { savedLocationResponse } from './planLocations';
import {
  transportRouteContext,
  transportRouteOutcome,
  transportRouteReceipt,
  type TransportRouteIntent,
} from './transportRouteContract';
export const transportRouteUrl = (trip: string, booking: string) => `/trips/${trip}/family/transport-route/${booking}`;
const options = (p: TransportRouteIntent) => ({ headers: { 'X-Idempotency-Key': p.command.operation_id } });
/** Shared by a captured form and explicit original-operation recovery, never generic queue replay. */
export const familyTransportRouteRepo = {
  context: async (trip: string, booking: string) =>
    savedLocationResponse(transportRouteContext, (await api.get(transportRouteUrl(trip, booking))).data),
  save: async (p: TransportRouteIntent) =>
    savedLocationResponse(
      transportRouteReceipt,
      (await api.post(transportRouteUrl(p.command.scope.trip_id, p.command.reservation_id), p, options(p))).data
    ),
  outcome: async (p: TransportRouteIntent) =>
    savedLocationResponse(
      transportRouteOutcome,
      (await api.post(transportRouteUrl(p.command.scope.trip_id, p.command.reservation_id) + '/outcome', p, options(p)))
        .data
    ),
  cancel: async (p: TransportRouteIntent) =>
    savedLocationResponse(
      transportRouteOutcome,
      (await api.post(transportRouteUrl(p.command.scope.trip_id, p.command.reservation_id) + '/cancel', p, options(p)))
        .data
    ),
};
