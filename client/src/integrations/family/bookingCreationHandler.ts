import {
  bookingCreationContext, bookingCreationIntent, bookingCreationOutcome, bookingCreationReceipt,
} from './bookingCreationContract';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationRpc, savedLocationResponse } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import { visitCommandFailure } from './visitCommands';

const bound = (value: unknown) => {
  if (new TextEncoder().encode(JSON.stringify(value)).length > 147456)
    throw new FamilyApiError(400, 'booking_create_bound', 'The original booking request exceeds its bound.');
};
const supportedMethod = (method: string, suffix: string | undefined) =>
  (method === 'GET' && !suffix) || method === 'POST';
function checkRequest(request: FamilyRequest, suffix: string | undefined) {
  if (request.query.size || request.headers?.['x-base-updated-at'])
    throw new FamilyApiError(400, 'booking_create_query', 'Use the complete original booking command.');
  if (!supportedMethod(request.method, suffix))
    throw new FamilyApiError(405, 'booking_create_method', 'Use the explicit booking context or command.');
}
/** Explicit protocols only: the old /reservations POST is not admitted. */
export async function handleFamilyBookingCreation(repo: FamilyFrontendRepository, request: FamilyRequest) {
  const match = request.pathname.match(/^\/trips\/([^/]+)\/family\/booking-create(?:\/(outcome|cancel))?$/);
  if (!match) return NOT_HANDLED;
  checkRequest(request, match[2]);
  try {
    const session = await repo.session(), trip = await repo.tripUuid(match[1]),
      ids = (await repo.views()).ids, source = getSupabaseUrl(), layer = repo.getLayer(trip);
    const owner = repo.captureContext(trip, { revision: false });
    const fence = async () => {
      owner.assertCurrent();
      const now = await repo.session();
      if (request.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (source !== getSupabaseUrl() || ids !== (await repo.views()).ids || repo.getLayer(trip) !== layer ||
        session.userId !== now.userId || session.familyId !== now.familyId || session.personId !== now.personId)
        throw new FamilyApiError(409, 'booking_create_session', 'The original booking context changed.');
      owner.assertCurrent();
      if (request.signal?.aborted || source !== getSupabaseUrl())
        throw new FamilyApiError(409, 'booking_create_session', 'The original booking context changed.');
    };
    const scope = (value: { trip_id: string; family_id: string; user_id: string; person_id: string }) => {
      if (value.trip_id !== trip || value.family_id !== session.familyId || value.user_id !== session.userId || value.person_id !== session.personId)
        throw new FamilyApiError(409, 'booking_create_scope', 'The original booking actor or Trip changed.');
    };
    await fence();
    if (layer !== 'published') throw new FamilyApiError(409, 'booking_create_layer', 'Private booking creation has no published fallback.');
    if (request.method === 'GET') {
      const raw = await locationRpc('get_family_booking_creation_context_v1', { p_trip_id: trip });
      await fence(); bound(raw);
      const context = savedLocationResponse(bookingCreationContext, raw);
      scope(context.scope);
      return context;
    }
    bound(request.body);
    const intent = bookingCreationIntent.parse(request.body), command = intent.command;
    if (intent.source_url.replace(/\/$/, '') !== source.replace(/\/$/, ''))
      throw new FamilyApiError(409, 'booking_create_source', 'Original work belongs to its original server.');
    scope(command.scope);
    if (request.headers?.['x-idempotency-key'] !== command.operation_id)
      throw new FamilyApiError(400, 'booking_create_operation', 'The retry header must identify the original operation.');
    await fence();
    const raw = await locationRpc(match[2] ? 'get_family_booking_creation_outcome_v1' : 'create_family_booking_v1', {
      p_command: command, ...(match[2] ? { p_cancel: match[2] === 'cancel' } : {}),
    });
    await fence(); bound(raw);
    if (match[2]) {
      const result = savedLocationResponse(bookingCreationOutcome, raw);
      scope(result.current_scope);
      if (result.trip_id !== trip || result.operation_id !== command.operation_id || result.reservation_id !== command.reservation_id)
        throw new FamilyApiError(502, 'booking_create_outcome', 'Booking recovery returned another operation.');
      if (result.status === 'committed') repo.invalidate(trip);
      return result;
    }
    const result = savedLocationResponse(bookingCreationReceipt, raw);
    if (result.trip_id !== trip || result.operation_id !== command.operation_id || result.reservation_id !== command.reservation_id)
      throw new FamilyApiError(502, 'booking_create_receipt', 'Booking creation returned another operation.');
    repo.invalidate(trip);
    return result;
  } catch (error) { return visitCommandFailure(error); }
}
