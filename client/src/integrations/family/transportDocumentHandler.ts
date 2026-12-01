import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationId } from './planLocationContract';
import { locationRpc, savedLocationResponse } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import { transportCarrierSource, transportEndpointSource } from './transportDocumentContract';
import {
  transportDocumentContext,
  transportDocumentIntent,
  transportDocumentOutcome,
  transportDocumentReceipt,
  type TransportDocumentCommand,
} from './transportDocumentOperations';
import { visitCommandFailure } from './visitCommands';

const bound = (value: unknown) => {
  const json = JSON.stringify(value);
  if (typeof json !== 'string' || new TextEncoder().encode(json).length > 536576)
    throw new FamilyApiError(400, 'transport_document_bound', 'The original transport request exceeds its bound.');
};
const supportedMethod = (method: string, suffix: string | undefined) =>
  (method === 'GET' && !suffix) || method === 'POST';
function checkRequest(request: FamilyRequest, suffix: string | undefined) {
  if (request.query.size || request.headers?.['x-base-updated-at'])
    throw new FamilyApiError(400, 'transport_document_query', 'Use the complete original transport command.');
  if (!supportedMethod(request.method, suffix))
    throw new FamilyApiError(405, 'transport_document_method', 'Use the explicit transport context or command.');
}
async function catalogSource(trip: string, catalog: RegExpMatchArray, fence: () => Promise<void>) {
  const sourceId = locationId.parse(catalog[3]);
  const raw = await locationRpc('get_family_transport_catalog_source_v1', {
    p_trip_id: trip,
    p_kind: catalog[2],
    p_id: sourceId,
  });
  await fence();
  bound(raw);
  const result =
    catalog[2] === 'airline'
      ? savedLocationResponse(transportCarrierSource, raw)
      : savedLocationResponse(transportEndpointSource, raw);
  if (result.kind === 'manual' || result.kind !== catalog[2] || result.id.toLowerCase() !== sourceId.toLowerCase())
    throw new FamilyApiError(502, 'transport_document_catalog', 'The selection belongs to another source.');
  return result;
}
function documentResponse(
  repo: FamilyFrontendRepository,
  target: {
    trip: string;
    command: TransportDocumentCommand;
    outcome: boolean;
    scope: (value: { trip_id: string; family_id: string; user_id: string; person_id: string }) => void;
  },
  raw: unknown
) {
  const { trip, command, outcome, scope: assertScope } = target;
  if (outcome) {
    const result = savedLocationResponse(transportDocumentOutcome, raw);
    assertScope(result.current_scope);
    if (
      result.mode !== command.mode ||
      result.trip_id !== trip ||
      result.operation_id !== command.operation_id ||
      result.reservation_id !== command.document.reservation_id
    )
      throw new FamilyApiError(502, 'transport_document_outcome', 'Transport recovery returned another operation.');
    if (result.status === 'committed') repo.invalidate(trip);
    return result;
  }
  const result = savedLocationResponse(transportDocumentReceipt, raw);
  if (
    result.mode !== command.mode ||
    result.trip_id !== trip ||
    result.operation_id !== command.operation_id ||
    result.reservation_id !== command.document.reservation_id
  )
    throw new FamilyApiError(502, 'transport_document_receipt', 'Transport save returned another operation.');
  repo.invalidate(trip);
  return result;
}

/** Explicit protocols only: the old /reservations POST is not admitted. */
export async function handleFamilyTransportDocument(repo: FamilyFrontendRepository, request: FamilyRequest) {
  const catalog = request.pathname.match(
    /^\/trips\/([^/]+)\/family\/transport-document\/catalog\/(airport|place|airline)\/([^/]+)$/
  );
  const match = catalog
    ? [catalog[0], catalog[1], undefined, undefined]
    : request.pathname.match(/^\/trips\/([^/]+)\/family\/transport-document(?:\/([^/]+)(?:\/(outcome|cancel))?)?$/);
  if (!match) return NOT_HANDLED;
  checkRequest(request, match[3]);
  if ((catalog && request.method !== 'GET') || (request.method === 'POST' && !match[2]))
    throw new FamilyApiError(405, 'transport_document_method', 'Use the exact transport operation path.');
  try {
    const session = await repo.session(),
      trip = await repo.tripUuid(match[1]),
      ids = (await repo.views()).ids,
      booking = match[2] ? ids.uuid('reservation', match[2]) : null,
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
        throw new FamilyApiError(409, 'transport_document_session', 'The original transport context changed.');
      owner.assertCurrent();
      if (request.signal?.aborted || source !== getSupabaseUrl())
        throw new FamilyApiError(409, 'transport_document_session', 'The original transport context changed.');
    };
    const scope = (value: { trip_id: string; family_id: string; user_id: string; person_id: string }) => {
      if (
        value.trip_id !== trip ||
        value.family_id !== session.familyId ||
        value.user_id !== session.userId ||
        value.person_id !== session.personId
      )
        throw new FamilyApiError(409, 'transport_document_scope', 'The original transport actor or Trip changed.');
    };
    await fence();
    if (layer !== 'published')
      throw new FamilyApiError(
        409,
        'transport_document_layer',
        'Reopen this transport in its original itinerary view.'
      );
    if (catalog) return catalogSource(trip, catalog, fence);
    if (request.method === 'GET') {
      const raw = await locationRpc('get_family_transport_document_context_v1', {
        p_trip_id: trip,
        p_reservation_id: booking,
      });
      await fence();
      bound(raw);
      const context = savedLocationResponse(transportDocumentContext, raw);
      scope(context.scope);
      if (context.reservation_id !== booking)
        throw new FamilyApiError(
          502,
          'transport_document_context',
          'The transport context belongs to another booking.'
        );
      return context;
    }
    bound(request.body);
    const intent = transportDocumentIntent.parse(request.body),
      command = intent.command;
    if (intent.source_url.replace(/\/$/, '') !== source.replace(/\/$/, ''))
      throw new FamilyApiError(409, 'transport_document_source', 'Original work belongs to its original server.');
    scope(command.scope);
    if (command.document.reservation_id !== booking)
      throw new FamilyApiError(409, 'transport_document_booking', 'The original transport booking changed.');
    if (request.headers?.['x-idempotency-key'] !== command.operation_id)
      throw new FamilyApiError(
        400,
        'transport_document_operation',
        'The retry header must identify the original operation.'
      );
    await fence();
    const raw = await locationRpc(
      match[3] ? 'get_family_transport_document_outcome_v1' : 'save_family_transport_document_v1',
      {
        p_command: command,
        ...(match[3] ? { p_cancel: match[3] === 'cancel' } : {}),
      }
    );
    await fence();
    bound(raw);
    return documentResponse(repo, { trip, command, outcome: !!match[3], scope }, raw);
  } catch (error) {
    return visitCommandFailure(error);
  }
}
