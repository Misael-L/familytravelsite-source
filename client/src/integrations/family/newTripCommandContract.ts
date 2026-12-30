export {
  equalNewTrip,
  exactNewTrip,
  NEW_TRIP_FRAME_MAX_BYTES,
  NEW_TRIP_UPLOAD_TYPE,
  newTripFailure,
  newTripId,
  parseNewTripAck,
  parseNewTripCommand,
  parseNewTripCoverAck,
  parseNewTripScope,
  parseNewTripUploadEnvelope,
  requireNewTrip,
  sameNewTripScope,
  type NewTripAck,
  type NewTripCommand,
  type NewTripCoverAck,
  type NewTripScope,
} from '../../../../supabase/functions/_shared/newTripProtocol';
import {
  exactNewTrip,
  parseNewTripAck,
  parseNewTripCoverAck,
  parseNewTripScope,
  requireNewTrip,
  sameNewTripScope,
  type NewTripAck,
  type NewTripCommand,
  type NewTripScope,
} from '../../../../supabase/functions/_shared/newTripProtocol';
export function parseNewTripContext(raw: unknown, scope: NewTripScope) {
  requireNewTrip(
    exactNewTrip(raw, ['format', 'scope', 'admission']) &&
      raw.format === 'family.new-trip-cover-context.v1' &&
      exactNewTrip(raw.admission, ['propose', 'website_controls']) &&
      raw.admission.propose === true &&
      raw.admission.website_controls === false &&
      sameNewTripScope(parseNewTripScope(raw.scope), scope)
  );
  return structuredClone(raw);
}
function coverDecision(raw: unknown, c: NewTripCommand, parent: NewTripAck) {
  requireNewTrip(exactNewTrip(raw, ['status', 'acknowledgement']));
  if (raw.status === 'pending') requireNewTrip(raw.acknowledgement === null);
  else {
    const ack = parseNewTripCoverAck(raw.acknowledgement, c, parent);
    requireNewTrip(raw.status === ack.status);
  }
  return structuredClone(raw);
}
export function parseNewTripOutcome(raw: unknown, c: NewTripCommand, scope: NewTripScope) {
  requireNewTrip(
    exactNewTrip(raw, ['format', 'operation_id', 'current_scope', 'status', 'acknowledgement', 'cover_outcome']) &&
      raw.format === 'family.new-trip-outcome.v1' &&
      raw.operation_id === c.operation_id &&
      sameNewTripScope(parseNewTripScope(raw.current_scope), scope)
  );
  if (raw.status === 'unknown') requireNewTrip(raw.acknowledgement === null && raw.cover_outcome === null);
  else {
    const ack = parseNewTripAck(raw.acknowledgement, c);
    requireNewTrip(raw.status === ack.status);
    if (ack.status === 'committed' && c.cover.kind === 'upload') coverDecision(raw.cover_outcome, c, ack);
    else requireNewTrip(raw.cover_outcome === null);
  }
  return structuredClone(raw);
}
export function parseNewTripCoverOutcome(raw: unknown, c: NewTripCommand, parent: NewTripAck, scope: NewTripScope) {
  const ack = parseNewTripAck(parent, c);
  requireNewTrip(
    ack.status === 'committed' &&
      c.cover.kind === 'upload' &&
      exactNewTrip(raw, ['format', 'operation_id', 'trip_id', 'current_scope', 'status', 'acknowledgement']) &&
      raw.format === 'family.new-trip-cover-outcome.v2' &&
      raw.operation_id === c.operation_id &&
      raw.trip_id === ack.trip_id &&
      sameNewTripScope(parseNewTripScope(raw.current_scope), scope)
  );
  coverDecision({ status: raw.status, acknowledgement: raw.acknowledgement }, c, ack);
  return structuredClone(raw);
}
