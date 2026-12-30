import { locationId } from './planLocationContract';
import {
  metadataCommandFailure,
  metadataCommandKind,
  parseTripMetadataCommand,
  type TripMetadataKind,
} from './tripMetadataCommandContract';
export const tripMetadataRpcNames = {
  header: ['get_family_trip_header_context_v1', 'save_family_trip_header_v1', 'get_family_trip_header_outcome_v1'],
  cover: ['get_family_trip_cover_context_v1', 'save_family_trip_cover_v1', 'get_family_trip_cover_outcome_v1'],
} as const;
export const isTripMetadataRpc = (name: string | undefined) =>
  Object.values(tripMetadataRpcNames).some((names) => names.some((n) => n === name));
export function tripMetadataRpcRequest(name: string, raw: unknown) {
  const kind = (Object.keys(tripMetadataRpcNames) as TripMetadataKind[]).find((k) =>
    tripMetadataRpcNames[k].some((n) => n === name)
  );
  if (!kind || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw metadataCommandFailure();
  const p = raw as Record<string, unknown>,
    mode = tripMetadataRpcNames[kind].findIndex((n) => n === name);
  if (mode === 0) {
    if (Object.keys(p).join(',') !== 'p_trip_id') throw metadataCommandFailure();
    return { kind, mode, command: undefined, args: { p_trip_id: locationId.parse(p.p_trip_id) } };
  }
  if (
    Object.keys(p).sort().join(',') !== (mode === 2 ? 'p_cancel,p_command' : 'p_command') ||
    (mode === 2 && typeof p.p_cancel !== 'boolean')
  )
    throw metadataCommandFailure();
  const command = parseTripMetadataCommand(p.p_command);
  if (
    metadataCommandKind(command) !== kind ||
    (mode === 1 && command.format === 'family.trip-cover-command.v1' && command.desired.kind === 'upload')
  )
    throw metadataCommandFailure();
  return {
    kind,
    mode,
    command,
    args: { p_command: command, ...(mode === 2 ? { p_cancel: p.p_cancel as boolean } : {}) },
  };
}
