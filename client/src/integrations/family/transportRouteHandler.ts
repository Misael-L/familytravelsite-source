import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationRpc, savedLocationResponse } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import {
  transportRouteContext,
  transportRouteIntent,
  transportRouteOutcome,
  transportRouteReceipt,
} from './transportRouteContract';
import { visitCommandFailure } from './visitCommands';

const bound = (value: unknown) => {
  const json = JSON.stringify(value);
  if (typeof json !== 'string' || new TextEncoder().encode(json).length > 266240)
    throw new FamilyApiError(400, 'transport_route_bound', 'The original transport request exceeds its bound.');
};
const supportedMethod = (method: string, suffix: string | undefined) =>
  (method === 'GET' && !suffix) || method === 'POST';
function checkRequest(request: FamilyRequest, suffix: string | undefined) {
  if (request.query.size || request.headers?.['x-base-updated-at'])
    throw new FamilyApiError(400, 'transport_route_query', 'Use the complete original transport command.');
  if (!supportedMethod(request.method, suffix))
    throw new FamilyApiError(405, 'transport_route_method', 'Use the explicit transport context or command.');
}
/** Explicit protocols only: the old /reservations POST is not admitted. */
export async function handleFamilyTransportRoute(repo: FamilyFrontendRepository, request: FamilyRequest) {
  const match = request.pathname.match(/^\/trips\/([^/]+)\/family\/transport-route\/([^/]+)(?:\/(outcome|cancel))?$/);
  if (!match) return NOT_HANDLED;
  checkRequest(request, match[3]);
  try {
    const session = await repo.session(),
      trip = await repo.tripUuid(match[1]),
      ids = (await repo.views()).ids,
      booking = ids.uuid('reservation', match[2]),
      source = getSupabaseUrl(),
      layer = repo.getLayer(trip);
    const owner = repo.captureContext(trip, { revision: false });
    const fence = async () => {
      owner.assertCurrent();
      const now = await repo.session();
      if (request.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (
        source !== getSupabaseUrl() ||
        ids !== (await repo.views()).ids ||
        repo.getLayer(trip) !== layer ||
        session.userId !== now.userId ||
        session.familyId !== now.familyId ||
        session.personId !== now.personId
      )
        throw new FamilyApiError(409, 'transport_route_session', 'The original transport context changed.');
      owner.assertCurrent();
      if (request.signal?.aborted || source !== getSupabaseUrl())
        throw new FamilyApiError(409, 'transport_route_session', 'The original transport context changed.');
    };
    const scope = (value: { trip_id: string; family_id: string; user_id: string; person_id: string }) => {
      if (
        value.trip_id !== trip ||
        value.family_id !== session.familyId ||
        value.user_id !== session.userId ||
        value.person_id !== session.personId
      )
        throw new FamilyApiError(409, 'transport_route_scope', 'The original transport actor or Trip changed.');
    };
    await fence();
    if (layer !== 'published')
      throw new FamilyApiError(409, 'transport_route_layer', 'Private transport route has no published fallback.');
    if (request.method === 'GET') {
      const raw = await locationRpc('get_family_transport_route_context_v1', {
        p_trip_id: trip,
        p_reservation_id: booking,
      });
      await fence();
      bound(raw);
      const context = savedLocationResponse(transportRouteContext, raw);
      scope(context.scope);
      if (context.reservation_id !== booking)
        throw new FamilyApiError(502, 'transport_route_context', 'The route context belongs to another booking.');
      return context;
    }
    bound(request.body);
    const intent = transportRouteIntent.parse(request.body),
      command = intent.command;
    if (intent.source_url.replace(/\/$/, '') !== source.replace(/\/$/, ''))
      throw new FamilyApiError(409, 'transport_route_source', 'Original work belongs to its original server.');
    scope(command.scope);
    if (command.reservation_id !== booking)
      throw new FamilyApiError(409, 'transport_route_booking', 'The original transport booking changed.');
    if (request.headers?.['x-idempotency-key'] !== command.operation_id)
      throw new FamilyApiError(
        400,
        'transport_route_operation',
        'The retry header must identify the original operation.'
      );
    await fence();
    const raw = await locationRpc(
      match[3] ? 'get_family_transport_route_outcome_v1' : 'save_family_transport_route_v1',
      {
        p_command: command,
        ...(match[3] ? { p_cancel: match[3] === 'cancel' } : {}),
      }
    );
    await fence();
    bound(raw);
    if (match[3]) {
      const result = savedLocationResponse(transportRouteOutcome, raw);
      scope(result.current_scope);
      if (
        result.trip_id !== trip ||
        result.operation_id !== command.operation_id ||
        result.reservation_id !== command.reservation_id
      )
        throw new FamilyApiError(502, 'transport_route_outcome', 'Transport recovery returned another operation.');
      if (result.status === 'committed') repo.invalidate(trip);
      return result;
    }
    const result = savedLocationResponse(transportRouteReceipt, raw);
    if (
      result.trip_id !== trip ||
      result.operation_id !== command.operation_id ||
      result.reservation_id !== command.reservation_id
    )
      throw new FamilyApiError(502, 'transport_route_receipt', 'Transport route returned another operation.');
    repo.invalidate(trip);
    return result;
  } catch (error) {
    return visitCommandFailure(error);
  }
}
