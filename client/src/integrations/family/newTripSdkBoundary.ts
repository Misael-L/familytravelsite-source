import {
  exactNewTrip,
  NEW_TRIP_UPLOAD_TYPE,
  newTripFailure,
  parseNewTripCommand,
  requireNewTrip,
} from './newTripCommandContract';
import { newTripCommandsQualified, newTripUploadsQualified } from './newTripCommandQualification';
import { parseNewTripUploadFrame } from './newTripUploadFrame';
export const NEW_TRIP_RPCS = [
  'get_family_new_trip_cover_context_v1',
  'create_family_new_trip_v1',
  'get_family_new_trip_outcome_v1',
  'get_family_new_trip_cover_outcome_v2',
] as const;
export const isNewTripRpc = (name: string | undefined) =>
  NEW_TRIP_RPCS.some((n) => n === name) ||
  name === 'get_family_new_trip_cover_target_v2' ||
  name === 'complete_family_new_trip_cover_v2';
export function parseNewTripRpc(name: string, raw: unknown) {
  const mode = NEW_TRIP_RPCS.findIndex((n) => n === name);
  if (mode < 0) throw newTripFailure();
  if (mode === 0) {
    requireNewTrip(
      exactNewTrip(raw, ['p_family_id']) &&
        typeof raw.p_family_id === 'string' &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(raw.p_family_id)
    );
    return { mode, command: undefined, args: { p_family_id: raw.p_family_id } };
  }
  requireNewTrip(
    exactNewTrip(raw, mode === 1 ? ['p_command'] : ['p_command', 'p_cancel']) &&
      (mode === 1 || typeof raw.p_cancel === 'boolean')
  );
  const command = parseNewTripCommand(raw.p_command);
  if (mode === 3) requireNewTrip(command.cover.kind === 'upload');
  return { mode, command, args: { p_command: command, ...(mode === 1 ? {} : { p_cancel: raw.p_cancel as boolean }) } };
}
export function allowsNewTripRpc(name: string | undefined, body: BodyInit | null | undefined, write = false) {
  if (
    !newTripCommandsQualified() ||
    !name ||
    typeof body !== 'string' ||
    new TextEncoder().encode(body).length > 270336
  )
    return false;
  try {
    const p = parseNewTripRpc(name, JSON.parse(body));
    return p.mode === 0 || (p.mode >= 2 && 'p_cancel' in p.args && p.args.p_cancel === false) || write;
  } catch {
    return false;
  }
}
export function allowsNewTripUpload(body?: BodyInit | null, headers?: HeadersInit) {
  if (!newTripUploadsQualified()) return false;
  try {
    if (new Headers(headers).get('content-type') !== NEW_TRIP_UPLOAD_TYPE) return false;
    parseNewTripUploadFrame(body);
    return true;
  } catch {
    return false;
  }
}
