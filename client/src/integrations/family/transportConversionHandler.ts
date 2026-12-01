import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationRpc, savedLocationResponse } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import {
  checkedTransportConversionContext,
  checkedTransportConversionState,
  transportConversionIntent,
  transportConversionOutcome,
  transportConversionReceipt,
} from './transportConversionOperations';
import { visitCommandFailure } from './visitCommands';
const bounded = (value: unknown, limit: number) => {
  const text = JSON.stringify(value);
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > limit)
    throw new FamilyApiError(400, 'transport_conversion_bound', 'The complete conversion exceeds its bound.');
};
async function captureConversionRequest(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  match: RegExpMatchArray
) {
  const session = await repo.session(),
    trip = await repo.tripUuid(match[1]),
    ids = (await repo.views()).ids,
    booking = ids.uuid('reservation', match[2]),
    source = getSupabaseUrl(),
    layer = repo.getLayer(trip),
    owner = repo.captureContext(trip, { revision: false });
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
      throw new FamilyApiError(409, 'transport_conversion_session', 'The original conversion context changed.');
    owner.assertCurrent();
    if (request.signal?.aborted || source !== getSupabaseUrl())
      throw new FamilyApiError(409, 'transport_conversion_session', 'The original conversion context changed.');
  };
  const scope = (s: { trip_id: string; family_id: string; user_id: string; person_id: string }) => {
    if (
      s.trip_id !== trip ||
      s.family_id !== session.familyId ||
      s.user_id !== session.userId ||
      s.person_id !== session.personId
    )
      throw new FamilyApiError(409, 'transport_conversion_scope', 'The original conversion actor or Trip changed.');
  };
  await fence();
  if (layer !== 'published')
    throw new FamilyApiError(409, 'transport_conversion_layer', 'Reopen the original itinerary view.');
  return { trip, booking, source, fence, scope };
}
type ConversionRequestContext = Awaited<ReturnType<typeof captureConversionRequest>>;
async function readConversion(target: ConversionRequestContext, suffix: string | undefined) {
  const { trip, booking, fence, scope } = target;
  const raw = await locationRpc(
    suffix === 'original' ? 'get_family_transport_conversion_v1' : 'get_family_transport_conversion_context_v1',
    { p_trip_id: trip, p_reservation_id: booking }
  );
  await fence();
  // A context carries both the bounded 4 MiB PostgreSQL text and its JSON
  // view; escaping and the complete initial document need their own envelope.
  bounded(raw, 16 * 1024 * 1024);
  if (suffix === 'original') {
    const result = raw === null ? null : await checkedTransportConversionState(raw);
    await fence();
    if (result && (result.trip_id !== trip || result.reservation_id !== booking))
      throw new FamilyApiError(
        502,
        'transport_conversion_original',
        'The retained original belongs to another booking.'
      );
    return result;
  }
  const result = await checkedTransportConversionContext(raw);
  await fence();
  scope(result.scope);
  if (result.reservation_id !== booking)
    throw new FamilyApiError(502, 'transport_conversion_context', 'The conversion context belongs to another booking.');
  return result;
}
async function writeConversion(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  target: ConversionRequestContext,
  suffix: string | undefined
) {
  const { trip, booking, source, fence, scope } = target;
  bounded(request.body, 544768);
  const intent = transportConversionIntent.parse(request.body),
    command = intent.command;
  if (intent.source_url.replace(/\/$/, '') !== source.replace(/\/$/, ''))
    throw new FamilyApiError(409, 'transport_conversion_source', 'Original work belongs to its original server.');
  scope(command.scope);
  if (command.document.reservation_id !== booking)
    throw new FamilyApiError(409, 'transport_conversion_booking', 'The original conversion booking changed.');
  if (request.headers?.['x-idempotency-key'] !== command.operation_id)
    throw new FamilyApiError(
      400,
      'transport_conversion_operation',
      'The retry header must identify the original conversion.'
    );
  await fence();
  const raw = await locationRpc(
    suffix ? 'get_family_transport_conversion_outcome_v1' : 'convert_family_transport_document_v1',
    { p_command: command, ...(suffix ? { p_cancel: suffix === 'cancel' } : {}) }
  );
  await fence();
  bounded(raw, 544768);
  if (suffix) {
    const result = savedLocationResponse(transportConversionOutcome, raw);
    scope(result.current_scope);
    if (result.trip_id !== trip || result.reservation_id !== booking || result.operation_id !== command.operation_id)
      throw new FamilyApiError(502, 'transport_conversion_outcome', 'Recovery returned another conversion.');
    if (result.status === 'committed') repo.invalidate(trip);
    return result;
  }
  const result = savedLocationResponse(transportConversionReceipt, raw);
  if (result.trip_id !== trip || result.reservation_id !== booking || result.operation_id !== command.operation_id)
    throw new FamilyApiError(502, 'transport_conversion_receipt', 'The result belongs to another conversion.');
  repo.invalidate(trip);
  return result;
}
/** Conversion remains separate from complete document saves and generic booking writes. */
export async function handleFamilyTransportConversion(repo: FamilyFrontendRepository, request: FamilyRequest) {
  const match = request.pathname.match(
    /^\/trips\/([^/]+)\/family\/transport-conversion\/([^/]+)(?:\/(outcome|cancel|original))?$/
  );
  if (!match) return NOT_HANDLED;
  if (request.query.size || request.headers?.['x-base-updated-at'])
    throw new FamilyApiError(400, 'transport_conversion_query', 'Use the complete original conversion.');
  const suffix = match[3];
  if (!(
    (request.method === 'GET' && (!suffix || suffix === 'original')) ||
    (request.method === 'POST' && suffix !== 'original')
  ))
    throw new FamilyApiError(405, 'transport_conversion_method', 'Use the explicit conversion operation.');
  try {
    const target = await captureConversionRequest(repo, request, match);
    return request.method === 'GET'
      ? await readConversion(target, suffix)
      : await writeConversion(repo, request, target, suffix);
  } catch (error) {
    return visitCommandFailure(error);
  }
}
